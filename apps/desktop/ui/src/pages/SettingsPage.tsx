import { WorkspaceHistory } from '@/components/WorkspaceFocus';
import { useTranslation } from 'react-i18next';
import { displayValue, translate, changeLanguage } from '@/i18n';
import { DataSettings } from '@/components/DataSettings';
import { setFormDirty } from '@/lib/dataset';
import { AppUpdate } from '@/components/AppUpdate';
import { ContextSettings } from '@/components/ContextSettings';
import { AdvancedModulesStatus } from '@/components/AdvancedModulesStatus';
import { Select } from '@/components/ui/select';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { toast } from 'sonner';

import {
  getDesktopMetadata,
  installBundledDesktopCli,
  launchBundledActivityWatch,
  patchConfig,
  type BlockType,
  type ClientConfig,
  type DesktopDistributionStatus,
  type RevisionCopyMode,
} from '@/lib/api';
import { useConfig } from '@/hooks/use-config';
import { useDesktopDistribution } from '@/hooks/use-desktop-distribution';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { copyModeLabels } from '@/components/planner/shared';

const blockTypes: BlockType[] = ['focus', 'shallow', 'urgent', 'break'];
const copyModes: RevisionCopyMode[] = ['all', 'from_now', 'empty'];
const revisionStrategies: ClientConfig['revision_strategy'][] = ['manual', 'timed', 'every_change', 'never'];

function cliStatusMessage(status: DesktopDistributionStatus | undefined): string {
  if (!status?.supported) {
    return translate('settings.desktopOnly');
  }
  if (!status.cli.bundled_cli_present) {
    return translate('settings.cliMissing');
  }
  if (status.cli.managed_by_deepblock) {
    return translate('settings.bundledDeepbIsLinkedAt', { path: status.cli.install_path });
  }
  if (status.cli.blocked_by_existing_entry) {
    return translate('settings.cliPreserved', { path: status.cli.install_path });
  }
  return translate('settings.cliAvailable', { path: status.cli.install_path });
}

