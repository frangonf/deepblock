import { revisionReason } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getRangeReview } from '@/lib/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { formatNumber, formatPlanDate } from '@/lib/utils';

export function MultiDayReview({ date }: { date: string }) {
  const { t } = useTranslation();
  const initial = new Date(`${date}T12:00:00`);
  initial.setDate(initial.getDate() - 6);
  const first = `${initial.getFullYear()}-${String(initial.getMonth() + 1).padStart(2, '0')}-${String(initial.getDate()).padStart(2, '0')}`;
  const [start, setStart] = useState(first);
  const [end, setEnd] = useState(date);
  const [range, setRange] = useState({ start: first, end: date });
  const query = useQuery({ queryKey: ['plan', 'range-review', range.start, range.end], queryFn: () => getRangeReview(range.start, range.end) });
  const totals = query.data?.totals;
  return <Card><CardHeader><CardTitle>{t('review.multiDayReview')}</CardTitle><CardDescription>{t('review.rangeDescription')}</CardDescription></CardHeader>
    <CardContent className="grid min-w-0 gap-4">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setRange({ start, end }); }}>
        <label className="grid gap-2 text-sm">{t('review.reviewStart')}<Input aria-label={t('review.reviewStart')} type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="grid gap-2 text-sm">{t('review.reviewEnd')}<Input aria-label={t('review.reviewEnd')} type="date" required value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <Button disabled={query.isFetching}>{t('review.reviewRange')}</Button>
      </form>
      {query.isLoading && <p role="status">{t('review.loadingMultiDayReview')}</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {totals && <div className="grid gap-2 text-sm" data-testid="range-review-totals">
        <p>{totals.planned_minutes} {t('review.minutesPlanned')} {totals.reported_minutes === null ? t('review.noReportedMinutes') : t('review.minutesReported', { minutes: totals.reported_minutes })}</p>
        <p>{t('review.rangeCoverage', {
          reported: totals.minutes_reported_blocks,
          total: totals.eligible_blocks,
          rated: totals.focus_rated_blocks,
        })}</p>
        <p>{t('review.selfRatedFocus')} {totals.focus_mean === null ? t('review.notReported') : `${formatNumber(totals.focus_mean, 1)} / 5`} · {t('review.rangeCompletion', {
          reported: totals.completion_reported_blocks,
          completed: totals.completed_blocks,
        })}</p>
      </div>}
      <div className="grid gap-2">{query.data?.days.map((day) => <details key={day.date} className="rounded-[var(--db-radius)] border border-line p-3 text-sm">
        <summary className="cursor-pointer">{formatPlanDate(day.date)} · {day.revision_id === null ? t('review.noSavedPlan') : t('review.revisionNumber', { revision: day.revision_id })} · {day.totals.planned_minutes} {t('review.planned')} {day.totals.reported_minutes === null ? t('review.noReportedMinutes') : t('review.reported', { minutes: day.totals.reported_minutes })}</summary>
        <p className="mt-2 text-muted">{t('review.minutesCoverage')} {day.totals.minutes_reported_blocks}/{day.totals.eligible_blocks} {t('review.blocksRevisionReasons')} {day.revision_reasons.map((reason, index) => index === 0 ? revisionReason(reason, 'A') : reason).join('; ') || t('review.noneRecorded')}.</p>
      </details>)}</div>
      <p className="text-xs text-muted">{t('review.rangeMethod')}</p>
    </CardContent></Card>;
}
