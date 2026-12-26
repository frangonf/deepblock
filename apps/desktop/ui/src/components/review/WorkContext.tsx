import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarContext, type CalendarWindow } from '@/components/CalendarContext';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useDayPlan } from '@/hooks/use-day-plan';
import { getContext, getNote } from '@/lib/api';
import { useSamples } from '@/lib/recording';
import { isTauriRuntime } from '@/lib/runtime';
import { formatTime } from '@/lib/utils';
import { blockKey, linkedLines, workContext } from '@/lib/work-context';

export function WorkContext({ date }: { date: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <details className="p-5" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">{t('workContext.title')}</summary>
        {open && <Period date={date} />}
      </details>
    </Card>
  );
}

function stamp(minutes: number, precise: boolean) {
  const seconds = Math.floor(Math.round(minutes * 60000) / 1000);
  const hhmm = seconds === 86400 ? '24:00' : formatTime(Math.floor(seconds / 60));
  return precise ? hhmm + ':' + String(seconds % 60).padStart(2, '0') : hhmm;
}

function Period({ date }: { date: string }) {
  const { t } = useTranslation();
  const [selection, select] = useState('');
  const [calendar, report] = useState<CalendarWindow>();
  const day = useDayPlan(date);
  const blocks = day.data?.revisions.at(-1)?.blocks;
  const samples = useSamples(date);
  const catalog = useQuery({ queryKey: ['context'], queryFn: getContext });
  const result = useMemo(() => workContext(
    date, blocks ?? [], selection, calendar?.events ?? [],
    samples.error ? [] : samples.data ?? [], catalog.error ? [] : catalog.data?.projects ?? [],
  ), [date, selection, blocks, calendar, samples.data, samples.error, catalog.data, catalog.error]);

  if (day.error) return <p role="alert">{t('review.loadFailed')}</p>;
  if (!day.data) return <p role="status">{t('app.loadingPage')}</p>;
  return (
    <section className="mt-4 grid min-w-0 grid-cols-1 gap-3 text-sm" aria-label={t('workContext.title')}>
      <p className="text-muted">{t('workContext.intro')}</p>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="grid min-w-0 content-start gap-1">
          {t('workContext.period')}
          <Select value={selection} onChange={event => select(event.target.value)}>
            {!result && <option disabled value={selection}>{t('workContext.changed')}</option>}
            <option value="">{t('workContext.all')}</option>
            {blocks?.filter(block => block.status !== 'cancelled').map(block =>
              <option key={block.id} value={blockKey(block)}>{block.start} · {block.label}</option>)}
          </Select>
        </label>
        <CalendarContext first={date} last={date} report={report} localReview />
      </div>
      {!result ? <p role="status">{t('workContext.changed')}</p> : <>
        {catalog.error && <p role="status">{t('workContext.projectsFailed')}</p>}
        <p className="text-muted">
          {!isTauriRuntime() ? t('workContext.desktop')
            : samples.error ? t('evidence.unavailable')
              : samples.isLoading ? t('app.loadingPage')
                : result.clockChanged ? t('workContext.clock')
                  : result.entries.some(row => row.source === 'signal') ? t('workContext.scope') : t('workContext.missing')}
          {isTauriRuntime() && <> <Link className="underline" to={'/recording?date=' + date}>{t('record.timeline')}</Link></>}
        </p>
        {!result.entries.length && !samples.isLoading && calendar !== null && <p>{t('workContext.empty')}</p>}
        <ol className="grid max-h-96 divide-y divide-line overflow-auto">
          {result.entries.map((entry, index) => (
            <li key={index} className="grid grid-cols-1 gap-x-3 py-2 sm:grid-cols-[10rem_8rem_minmax(0,1fr)]">
              <span className="tabular-nums">{entry.start === null ? t('calendar.allDay')
                : stamp(entry.start, !!entry.evidence) + ' – ' + stamp(entry.start + entry.duration, !!entry.evidence)}</span>
              <span className="text-muted">{t(`workContext.${entry.source}` as const)}</span>
              <div className="break-all">
                {entry.block ? (
                  <Link className="underline" to={'/planner?' + new URLSearchParams({ date, block: entry.block })}>{entry.label}</Link>
                ) : entry.label || (entry.source === 'gap' ? t('workContext.unknown') : t('calendar.untitled'))}
                {entry.project && <p className="text-muted">{t('workContext.mapped', { project: entry.project })}</p>}
                {entry.evidence && <p className="text-xs text-muted">
                  {t('workContext.sample', { first: entry.evidence.first, last: entry.evidence.last })}
                  {entry.evidence.workspace !== null && ' · ' + t('record.workspace', { number: entry.evidence.workspace + 1 })}
                </p>}
              </div>
            </li>
          ))}
        </ol>
        <NoteReferences key={selection} date={date} references={result.references} meetings={result.meetings} />
      </>}
    </section>
  );
}

type References = { date: string; references: Set<string>; meetings: Set<string> };

function NoteReferences(props: References) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={show} onChange={event => setShow(event.target.checked)} />
          {t('workContext.notes')}
        </label>
        <Link className="underline" to={'/notes?date=' + props.date}>{t('journal.notes')}</Link>
      </div>
      {show && <NoteMatches {...props} />}
    </div>
  );
}

function NoteMatches({ date, references, meetings }: References) {
  const { t } = useTranslation();
  const note = useQuery({
    queryKey: ['notes', date], queryFn: () => getNote(date), staleTime: 0, gcTime: 0, retry: false,
  });
  const matches = useMemo(() => note.data && !note.error ? linkedLines(note.data.content, references, meetings) : [],
    [note.data, note.error, references, meetings]);
  if (note.error) return <p role="alert">
    {t('notes.loadFailed')} <Button size="sm" onClick={() => void note.refetch()}>{t('app.retry')}</Button>
  </p>;
  if (note.isFetching) return <p role="status">{t('notes.loadingNote')}</p>;
  if (!matches.length) return <p>{t('workContext.noLinks')}</p>;
  return <>
    <p className="text-muted">{t('workContext.basis')}</p>
    <ul className="grid max-h-48 gap-2 overflow-auto">
      {matches.map(hit => (
        <li className="break-all" key={hit.line}>
          <span className="text-muted">{t('workContext.line', { line: hit.line })}
            {hit.meeting && ' · ' + t('workContext.heading')}</span>
          <p>{hit.text}</p>
        </li>
      ))}
    </ul>
  </>;
}
