import { useTranslation } from 'react-i18next';
import { displayValue, translate } from '@/i18n';
import { useState } from 'react';
import { useConfig } from '@/hooks/use-config';
import { Input } from '@/components/ui/input';
import { useQuery } from '@tanstack/react-query';
import { RefreshCcw } from 'lucide-react';

import { getActivityWatchSummary, type ActivityWatchRankedItem } from '@/lib/api';
import { formatClock, formatMinutes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function formatDurationSeconds(seconds: number) {
  if (seconds < 60) {
    return translate('utils.seconds', { seconds });
  }
  return formatMinutes(Math.round(seconds / 60));
}

function formatTimestamp(value: string, timeFormat: '12h' | '24h') {
  return formatClock(new Date(value), timeFormat);
}

function statusTone(status: string) {
  if (status === 'not-afk') {
    return 'status-success';
  }
  if (status === 'afk') {
    return 'status-warning';
  }
  return 'border-line bg-raised text-muted';
}

function statusLabel(status: string) {
  if (status === 'not-afk') {
    return translate('activityWatch.atComputer');
  }
  if (status === 'afk') {
    return translate('activityWatch.away');
  }
  return displayValue(status);
}

function RankedList({
  title,
  description,
  items,
  emptyLabel,
}: {
  title: string;
  description: string;
  items: ActivityWatchRankedItem[];
  emptyLabel: string;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <div className="rounded-[var(--db-radius)] border border-dashed border-line bg-raised p-4 text-sm text-muted">{emptyLabel}</div>
        ) : (
          items.map((item) => (
            <div key={item.label} className="space-y-2 rounded-[var(--db-radius)] border border-line bg-raised p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">{item.label === 'Unknown' ? t('activityWatch.unknownApp') : item.label}</div>
                  {item.detail ? <div className="truncate text-xs text-muted">{item.detail}</div> : null}
                </div>
                <div className="shrink-0 text-xs text-muted">{formatDurationSeconds(item.duration_seconds)}</div>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-raised">
                <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(item.percent, 4)}%` }} />
              </div>
              <div className="text-xs text-muted">{item.percent}{t('activityWatch.ofActiveTrackedTime')}</div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function ActivityWatchPage({ available }: { available: boolean }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const configQuery = useConfig();
  const timestamp = (value: string) => formatTimestamp(value, configQuery.data?.time_format ?? '24h');
  const summaryQuery = useQuery({
    queryKey: ['activitywatch', 'summary'],
    queryFn: getActivityWatchSummary,
    enabled: available,
  });

  if (!available) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ActivityWatch</CardTitle>
          <CardDescription>{t('activityWatch.unavailableDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted">
          {t('activityWatch.setupHint')}
        </CardContent>
      </Card>
    );
  }

  if (summaryQuery.isLoading) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted">{t('activityWatch.loading')}</CardContent>
      </Card>
    );
  }

  if (summaryQuery.error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('activityWatch.today')}</CardTitle>
          <CardDescription>{t('activityWatch.loadFailed')}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-danger">{summaryQuery.error.message}</CardContent>
      </Card>
    );
  }

  const summary = summaryQuery.data;
  if (!summary) {
    return null;
  }

  const recentWindows = summary.today.recent_windows.filter((event) => `${event.app ?? ''} ${event.title ?? ''}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('activityWatch.today')}</CardTitle>
          <CardDescription>
            {t('activityWatch.hostDescription')} {summary.hostname}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted">
            {t('activityWatch.dateHint')}
          </div>
          <Button variant="secondary" onClick={() => void summaryQuery.refetch()} disabled={summaryQuery.isFetching}>
            <RefreshCcw className="h-4 w-4" />
            {t('activityWatch.refreshSnapshot')}
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">{t('activityWatch.activeToday')}</div>
            <div className="text-2xl font-semibold text-ink">{formatDurationSeconds(summary.today.active_seconds)}</div>
            <div className="text-xs text-muted">{t('activityWatch.activeTimeHint')}</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">{t('activityWatch.currentStatus')}</div>
            <div className={`inline-flex w-fit rounded-full border px-3 py-1 text-sm ${statusTone(summary.current_status)}`}>
              {statusLabel(summary.current_status)}
            </div>
            <div className="text-xs text-muted">
              {summary.current_window ? t('activityWatch.lastWindowAt', { time: timestamp(summary.current_window.timestamp) }) : t('activityWatch.noWindowRecordedYet')}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">{t('activityWatch.currentApp')}</div>
            <div className="text-lg font-semibold text-ink">{summary.current_window?.app ?? t('activityWatch.unavailable')}</div>
            <div className="line-clamp-2 text-xs text-muted">
              {summary.current_window?.title ?? t('activityWatch.noWindowDataYet')}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">{t('activityWatch.currentTab')}</div>
            <div className="text-lg font-semibold text-ink">{summary.current_web_tab?.domain ?? t('activityWatch.unavailable')}</div>
            <div className="line-clamp-2 text-xs text-muted">
              {summary.current_web_tab?.title ?? t('activityWatch.noBrowserDataYet')}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <RankedList
          title={t('activityWatch.topAppsToday')}
          description={t('activityWatch.appsHint')}
          items={summary.today.top_apps}
          emptyLabel={t('activityWatch.emptyApps')}
        />
        <RankedList
          title={t('activityWatch.topSitesToday')}
          description={t('activityWatch.sitesHint')}
          items={summary.today.top_domains}
          emptyLabel={t('activityWatch.missingWebWatcher')}
        />
      </div>

      <details className="rounded-[var(--db-radius)] border border-line bg-surface">
        <summary className="cursor-pointer p-5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t('activityWatch.recentActiveWindows')}{summary.today.recent_windows.length})</summary>
        <div className="space-y-3 p-5 pt-0">
          <label className="grid gap-2 text-sm text-muted">{t('activityWatch.windowFilter')}<Input value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
          {recentWindows.length === 0 && summary.today.recent_windows.length > 0 ? <p className="text-sm text-muted">{t('activityWatch.noMatches')}</p> : null}
          {summary.today.recent_windows.length === 0 ? (
            <div className="rounded-[var(--db-radius)] border border-dashed border-line bg-raised p-4 text-sm text-muted">
              {t('activityWatch.emptyWindows')}
            </div>
          ) : (
            recentWindows.map((event, index) => (
              <div key={`${event.timestamp}-${index}`} className="flex flex-col gap-2 rounded-[var(--db-radius)] border border-line bg-raised p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink">{event.app ?? t('activityWatch.unknownApp')}</div>
                  <div className="truncate text-xs text-muted">{event.title ?? t('activityWatch.untitledWindow')}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <div className="rounded-full border border-line bg-raised px-3 py-1">{timestamp(event.timestamp)}</div>
                  <div className="rounded-full border border-line bg-raised px-3 py-1">{formatDurationSeconds(event.duration_seconds)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </details>

      <Card>
        <CardHeader>
          <CardTitle>{t('activityWatch.watcherHealth')}</CardTitle>
          <CardDescription>{t('activityWatch.watchersHint')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {summary.watchers.map((watcher) => (
            <div key={watcher.bucket_id} className="rounded-[var(--db-radius)] border border-line bg-raised p-4 text-sm">
              <div className="font-medium text-ink">{watcher.kind === 'other' ? t('activityWatch.otherWatcher') : t('activityWatch.watcher', { kind: displayValue(watcher.kind) })}</div>
              <div className="mt-1 text-muted">{watcher.client}</div>
              <div className="mt-2 text-xs text-muted">
                {watcher.last_updated ? t('activityWatch.lastUpdate', { time: timestamp(watcher.last_updated) }) : t('activityWatch.noUpdatesYet')}
              </div>
            </div>
          ))}
          <details className="text-xs text-muted md:col-span-2 xl:col-span-3">
            <summary className="cursor-pointer">{t('activityWatch.technicalDetails')}</summary>
            <ul className="mt-2 grid gap-1">
              <li>{t('activityWatch.activitywatchServer')} {summary.server_version}</li>
              {summary.watchers.map((watcher) => (
                <li key={watcher.bucket_id}>
                  {watcher.bucket_id} · {watcher.event_type}
                </li>
              ))}
            </ul>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}
