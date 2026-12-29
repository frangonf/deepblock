import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { formatTime, formatMinutes, shiftDate, todayString } from '@/lib/utils';
import { readCalendar } from '@/lib/feed';
import type { CalendarSnapshot, Occurrence } from '@/lib/calendar';
import { compareCalendars } from '@/lib/calendar-changes';

// Undefined means no overlay. Null means that an enabled calendar is unavailable.
export type CalendarWindow = { first: string; last: string; events: Occurrence[] } | null | undefined;
type Reading = { first: string; last: string; snapshot: CalendarSnapshot };
type Source = { file: File; address?: string; previous?: Reading };

function CalendarChanges({ comparison }: { comparison: ReturnType<typeof compareCalendars> }) {
  const { t } = useTranslation();
  if (!comparison) return <p role="status">{t('calendarRefresh.different')}</p>;
  const { changes, incomplete } = comparison;
  function describe(event: Occurrence) {
    const time = event.start === null ? t('calendar.allDay') : formatTime(event.start) + ' · ' + formatMinutes(event.duration);
    const days = Math.round(event.duration / 1440);
    const date = event.start === null && days > 1 ? event.date + ' – ' + shiftDate(event.date, days - 1) : event.date;
    return [event.label || t('calendar.untitled'), date, time].join(' · ');
  }
  return (
    <section aria-label={t('calendarRefresh.title')} className="my-3 grid gap-2 rounded border border-line p-3 text-sm">
      <h3 role="status" className="font-medium">
        {changes.length ? t('calendarRefresh.count', { count: changes.length }) : t('calendarRefresh.same')}
      </h3>
      {incomplete && <p>{t('calendarRefresh.incomplete')}</p>}
      {changes.length > 0 && <>
        <ul className="grid max-h-64 gap-2 overflow-auto">
          {changes.map((change, index) => {
            const original = 'before' in change ? change.before : change.after;
            return (
              <li key={index} className="break-words">
                <strong>{t(`calendarRefresh.${change.kind}` as const)}</strong>
                <span className="block">{describe(original)}</span>
                {'before' in change && 'after' in change && <span className="block">→ {describe(change.after)}</span>}
                <Link className="underline" to={'/planner?date=' + original.date}>{t('calendarRefresh.review')}</Link>
              </li>
            );
          })}
        </ul>
        {changes.some(change => change.kind === 'missing') && <p>{t('calendarRefresh.missingHint')}</p>}
        <p className="text-muted">{t('calendarRefresh.unchanged')}</p>
      </>}
    </section>
  );
}

