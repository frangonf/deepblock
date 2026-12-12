import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { formatTime, formatMinutes, todayString } from '@/lib/utils';
import { readCalendar } from '@/lib/feed';
import type { Occurrence } from '@/lib/calendar';

// Undefined means no overlay. Null means that an enabled calendar is unavailable.
export type CalendarWindow = { first:string; last:string; events:Occurrence[] } | null | undefined;

export function CalendarContext({ first, last, report }: { first: string; last: string; report: (events: CalendarWindow) => void }) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File>();
  const [state, setState] = useState<{ file: File; first: string; last: string; events?: Occurrence[] }>();
  const [url,setUrl] = useState('');
  const [loading,setLoading] = useState(false);
  const [failed,setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) return;
    const source = file;
    const worker = new Worker(new URL('../lib/calendar.worker.ts', import.meta.url), { type: 'module' });
    function finish(events?: Occurrence[]) {
      clearTimeout(timer);
      worker.terminate();
      setState({ first, last, file: source, events });
      report(events ? {first,last,events} : null);
    }
    const timer = setTimeout(() => finish(), 5000);
    worker.onmessage = event => finish(event.data ?? undefined);
    worker.onerror = () => finish();
    worker.postMessage({ file, first, last });
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [file, first, last, report]);
  return <details className="rounded border border-line p-4">
    <summary className="cursor-pointer font-medium">{t('calendar.title')}</summary>
    <p className="my-3 text-sm text-muted">{t('calendar.hint')}</p>
    <form className="mb-3 flex flex-wrap gap-2" onSubmit={async e => {
      e.preventDefault();
      if (loading) return;
      setLoading(true);
      setFailed(false);
      report(null);
      setState(undefined);
      setFile(undefined);
      if (input.current) input.current.value = '';
      try { setFile(await readCalendar(url, AbortSignal.timeout(10000))); }
      catch { setFailed(true); }
      finally { setLoading(false); }
    }}>
      <input className="db-control min-w-0 flex-1 p-2" type="password" autoComplete="off" disabled={loading} placeholder={t('capacity.url')} aria-label={t('capacity.url')} value={url} onChange={e => setUrl(e.target.value)}/>
      <Button variant="outline" type="submit" disabled={!url.trim() || loading}>{t('capacity.load')}</Button>
    </form>
    {failed && <p role="alert">{t('capacity.failed')}</p>}
    <input disabled={loading} ref={input} type="file" accept=".ics,text/calendar" className="max-w-full text-sm" aria-label={t('calendar.file')}
      onChange={event => { setFile(event.target.files?.[0]); report(event.target.files?.length ? null : undefined); setState(undefined); setFailed(false); setUrl(''); }} />
    {(file || failed) && <Button variant="ghost" onClick={() => {
      if (input.current) input.current.value = '';
      setFile(undefined);
      setState(undefined);
      setFailed(false);
      setUrl('');
      report(undefined);
    }}>{t('calendar.clear')}</Button>}
    {file && (state?.file !== file || state.first !== first || state.last !== last ? <p role="status">{t('calendar.loading')}</p>
      : !state.events ? <p role="alert">{t('calendar.failed')}</p>
      : !state.events.length ? <p role="status">{t('calendar.empty')}</p>
      : <ul>{state.events.map(({ date, start, duration, label }, index) =>
        <li key={index} className="flex flex-wrap items-center gap-2 border-t border-line py-2 text-sm">
          <span className="break-all">{date} · {start === null ? t('calendar.allDay') : formatTime(start) + ' · ' + formatMinutes(duration)} · {label || t('calendar.untitled')}</span>
          <Link className="underline" state={{date,meeting:(start === null ? '' : formatTime(start) + ' ') + (label || t('calendar.untitled'))}} to={'/notes?date=' + date}>{t('journal.notes')}</Link>
          {date >= todayString() && <Button variant="outline" size="sm" asChild><Link to={'/planner?' + new URLSearchParams({
            date, schedule: label || t('calendar.untitled'), ...(start === null ? {} : { start: formatTime(start), duration: String(duration) })
          })}>{t('calendar.copy')}</Link></Button>}
        </li>)}</ul>)}
  </details>;
}
