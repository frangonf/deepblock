import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { DayNavigation } from '@/components/day-navigation';
import { todayString } from '@/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCcw } from 'lucide-react';
import { toast } from 'sonner';

import { auditPlan } from '@/lib/api';
import { useDayPlan } from '@/hooks/use-day-plan';
import { formatMinutes, parseTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function formatBlockTypeLabel(value: string) {
  value = displayValue(value);
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function RealityPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [date, setDate] = useSelectedDate();
  const planQuery = useDayPlan(date);
  const auditMutation = useMutation({
    mutationFn: auditPlan,
    onSuccess: async () => {
      toast.success(t('planner.activityAuditUpdated'));
      await queryClient.invalidateQueries({ queryKey: ['plan'] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (planQuery.isLoading || planQuery.error) {
    return (
      <div className="grid gap-6">
        <DayNavigation date={date} onChange={setDate} />
        {planQuery.error ? (
          <div role="alert">
            <p>{t('compare.couldNotLoadThisDay')} {planQuery.error.message}</p>
            <Button onClick={() => void planQuery.refetch()} disabled={planQuery.isFetching}>{t('app.retry')}</Button>
          </div>
        ) : <p role="status">{t('app.loadingPage')}</p>}
      </div>
    );
  }

  const allBlocks = (planQuery.data?.revisions.at(-1)?.blocks ?? []).filter((block) => block.status !== 'cancelled');
  const blocks = allBlocks.filter((block) => (block.reality?.total_active_seconds ?? 0) > 0);
  const pendingBlocks = allBlocks.filter((block) => (block.reality?.total_active_seconds ?? 0) === 0);
  const averageFocusScore =
    blocks.length === 0 ? null : Math.round(blocks.reduce((total, block) => total + block.reality!.focus_score, 0) / blocks.length);
  const currentMinutes = parseTime(new Date().toTimeString().slice(0, 5));
  const hasPastBlocks = date < todayString() || (date === todayString() && allBlocks.some((block) => parseTime(block.start) + block.duration <= currentMinutes));

  return (
    <div className="grid gap-6">
      <DayNavigation date={date} onChange={setDate} />
      <Card>
        <CardHeader>
          <CardTitle>{t('reality.activityAudit')}</CardTitle>
          <CardDescription>{t('reality.description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 text-sm text-muted">
            <div>{t('reality.auditScope')}</div>
            <div>
              {t('reality.audited', { audited: blocks.length, count: allBlocks.length })}
              {averageFocusScore !== null ? t('reality.avgCategoryMatch', { score: averageFocusScore }) : ''}
            </div>
          </div>
          <Button onClick={() => auditMutation.mutate()} disabled={date !== todayString() || auditMutation.isPending} title={date !== todayString() ? t('reality.todayOnly') : undefined}>
            <RefreshCcw className="h-4 w-4" />
            {t('reality.runAudit')}
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4">
        {blocks.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted">
              {date < todayString() ? t('reality.noSavedAudit') : hasPastBlocks ? t('reality.noAuditResultsYetRunAn') : t('reality.noCompletedBlocks')}
            </CardContent>
          </Card>
        ) : (
          blocks.map((block) => (
            <Card key={block.id}>
              <CardContent className="flex flex-col gap-4 p-6 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base">{block.label}</CardTitle>
                  </div>
                  <CardDescription>
                    {t('review.plannedLabel')} {block.start} · {formatMinutes(block.duration)} · {formatBlockTypeLabel(block.type)}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-sm font-medium text-ink">
                    {t('reality.categoryMatch')} {block.reality!.focus_score}%
                  </div>
                  <div className="rounded-full border border-line bg-raised px-3 py-1 text-sm text-muted">
                    {t('reality.topApp')} {block.reality!.top_app === 'Unknown' ? t('activityWatch.unknownApp') : block.reality!.top_app}
                  </div>
                  <div className="rounded-full border border-line bg-raised px-3 py-1 text-sm text-muted">
                    {t('reality.active')} {formatMinutes(Math.round(block.reality!.total_active_seconds / 60))}
                  </div>
                </div>
                {Object.keys(block.reality!.category_breakdown).length > 0 ? (
                  <div className="flex flex-wrap gap-2 lg:justify-end">
                    {Object.entries(block.reality!.category_breakdown).map(([category, seconds]) => (
                      <div key={category} className="rounded-full border border-line bg-raised px-3 py-1 text-xs text-muted">
                        {category === 'Uncategorized' ? t('activityWatch.uncategorized') : category} · {formatMinutes(Math.round(seconds / 60))}
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {pendingBlocks.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('reality.pendingAudit')}</CardTitle>
            <CardDescription>{t('reality.pendingDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pendingBlocks.map((block) => (
              <div key={block.id} className="rounded-[var(--db-radius)] border border-line bg-raised p-4 text-sm text-muted">
                  <div className="font-medium text-ink">{block.label}</div>
                  <div className="mt-1 text-muted">
                    {block.start} · {formatMinutes(block.duration)} · {formatBlockTypeLabel(block.type)}
                  </div>
                </div>
              ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
