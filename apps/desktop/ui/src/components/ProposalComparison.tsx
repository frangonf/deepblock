import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { getCalendar, type PlanProposal } from '@/lib/api';
import { compareSessions, type ProposalChoice, type ProposalLimits } from '@/lib/proposal-comparison';
import { formatMinutes, formatPlanDate, parseTime } from '@/lib/utils';
import { blockTime } from './planner/DayOverview';
import { sessionLabel } from './ProposalDialog';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Select } from './ui/select';

type Props = {
  items: PlanProposal[];
  firstId: string;
  secondId: string;
  now: Date;
  format: '12h' | '24h';
  back: () => void;
  choose: (item: PlanProposal, trigger: HTMLButtonElement, choice: ProposalChoice) => void;
};

function Candidate({ item, rivalId, limits, now, format, choose }: Pick<Props, 'choose' | 'now' | 'format'> & {
  item: PlanProposal;
  rivalId: string;
  limits: ProposalLimits;
}) {
  const { t } = useTranslation();
  const { first, last, sessions, task, agent } = item.proposal;
  const calendar = useQuery({
    queryKey: ['plan', 'calendar', first, last],
    queryFn: ({ signal }) => getCalendar(first, last, signal),
    staleTime: 0,
  });
  const result = calendar.data && !calendar.error && compareSessions(sessions, calendar.data, limits, now);
  return (
    <Card className="min-w-0 p-4">
      <article className="grid gap-3 text-sm" aria-label={agent}>
        <h3 className="db-section-title break-all"><bdi>{agent}</bdi></h3>
        <p className="break-words">{task.label}</p>
        {calendar.error ? <p role="alert">
          {calendar.error.message} <Button size="sm" onClick={() => void calendar.refetch()}>{t('app.retry')}</Button>
        </p> : !result ? <p role="status">{t('app.loadingPage')}</p> : (
          <>
            <div className="grid gap-1">
              <strong>{t('proposals.total', { count: sessions.length, time: formatMinutes(result.total) })}</strong>
              <span>{t('negotiation.longest', { time: formatMinutes(result.longest) })}</span>
              <span>{t('negotiation.last', { date: formatPlanDate(result.rows[result.rows.length - 1].session.date) })}</span>
              <p className={result.conflicts ? 'status-warning rounded p-2' : 'text-accent'}>
                {result.conflicts ? t('negotiation.conflicts', { count: result.conflicts }) : t('negotiation.fits')}
              </p>
            </div>
            <ol className="max-h-64 divide-y divide-line overflow-auto border-y border-line tabular-nums">
              {result.rows.map(({ session, elapsed, late, outsideHours, conflict, adjustment }) => (
                <li key={session.date} className="py-2">
                  {sessionLabel(session, format)}
                  <div className="break-words text-danger">
                    {elapsed && <p>{t('negotiation.elapsed')}</p>}
                    {late && <p>{t('negotiation.late')}</p>}
                    {outsideHours && <p>{t('negotiation.outside')}</p>}
                    {conflict && <p>{t('proposals.overlap', { label: conflict.label, start: blockTime(parseTime(conflict.start), format) })}</p>}
                  </div>
                  {result.adjusted && adjustment !== undefined && (
                    <p className="font-medium">{t('negotiation.suggest', {
                      start: blockTime(adjustment, format), end: blockTime(adjustment + session.duration, format),
                    })}</p>
                  )}
                </li>
              ))}
            </ol>
            {result.adjusted && <p className="text-muted">{t('negotiation.adjustHint')}</p>}
            <div className="flex flex-wrap gap-2">
              {result.adjusted && <Button disabled={calendar.isFetching}
                onClick={event => choose(item, event.currentTarget, { rivalId, limits, adjusted: result.adjusted })}>
                {t('negotiation.adjust')}
              </Button>}
              <Button variant={result.conflicts ? 'outline' : 'default'} disabled={calendar.isFetching}
                onClick={event => choose(item, event.currentTarget, { rivalId, limits })}>
                {result.conflicts ? t('negotiation.edit') : t('proposals.review')}
              </Button>
            </div>
          </>
        )}
      </article>
    </Card>
  );
}

export function ProposalComparison({ items, firstId, secondId, now, format, back, choose }: Props) {
  const { t } = useTranslation();
  const first = items.find(item => item.id === firstId);
  const others = items.filter(item => item.id !== firstId && item.proposal.task.id === first?.proposal.task.id);
  const [selected, setSelected] = useState(secondId);
  const second = others.find(item => item.id === selected);
  const [from, setFrom] = useState('09:00');
  const [until, setUntil] = useState('17:00');
  const [deadline, setDeadline] = useState(first?.proposal.task.details?.deadline ?? '');
  const limits = { start: parseTime(from), end: parseTime(until), deadline };
  return (
    <section className="grid gap-4" aria-label={t('negotiation.compare')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="db-section-title">{t('negotiation.compare')}</h2>
        <Button size="sm" variant="outline" onClick={back}>{t('negotiation.back')}</Button>
      </div>
      {!first || !second ? <p role="alert">{t('negotiation.closed')}</p> : (
        <>
          <p className="text-sm text-muted">{t('negotiation.hint')}</p>
          {others.length > 1 && <label className="min-w-0 text-sm">{t('negotiation.other')}
            <Select value={selected} onChange={event => setSelected(event.target.value)}>
              {others.map((item, index) => <option key={item.id} value={item.id}>
                {index + 1} · {item.proposal.agent} · {sessionLabel(item.proposal.sessions[0], format)}
              </option>)}
            </Select>
          </label>}
          <fieldset className="grid min-w-0 gap-3 text-sm sm:grid-cols-3">
            <label>{t('negotiation.from')}<Input type="time" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label>{t('negotiation.until')}<Input type="time" value={until} onChange={e => setUntil(e.target.value)} /></label>
            <label>{t('negotiation.deadline')}<Input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} /></label>
          </fieldset>
          {limits.start < limits.end ? (
            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
              {[first, second].map(item => (
                <Candidate key={item.id} item={item} rivalId={item === first ? second.id : first.id}
                  limits={limits} now={now} format={format} choose={choose} />
              ))}
            </div>
          ) : <p role="alert">{t('negotiation.invalid')}</p>}
        </>
      )}
    </section>
  );
}
