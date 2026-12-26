import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';

import { ProposalComparison } from '@/components/ProposalComparison';
import type { ProposalChoice } from '@/lib/proposal-comparison';
import { ProposalDialog, sessionLabel } from '@/components/ProposalDialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfig } from '@/hooks/use-config';
import { useLocalClock } from '@/hooks/use-local-clock';
import { locale } from '@/i18n';
import { getProposals, type PlanProposal } from '@/lib/api';
import { formatMinutes } from '@/lib/utils';

type Choice = { item: PlanProposal; reject: boolean; trigger: HTMLButtonElement; comparison?: ProposalChoice };

export function ProposalsPage() {
  const { t } = useTranslation();
  const clock = useLocalClock();
  const timeFormat = useConfig().data?.time_format ?? '24h';
  const [choice, setChoice] = useState<Choice>();
  const [pair, setPair] = useState<{ firstId: string; secondId: string }>();
  const heading = useRef<HTMLParagraphElement>(null);
  const list = useQuery({
    queryKey: ['proposals', 'list'], queryFn: ({ signal }) => getProposals(signal),
    retry: false, refetchOnWindowFocus: true, staleTime: 0,
  });
  const timestamp = new Intl.DateTimeFormat(locale(), {
    dateStyle: 'medium', timeStyle: 'short', hour12: timeFormat === '12h',
  });
  const statusOf = (item: PlanProposal) =>
    item.status === 'pending' && Date.parse(item.expires_at) <= clock.getTime() ? 'expired' : item.status;
  const items = list.data ?? [];
  const pending = items.filter(item => statusOf(item) === 'pending');
  const history = items.filter(item => statusOf(item) !== 'pending');

  function card(item: PlanProposal) {
    const { task, agent, sessions } = item.proposal;
    const status = statusOf(item);
    const rival = status === 'pending' && pending.find(other =>
      other.id !== item.id && other.proposal.task.id === task.id);
    const total = sessions.reduce((sum, session) => sum + session.duration, 0);
    return (
      <Card key={item.id} className="p-4 sm:p-5">
        <article className="grid grid-cols-1 gap-3" aria-labelledby={'proposal-' + item.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="db-section-title break-words" id={'proposal-' + item.id}>{task.label}</h2>
              <p className="mt-1 break-words text-sm text-muted">
                <bdi>{agent}</bdi> · <time dateTime={item.created_at}>{timestamp.format(new Date(item.created_at))}</time>
              </p>
            </div>
            {status === 'pending' ?
              <time dateTime={item.expires_at} className="text-sm text-muted">
                {t('proposals.expires', { time: timestamp.format(new Date(item.expires_at)) })}
              </time> :
              <strong className="text-sm font-medium">{t(`proposals.${status}` as const)}</strong>}
          </div>
          <ul className="grid max-h-56 gap-2 overflow-auto text-sm tabular-nums sm:grid-cols-2">
            {sessions.map(session => (
              <li key={session.date}>
                <Link className="inline-block py-1 underline underline-offset-4" to={'/planner?date=' + session.date}>
                  {sessionLabel(session, timeFormat)}
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <strong className="text-sm font-medium">{t('proposals.total', { count: sessions.length, time: formatMinutes(total) })}</strong>
            {status === 'pending' && (
              <div className="flex flex-wrap gap-2">
                {rival && <Button variant="outline" onClick={() => setPair({ firstId: item.id, secondId: rival.id })}>
                  {t('negotiation.compare')}
                </Button>}
                <Button variant="ghost" onClick={e => setChoice({ item, reject: true, trigger: e.currentTarget })}>
                  {t('proposals.reject')}
                </Button>
                <Button onClick={e => setChoice({ item, reject: false, trigger: e.currentTarget })}>
                  {t('proposals.review')}
                </Button>
              </div>
            )}
          </div>
        </article>
      </Card>
    );
  }

  return (
    <div className="grid max-w-4xl grid-cols-1 gap-4">
      <p className="text-sm text-muted" tabIndex={-1} ref={heading}>{t('proposals.hint')}</p>
      {list.isLoading && <p role="status">{t('app.loadingPage')}</p>}
      {list.error ? (
        <p role="alert" className="text-danger">
          {t('proposals.loadFailed')} {list.error.message}{' '}
          <Button variant="outline" disabled={list.isFetching} onClick={() => void list.refetch()}>{t('app.retry')}</Button>
        </p>
      ) : list.data && (
        pair ? (
          <ProposalComparison
            {...pair} items={pending} now={clock} format={timeFormat}
            back={() => { setPair(undefined); heading.current?.focus(); }}
            choose={(item, trigger, comparison) => setChoice({ item, trigger, comparison, reject: false })}
          />
        ) : pending.length ? <>
          <p role="status" className="font-medium">{t('proposals.pendingCount', { count: pending.length })}</p>
          {pending.map(card)}
        </> : (
          <Card className="grid justify-items-center gap-2 px-5 py-10 text-center">
            <Inbox className="size-7 text-muted" aria-hidden="true" />
            <p role="status" className="font-medium">{t('proposals.empty')}</p>
            <p className="max-w-md text-sm text-muted">{t('proposals.emptyHint')}</p>
          </Card>
        )
      )}
      {!pair && !list.error && history.length > 0 && (
        <details>
          <summary className="cursor-pointer py-3 font-medium">{t('proposals.history')} ({history.length})</summary>
          <div className="grid gap-3">{history.map(card)}</div>
        </details>
      )}
      {choice && (
        <ProposalDialog
          item={choice.item} reject={choice.reject} comparison={choice.comparison}
          pending={!list.error && pending.some(item => item.id === choice.item.id) &&
            (!choice.comparison || pending.some(item => item.id === choice.comparison?.rivalId))}
          close={decided => {
            if (decided) setPair(undefined);
            setChoice(undefined);
          }}
          restoreFocus={() => (choice.trigger.isConnected ? choice.trigger : heading.current)?.focus()}
        />
      )}
    </div>
  );
}
