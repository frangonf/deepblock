import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getDeadlineProgress, type BacklogItem, type LinkedSession } from '@/lib/api';
import { forecast, dueTasks, type ForecastDay } from '@/lib/forecast';
import { formatMinutes, formatPlanDate } from '@/lib/utils';
import { Input } from './ui/input';
import { Button } from './ui/button';

type Props = {
  tasks: BacklogItem[];
  days: ForecastDay[];
  today: string;
  minute: number;
  minimum: number;
  chooseTask: (id: string) => void;
};

export function CommitmentForecast(props: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const through = props.days[props.days.length - 1].date;
  const tasks = dueTasks(props.tasks, through);
  const query = useQuery({
    queryKey: ['plan', 'task-progress', 'deadlines', through, tasks.map(task => task.id)],
    enabled: open && !!tasks.length,
    staleTime: 0,
    queryFn: ({ signal }) => getDeadlineProgress(through, signal),
  });
  const ready = query.data && tasks.every(task => Object.hasOwn(query.data!, task.id));
  // Discard temporary answers when their underlying evidence changes.
  const key = JSON.stringify([props.days[0].date, through, tasks.map(task => [task.id, task.details?.estimate, task.details?.deadline]), query.data]);
  return <details onToggle={e => setOpen(e.currentTarget.open)} className="min-w-0 rounded border border-line p-3 text-sm">
    <summary className="cursor-pointer font-medium">{t('forecast.title')}</summary>
    {open && (!tasks.length ? <p className="mt-2">{t('forecast.empty')}</p> :
      query.error || (!ready && !query.isFetching) ? <p role="alert">
        {t('forecast.unavailable')} <Button size="sm" onClick={() => void query.refetch()}>{t('app.retry')}</Button>
      </p> : ready && query.data ? <Outlook {...props} key={key} sessions={query.data} />
        : <p role="status">{t('app.loadingPage')}</p>)}
  </details>;
}

function Outlook(props: Props & { sessions: Record<string, LinkedSession[]> }) {
  const { t } = useTranslation();
  const [remaining, setRemaining] = useState<Record<string, string>>({});
  const [buffer, setBuffer] = useState('0');
  const [weekdaysOnly, setWeekdaysOnly] = useState(false);
  const reserve = Number(buffer);
  const valid = buffer !== '' && Number.isInteger(reserve) && reserve >= 0 && reserve <= 1440;
  const { rows, checkpoints, firstRisk, uncertain } = forecast({ ...props, remaining, reserve, weekdaysOnly });
  return (
    <section className="mt-3 grid grid-cols-1 gap-3" aria-label={t('forecast.title')}>
      <p className="text-muted">{t('forecast.hint', { time: formatMinutes(props.minimum) })}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label>{t('forecast.reserve')}
          <Input type="number" value={buffer} onChange={e => setBuffer(e.target.value)}
            min={0} max={1440} required className="max-w-32" aria-invalid={!valid} />
        </label>
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" checked={weekdaysOnly} onChange={e => setWeekdaysOnly(e.target.checked)} />
          {t('forecast.weekdays')}
        </label>
        <Button size="sm" variant="ghost" onClick={() => { setRemaining({}); setBuffer('0'); setWeekdaysOnly(false); }}>
          {t('forecast.reset')}
        </Button>
      </div>
      {!valid ? <p role="alert">{t('forecast.invalid')}</p> : <>
        <div role="status" className="grid gap-1 rounded bg-raised p-3">
          <strong>{firstRisk ? t('forecast.risk', {
            date: formatPlanDate(firstRisk.date), time: formatMinutes(firstRisk.shortfall),
          }) : t(uncertain ? 'forecast.partial' : 'forecast.clear')}</strong>
          {uncertain && <p>{t('forecast.caution')}</p>}
        </div>
        <ol className="grid gap-1">
          {checkpoints.map(row => (
            <li className="grid gap-x-3 border-b border-line py-2 sm:grid-cols-3" key={row.date}>
              <span>{t('forecast.by', { date: formatPlanDate(row.date) })}</span>
              <span>{t('forecast.demand', { time: formatMinutes(row.demand) })}</span>
              <span className={row.shortfall ? 'text-danger' : ''}>
                {t('forecast.capacity', { time: formatMinutes(row.capacity) })}
                {!!row.shortfall && ' · ' + t('forecast.gap', { time: formatMinutes(row.shortfall) })}
              </span>
            </li>
          ))}
        </ol>
      </>}
      <p className="text-muted">{t('forecast.remainingHint')}</p>
      {rows.map(row => (
        <div key={row.task.id} className="grid items-center gap-2 border-t border-line pt-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
          <div className="grid min-w-0 gap-1">
            <strong className="break-all">{row.task.label} · {formatPlanDate(row.due)}</strong>
            <span>{t('forecast.evidence', {
              reported: row.reported === null ? t('taskProgress.unknown') : formatMinutes(row.reported),
              scheduled: formatMinutes(row.scheduled),
            })}</span>
            {row.late > 0 && <span>{t('forecast.late', { time: formatMinutes(row.late) })}</span>}
            {row.review && <span>{t('forecast.check')}</span>}
            {row.blocked && <span>{t('forecast.blocked')}</span>}
            {row.need === null && <span className="text-danger">{t('forecast.missing')}</span>}
          </div>
          <label>{t('forecast.remaining')}
            <Input type="number" min={0} max={1440} required value={row.value}
              aria-label={t('forecast.input', { label: row.task.label })}
              onChange={e => setRemaining({ ...remaining, [row.task.id]: e.target.value })} />
          </label>
          {!row.blocked && <Button size="sm" variant="outline" onClick={() => props.chooseTask(row.task.id)}>
            {t('forecast.inspect')}
          </Button>}
        </div>
      ))}
    </section>
  );
}
