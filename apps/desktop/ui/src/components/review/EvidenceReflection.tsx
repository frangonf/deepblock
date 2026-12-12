import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { locale } from '@/i18n';
import { getContext, getIntentHistory } from '@/lib/api';
import { useSamples } from '@/lib/recording';
import { Select } from '@/components/ui/select';
import { assess, groupSessions, type Interpretation } from '@/lib/reflection';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function EvidenceReflection({ date }: { date: string }) {
  const { t } = useTranslation();
  const samples = useSamples(date);
  const history = useQuery({ queryKey: ['intent-history', date], queryFn: () => getIntentHistory(date) });
  const catalog = useQuery({ queryKey: ['context'], queryFn: getContext });
  const result = useMemo(() => assess(samples.data ?? [], history.data ?? [], catalog.data?.projects ?? []),
    [samples.data, history.data, catalog.data]);
  if (samples.error || history.error || catalog.error) return <p role="status">{t('evidence.unavailable')}</p>;
  if (!samples.data || samples.data.length < 2 || !history.data || !catalog.data) return null;
  const clock = new Intl.DateTimeFormat(locale(), { timeStyle: 'medium' });
  const duration = new Intl.NumberFormat(locale(), { style: 'unit', unit: 'second', maximumFractionDigits: 0 });
  return <Card>
    <CardHeader><CardTitle>{t('evidence.title')}</CardTitle></CardHeader>
    <CardContent className="grid gap-3 text-sm">
      <p className="text-muted">{t('evidence.basis')}</p>
      <dl className="grid gap-3 sm:grid-cols-3">
        {(['same', 'different', 'unresolved'] as const).map(key => <div key={key}>
          <dt className="text-muted">{t(`evidence.${key}`)}</dt>
          <dd className="font-semibold tabular-nums">{duration.format(result.totals[key] / 1000)}</dd>
        </div>)}
      </dl>
      {result.episodes.length > 0 && <SessionReview key={date} result={result} />}
      {result.episodes.length > 0 && <details>
        <summary className="cursor-pointer">{t('evidence.detail')}</summary>
        <ol className="max-h-80 overflow-y-auto">{result.episodes.map(item => <li className="break-words border-b border-line py-2" key={item.first.id}>
          {clock.format(item.first.at)} – {clock.format(item.last.at)} · {item.label} · {item.revision}
          <p>{t('evidence.comparison', { intended: item.intended.name, observed: item.project.name, app: item.first.app })}</p>
          <p className="text-xs text-muted">{t('evidence.source', { first: item.first.id, last: item.last.id, version: item.version })}</p>
        </li>)}</ol>
      </details>}
      <p>{result.totals.different > 0 ? t('evidence.shift') : result.totals.same > 0 ? t('evidence.support') : t('evidence.limits')}</p>
      <div className="flex flex-wrap gap-4">
        <Link className="underline" to={'/recording?date=' + date}>{t('evidence.correct')}</Link>
        <Link className="underline" to={'/notes?reflect=1&date=' + date}>{t('commands.reflect')}</Link>
      </div>
    </CardContent>
  </Card>;
}

function SessionReview({ result }: { result: ReturnType<typeof assess> }) {
  const { t } = useTranslation();
  const { groups, switches } = groupSessions(result.episodes);
  const [choices, set] = useState<Record<string,Interpretation>>({});
  const clock = new Intl.DateTimeFormat(locale(), {timeStyle:'medium'});
  const sessions = groups.map(group => ({
    ...group, key:JSON.stringify([group.first.first.id,group.last.last.id,group.first.version,group.first.project.id]),
  }));
  const research = sessions.reduce((sum,g) => sum + (choices[g.key] === 'research' ? g.measured : 0),0);
  return <details>
    <summary className="cursor-pointer">{t('sessions.summary',{groups:groups.length,switches})}</summary>
    <p className="my-2 text-muted">{t('sessions.hint')}</p>
    {!!research && <p role="status">{t('sessions.total',{time:Math.round(research/1000)})}</p>}
    <ol className="max-h-96 overflow-auto">{sessions.map(group =>
      <li key={group.key} className="grid gap-1 border-b border-line py-2">
        <strong>{clock.format(group.first.first.at)} – {clock.format(group.last.last.at)} · {group.first.project.name}</strong>
        <span>{[...new Set(group.evidence.map(item=>item.first.app))].join(' · ')}</span>
        <span>{t('sessions.timing',{observed:Math.round(group.measured/1000),gap:Math.round(group.gap/1000)})}</span>
        <Select aria-label={t('sessions.interpret',{name:group.first.label})} value={choices[group.key] ?? 'unsure'}
          onChange={event=>set({...choices,[group.key]:event.target.value as Interpretation})}>
          {(['unsure','project','research','unrelated'] as const).map(choice=>
            <option key={choice} value={choice}>{t(`sessions.${choice}`)}</option>)}
        </Select>
      </li>)}</ol>
  </details>;
}