function activityWatchStatusMessage(status: DesktopDistributionStatus | undefined): string {
  if (!status?.supported) {
    return translate('settings.activityWatchDesktopOnly');
  }
  if (status.activitywatch.server_reachable) {
    return translate('settings.serverReachable', { url: status.activitywatch.configured_url });
  }
  if (status.activitywatch.system_install_detected) {
    return translate('settings.preferInstalled', { path: status.activitywatch.system_install_path });
  }
  if (status.activitywatch.bundled_binaries_present) {
    return translate('settings.fallbackAvailable');
  }
  return translate('settings.noRuntime');
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const copyLabels = copyModeLabels();
  const strategyLabels: Record<ClientConfig['revision_strategy'], string> = {
    manual: t('settings.manual'),
    timed: t('settings.timed'),
    every_change: t('settings.everyChange'),
    never: t('settings.never'),
  };
  const queryClient = useQueryClient();
  const configQuery = useConfig();
  const metadataQuery = useQuery({ queryKey: ['desktop-metadata'], queryFn: getDesktopMetadata });
  const distributionQuery = useDesktopDistribution();
  const [draft, setDraft] = useState<Partial<ClientConfig>>({});
  const saveMutation = useMutation({
    mutationFn: patchConfig,
    onSuccess: async (response, submitted) => {
      // A slow response must not clear edits made after clicking Save.
      setDraft((current) => Object.fromEntries(
        Object.entries(current).filter(([key, value]) => submitted[key as keyof typeof submitted] !== value),
      ));
      queryClient.setQueryData(['config'], response);
      await queryClient.invalidateQueries({ queryKey: ['config'] });
      toast.success(t('settings.settingsSaved'));
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const installCliMutation = useMutation({
    mutationFn: installBundledDesktopCli,
    onSuccess: async (status) => {
      queryClient.setQueryData(['desktop-distribution'], status);
      await queryClient.invalidateQueries({ queryKey: ['desktop-distribution'] });
      if (status.cli.managed_by_deepblock) {
        toast.success(t('settings.cliInstalled'));
      } else if (status.cli.blocked_by_existing_entry) {
        toast.success(t('settings.existingCliPreserved'));
      } else {
        toast.success(t('settings.cliRefreshed'));
      }
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const launchBundledActivityWatchMutation = useMutation({
    mutationFn: launchBundledActivityWatch,
    onSuccess: async (status) => {
      queryClient.setQueryData(['desktop-distribution'], status);
      await queryClient.invalidateQueries({ queryKey: ['desktop-distribution'] });
      if (status.activitywatch.server_reachable) {
        toast.success(t('settings.activityWatchAvailable'));
      } else {
        toast.warning(t('settings.activityWatchUnreachable'));
      }
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const values = { ...configQuery.data, ...draft };
  const dirty = Object.keys(draft).length > 0;
  const distribution = distributionQuery.data;
  useEffect(() => {
    setFormDirty('settings', dirty);
    return () => setFormDirty('settings', false);
  }, [dirty]);

  const updateDraft = <K extends keyof ClientConfig>(key: K, value: ClientConfig[K]) => {
    setDraft((current) => {
      const next = { ...current, [key]: value };
      if (!saveMutation.isPending && value === configQuery.data?.[key]) delete next[key];
      return next;
    });
  };

  return (
    <div className="grid max-w-4xl gap-6">
      <label className="grid gap-2 text-sm text-muted">
        {t('settings.language')}
        <Select value={i18n.language} onChange={(event) => void changeLanguage(event.target.value)}>
          <option value="en" lang="en">English</option>
          <option value="es" lang="es">Español</option>
        </Select>
      </label>
      <WorkspaceHistory />
      <DataSettings />
      <ContextSettings />
      <Card>
        <CardHeader><CardTitle className="text-lg">{t('settings.aboutDeepBlock')}</CardTitle><CardDescription>{t('settings.aboutDescription')}</CardDescription></CardHeader>
        <CardContent className="grid gap-4 text-sm text-muted">
          {metadataQuery.data ? t('settings.version', { version: metadataQuery.data.version }) : t('settings.loading')}
          {distribution?.supported && <AppUpdate />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('settings.planningDefaults')}</CardTitle>
          <CardDescription>{t('settings.defaultsHint')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.defaultCopyMode')}</span>
            <Select

              value={values?.default_revision_copy_mode}
              onChange={(event) => updateDraft('default_revision_copy_mode', event.target.value as RevisionCopyMode)}
            >
              {copyModes.map((mode) => (
                <option key={mode} value={mode} className="bg-canvas">
                  {copyLabels[mode]}
                </option>
              ))}
            </Select>
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.revisionStrategy')}</span>
            <Select

              value={values?.revision_strategy}
              onChange={(event) => updateDraft('revision_strategy', event.target.value as ClientConfig['revision_strategy'])}
            >
              {revisionStrategies.map((strategy) => (
                <option key={strategy} value={strategy} className="bg-canvas">
                  {strategyLabels[strategy]}
                </option>
              ))}
            </Select>
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.gracePeriodMinutes')}</span>
            <Input
              type="number"
              min={0}
              value={values?.revision_grace_minutes ?? 5}
              onChange={(event) => updateDraft('revision_grace_minutes', Number(event.target.value))}
            />
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.defaultBlockType')}</span>
            <Select

              value={values?.default_type}
              onChange={(event) => updateDraft('default_type', event.target.value as BlockType)}
            >
              {blockTypes.map((type) => (
                <option key={type} value={type} className="bg-canvas">
                  {displayValue(type)}
                </option>
              ))}
            </Select>
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.defaultDurationMinutes')}</span>
            <Input type="number" min={15} max={480} value={values?.default_duration ?? 60} onChange={(event) => updateDraft('default_duration', Number(event.target.value))} />
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.roundingInterval')}</span>
            <Input type="number" min={1} max={255} value={values?.rounding_interval ?? 15} onChange={(event) => updateDraft('rounding_interval', Number(event.target.value))} />
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.startHour023')}</span>
            <Input type="number" value={values?.start_hour ?? 0} onChange={(event) => updateDraft('start_hour', Number(event.target.value))} />
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.endHour124')}</span>
            <Input type="number" value={values?.end_hour ?? 24} onChange={(event) => updateDraft('end_hour', Number(event.target.value))} />
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('settings.reminders')}</CardTitle>
          <CardDescription>
            {t('settings.reminderHint')}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <label className="flex items-center gap-3 py-2 text-sm text-ink">
            <Switch
              checked={values?.notifications_enabled ?? true}
              onCheckedChange={(checked) => updateDraft('notifications_enabled', checked)}
            />
            {t('settings.enableReminders')}
          </label>
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('settings.notifyMinutesBefore')}</span>
            <Input
              type="number"
              min={0}
              value={values?.notify_minutes_before ?? 5}
              onChange={(event) => updateDraft('notify_minutes_before', Number(event.target.value))}
            />
          </label>
          <label className="flex items-center gap-3 py-2 text-sm text-ink">
            <Switch
              checked={values?.notify_on_block_start ?? true}
              onCheckedChange={(checked) => updateDraft('notify_on_block_start', checked)}
            />
            {t('settings.remindStart')}
          </label>
          <label className="flex items-center gap-3 py-2 text-sm text-ink">
            <Switch
              checked={values?.notify_on_block_end ?? true}
              onCheckedChange={(checked) => updateDraft('notify_on_block_end', checked)}
            />
            {t('settings.remindEnd')}
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('settings.bundledDesktopTools')}</CardTitle>
          <CardDescription>
            {t('settings.bundledToolsHint')}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-2 rounded-[var(--db-radius)] border border-line bg-raised p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-ink">{t('settings.bundledDeepbCLI')}</div>
                <div className="text-sm text-muted">{cliStatusMessage(distribution)}</div>
              </div>
              <Button
                variant="outline"
                onClick={() => installCliMutation.mutate()}
                disabled={!distribution?.supported || !distribution.cli.bundled_cli_present || installCliMutation.isPending}
              >
                {t('settings.installBundledDeepb')}
              </Button>
            </div>
            {distribution?.supported && (
              <div className="grid gap-1 text-xs text-muted">
                {distribution.cli.bundled_path && <div>{t('settings.bundledBinary')} {distribution.cli.bundled_path}</div>}
                {distribution.cli.shell_path_directory && (
                  <div>{t('settings.shellHint', { directory: distribution.cli.shell_path_directory })}</div>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-2 rounded-[var(--db-radius)] border border-line bg-raised p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-ink">{t('settings.activitywatchRuntime')}</div>
                <div className="text-sm text-muted">{activityWatchStatusMessage(distribution)}</div>
              </div>
              <Button
                variant="outline"
                onClick={() => launchBundledActivityWatchMutation.mutate()}
                disabled={
                  !distribution?.supported ||
                  !distribution.activitywatch.bundled_binaries_present ||
                  distribution.activitywatch.server_reachable ||
                  !distribution.activitywatch.local_url ||
                  launchBundledActivityWatchMutation.isPending
                }
              >
                {t('settings.launchBundledFallback')}
              </Button>
            </div>
            {distribution?.supported && (
              <div className="grid gap-1 text-xs text-muted">
                <div>{t('settings.configuredURL')} {distribution.activitywatch.configured_url}</div>
                <div>{t('settings.preferredSource')} {displayValue(distribution.activitywatch.preferred_source)}</div>
                {distribution.activitywatch.system_install_path && (
                  <div>{t('settings.installedActivityWatch')} {distribution.activitywatch.system_install_path}</div>
                )}
                {!distribution.activitywatch.local_url && (
                  <div>{t('settings.localOnly')}</div>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      <AdvancedModulesStatus />
      <div className="flex justify-end">
        <Button onClick={() => saveMutation.mutate(draft)} disabled={saveMutation.isPending || !dirty || !configQuery.data} data-testid="save-settings">
          <Save className="h-4 w-4" />
          {t('settings.saveSettings')}
        </Button>
      </div>
    </div>
  );
}
