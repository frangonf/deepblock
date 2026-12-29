import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { taskProgress } from '@/lib/task-progress';
import { formatMinutes, formatPlanDate, parseTime } from '@/lib/utils';
import { blockTime } from './planner/DayOverview';
import { Input } from './ui/input';
import { Button } from './ui/button';

type Props = {
  children?: (remaining: number, scheduled: number) => ReactNode;
  progress: ReturnType<typeof taskProgress>;
  estimate: number;
  timeFormat: '12h' | '24h';
};

export function TaskProgress({ progress, estimate, timeFormat, children }: Props) {
  const { t } = useTranslation();
  const { rows, reported, unreported, upcoming, needsReview } = progress;
  // Actual duration is evidence for an editable suggestion. Only an explicit
  // answer establishes how much effort remains, including scheduled work.
  const [minutes, setMinutes] = useState(String(Math.max(0, estimate - (reported ?? 0))));
  // The answer includes the sessions scheduled at that moment. Keep both together:
  // when one of them starts, its time must not count as unscheduled work.
  const [confirmed, setConfirmed] = useState<{ remaining: number; scheduled: number }>();
  const valid = minutes.trim() !== '' && Number.isInteger(Number(minutes)) && Number(minutes) >= 0 && Number(minutes) <= 1440;
  if (!rows.length) return children?.(estimate, upcoming) ?? null;
  return (<>
    <section aria-label={t('taskProgress.title')} className="grid gap-3 rounded border border-line p-3 text-sm">
      <h2 className="font-medium">{t('taskProgress.title')}</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div><dt className="text-muted">{t('taskProgress.estimate')}</dt><dd>{formatMinutes(estimate)}</dd></div>
        <div><dt className="text-muted">{t('taskProgress.reported')}</dt>
          <dd>{reported === null ? t('taskProgress.unknown') : formatMinutes(reported)}</dd>
        </div>
        <div><dt className="text-muted">{t('taskProgress.unreported')}</dt><dd>{unreported}</dd></div>
        <div><dt className="text-muted">{t('taskProgress.upcoming')}</dt><dd>{formatMinutes(upcoming)}</dd></div>
      </dl>
      <details>
        <summary className="cursor-pointer underline">{t('taskProgress.history')}</summary>
        <ul className="mt-2 grid max-h-52 gap-1 overflow-auto">
          {rows.map(row => (
            <li key={row.date + '/' + row.id} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2">
              <Link className="underline" to={'/planner?date=' + row.date + '&block=' + encodeURIComponent(row.id)}>
                {formatPlanDate(row.date)} · {blockTime(parseTime(row.start), timeFormat)}
              </Link>
              <span>{t('taskProgress.planned', { time: formatMinutes(row.duration) })} · {' '}
                {row.future ? t('taskProgress.future') : row.active ? t('taskProgress.active')
                  : row.actual_duration === null ? t('taskProgress.unknown')
                    : t('taskProgress.actual', { time: formatMinutes(row.actual_duration) })}
                {row.completed !== null && ' · ' + t(row.completed ? 'taskProgress.done' : 'taskProgress.partial')}
              </span>
            </li>
          ))}
        </ul>
      </details>
      {needsReview && <>
        <p className="text-muted">{t('taskProgress.hint')}</p>
        <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
          event.preventDefault();
          if (valid) setConfirmed({ remaining: Number(minutes), scheduled: upcoming });
        }}>
          <label>
            {t('taskProgress.remaining')}
            <Input type="number" min={0} max={1440} required value={minutes} onChange={event => {
              setConfirmed(undefined);
              setMinutes(event.target.value);
            }} />
          </label>
          <Button type="submit" variant="outline" disabled={!valid || confirmed !== undefined}>
            {t('taskProgress.confirm')}
          </Button>
        </form>
        {confirmed !== undefined && <p role="status" className="font-medium">
          {t('taskProgress.shortfall', { time: formatMinutes(Math.max(0, confirmed.remaining - confirmed.scheduled)) })}
        </p>}
      </>}
    </section>
    {!needsReview ? children?.(estimate, upcoming) : confirmed && children?.(confirmed.remaining, confirmed.scheduled)}
  </>);
}