export function CalendarContext({ first, last, report, localReview = false }: {
  first: string; last: string; report: (events: CalendarWindow) => void; localReview?: boolean;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<Source>();
  const [state, setState] = useState<{ file: File; first: string; last: string; snapshot?: CalendarSnapshot; partial: boolean }>();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const update = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!source || loading || failed) return;
    const { file } = source;
    const worker = new Worker(new URL('../lib/calendar.worker.ts', import.meta.url), { type: 'module' });
    let pending = true;
    function stop() {
      pending = false;
      clearTimeout(timer);
      worker.terminate();
    }
    function finish(result?: CalendarSnapshot | 'partial') {
      if (!pending) return;
      stop();
      const partial = result === 'partial';
      const snapshot = partial ? undefined : result;
      setState({ first, last, file, snapshot, partial });
      report(snapshot ? { first, last, events: snapshot.events } : null);
    }
    const timer = setTimeout(() => finish(), 5000);
    worker.onmessage = event => finish(event.data ?? undefined);
    worker.onerror = () => finish();
    worker.postMessage({ file, first, last });
    return stop;
  }, [source, first, last, report, loading, failed]);

  const current = state && state.file === source?.file && state.first === first && state.last === last ? state : undefined;
  const address = source?.address;
  const previous = source?.previous?.first === first && source.previous.last === last ? source.previous : undefined;
  // Only an explicit refresh may use the last good reading, even if a retry follows a failed refresh.
  const baseline = current?.snapshot ? { first, last, snapshot: current.snapshot } : previous;
  const busy = loading || (!!source && !current && !failed);
  const snapshot = !failed && !loading ? current?.snapshot : undefined;
  function loadFile(input: HTMLInputElement, compare: boolean) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    setSource({ file, previous: compare ? baseline : undefined });
    setUrl('');
    setFailed(false);
    setState(undefined);
    report(null);
  }
  async function fetchFeed(address: string, previous?: Reading) {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    report(null);
    if (!previous) {
      setSource(undefined);
      setState(undefined);
    }
    try {
      const file = await readCalendar(address, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
      if (!controller.signal.aborted) {
        setSource({ file, address, previous });
        setState(undefined);
        setUrl('');
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  function remove() {
    request.current?.abort();
    setSource(undefined);
    setState(undefined);
    setFailed(false);
    setLoading(false);
    setUrl('');
    report(undefined);
  }
  const fileInput = <input disabled={busy} type="file" accept=".ics,text/calendar" className="max-w-full text-sm" aria-label={t('calendar.file')}
    onChange={event => loadFile(event.currentTarget, false)} />;
  const status = <>
    {busy && <p role="status">{t('calendar.loading')}</p>}
    {failed && <p role="alert">{t('capacity.failed')}</p>}
    {!busy && !failed && current && !snapshot && <p role="alert">
      {t(current.partial ? 'calendarRefresh.partial' : 'calendar.failed')}
    </p>}
  </>;
  if (localReview) return <div className="grid gap-1">
    <label className="grid gap-1">{t('workContext.file')}{fileInput}</label>
    {status}
    {snapshot && <p role="status">{t('workContext.events', { count: snapshot.events.length })}</p>}
    {source && <Button variant="ghost" className="justify-self-start" onClick={remove}>{t('calendar.clear')}</Button>}
  </div>;
  const controls = (
    <>
      <form className="my-3 flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        if (!busy && url.trim()) void fetchFeed(url.trim());
      }}>
        <input className="db-control min-w-0 flex-1 p-2" type="password" autoComplete="off" disabled={busy}
          placeholder={t('capacity.url')} aria-label={t('capacity.url')} value={url} onChange={event => setUrl(event.target.value)} />
        <Button variant="outline" type="submit" disabled={!url.trim() || busy}>{t('capacity.load')}</Button>
      </form>
      {fileInput}
    </>
  );
  return <details className="rounded border border-line p-4">
    <summary className="cursor-pointer font-medium">{t('calendar.title')}</summary>
    <p className="my-3 text-sm text-muted">{t('calendar.hint')}</p>
    {source && baseline ? <>
      <div className="flex flex-wrap items-center gap-2">
        {address ?
          <Button variant="outline" disabled={busy} onClick={() => void fetchFeed(address, baseline)}>
            {t('calendarRefresh.feed')}
          </Button> :
          <>
            <Button variant="outline" disabled={busy} onClick={() => update.current?.click()}>{t('calendarRefresh.file')}</Button>
            <input ref={update} hidden type="file" accept=".ics,text/calendar" aria-label={t('calendarRefresh.updatedFile')}
              onChange={event => loadFile(event.currentTarget, true)} />
          </>}
        <Button variant="ghost" onClick={remove}>{t('calendar.clear')}</Button>
      </div>
      {!address && <p className="mt-2 text-sm text-muted">{t('calendarRefresh.fileHint')}</p>}
      <details className="my-3 text-sm">
        <summary className="cursor-pointer underline">{t('calendarRefresh.replace')}</summary>
        {controls}
      </details>
    </> : <>
      {controls}
      {(source || failed || loading) && <Button variant="ghost" onClick={remove}>{t('calendar.clear')}</Button>}
    </>}
    {status}
    {snapshot && previous && <CalendarChanges comparison={compareCalendars(previous.snapshot, snapshot)} />}
    {snapshot && (!snapshot.events.length ? <p role="status">{t('calendar.empty')}</p>
      : <ul>{snapshot.events.map(({ date, start, duration, label }, index) =>
        <li key={index} className="flex flex-wrap items-center gap-2 border-t border-line py-2 text-sm">
          <span className="break-all">{date} · {start === null ? t('calendar.allDay') : formatTime(start) + ' · ' + formatMinutes(duration)} · {label || t('calendar.untitled')}</span>
          <Link className="underline" state={{date,meeting:(start === null ? '' : formatTime(start) + ' ') + (label || t('calendar.untitled'))}} to={'/notes?date=' + date}>{t('journal.notes')}</Link>
          {date >= todayString() && <Button variant="outline" size="sm" asChild><Link to={'/planner?' + new URLSearchParams({
            date, schedule: label || t('calendar.untitled'), ...(start === null ? {} : { start: formatTime(start), duration: String(duration) })
          })}>{t('calendar.copy')}</Link></Button>}
        </li>)}</ul>)}
  </details>;
}
