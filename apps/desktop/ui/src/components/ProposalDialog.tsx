import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { hasPendingPlan } from '@/hooks/use-planner-draft';
import { useConfig } from '@/hooks/use-config';
import { decideProposal, getCalendar, getProposal, reviewProposal, type PlanProposal, type SessionReview } from '@/lib/api';
import { outsideLimits, overlappingBlock, type ProposalChoice } from '@/lib/proposal-comparison';
import { formatMinutes, formatPlanDate, parseTime, todayString } from '@/lib/utils';
import { blockTime } from './planner/DayOverview';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

type Session = PlanProposal['proposal']['sessions'][number];
type Calendar = Awaited<ReturnType<typeof getCalendar>>;
type Checked = SessionReview & { sessions: Session[]; calendar: Calendar };
type Props = {
  item: PlanProposal;
  reject: boolean;
  pending: boolean;
  comparison?: ProposalChoice;
  close: (decided?: boolean) => void;
  restoreFocus: () => void;
};

export function sessionLabel(session: Session, format: '12h' | '24h') {
  const start = parseTime(session.start);
  return formatPlanDate(session.date) + ' · ' + blockTime(start, format) + ' – ' + blockTime(start + session.duration, format);
}

function sameSession(a: Session, b: Session) {
  return a.date === b.date && a.start === b.start && a.duration === b.duration;
}

function matches(item: PlanProposal, expected: Checked | null) {
  if (!expected) return item.status === 'rejected';
  // A different reviewer may have approved their own edits while the reply was lost.
  return item.status === 'approved' && item.fingerprint === expected.fingerprint &&
    expected.sessions.every(({ date }) => !!expected.block_ids[date] && item.block_ids[date] === expected.block_ids[date]);
}

export function ProposalDialog({ item, reject, pending, comparison, close, restoreFocus }: Props) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const config = useConfig().data;
  const format = config?.time_format ?? '24h';
  const { first, last, sessions: original, task, agent } = item.proposal;
  const limits = comparison?.limits;
  const closed = t(comparison ? 'negotiation.closed' : 'proposals.closed');
  const [rows, setRows] = useState(() => (comparison?.adjusted ?? original).map(session => ({ session, include: true })));
  const selected = rows.filter(row => row.include).map(row => row.session);
  const total = selected.reduce((sum, session) => sum + session.duration, 0);
  const edited = selected.length !== original.length || selected.some((s, i) => !sameSession(s, original[i]));
  const title = useRef<HTMLHeadingElement>(null);
  const calendar = useQuery({
    queryKey: ['plan', 'calendar', first, last],
    queryFn: ({ signal }) => getCalendar(first, last, signal),
    enabled: !reject && pending,
    staleTime: 0,
  });

  const estimate = task.details?.estimate;
  const linked = Object.values(calendar.data ?? {}).flat()
    .reduce((sum, b) => sum + (b.task_id === task.id ? b.duration : 0), 0);

  function validate(sessions: Session[]) {
    const now = new Date();
    const today = todayString();
    if (!pending || Date.parse(item.expires_at) <= now.getTime()) throw new Error(closed);
    if (limits && sessions.some(session => outsideLimits(session, limits))) {
      throw new Error(t('negotiation.revise'));
    }
    for (const { date, start } of sessions) {
      if (date < today || (date === today && parseTime(start) <= now.getHours() * 60 + now.getMinutes())) {
        throw new Error(t('proposals.elapsed', { date: formatPlanDate(date) }));
      }
      if (hasPendingPlan(date)) {
        throw new Error(t('multiDay.draft', { date: formatPlanDate(date) }));
      }
    }
  }

  const check = useMutation({
    retry: false,
    mutationFn: async (sessions: Session[]): Promise<Checked> => {
      validate(sessions);
      if (!calendar.data || calendar.error) throw new Error(t('weeklySessions.stale'));
      const result = await reviewProposal(item.id, sessions);
      // The socket can miss an update while this dialog is open. Refresh
      // after review so the reviewer sees the latest linked commitments.
      const current = await calendar.refetch({ throwOnError: true });
      if (!current.data) throw new Error(t('weeklySessions.stale'));
      return { ...result, sessions, calendar: current.data };
    },
    onSuccess: () => title.current?.focus(),
  });
  const checked = check.data;
  const stale = checked && (calendar.error || checked.calendar !== calendar.data);
  const decision = useMutation({
    retry: false,
    mutationFn: async (expected: Checked | null) => {
      validate(expected?.sessions ?? []);
      if (expected && stale) throw new Error(t('weeklySessions.stale'));
      try {
        const response = await decideProposal(item.id, expected && {
          fingerprint: expected.fingerprint, sessions: expected.sessions,
        });
        if (matches(response, expected)) return expected ? 'proposals.saved' : 'proposals.rejection';
      } catch (error) {
        const actual = await getProposal(item.id).catch(() => undefined);
        if (actual && matches(actual, expected)) return 'proposals.recovered';
        if (actual) throw error;
      }
      throw new Error(t('proposals.uncertain'));
    },
    onSuccess: async message => {
      toast.success(t(message));
      await client.invalidateQueries({ queryKey: ['proposals'] });
      close(true);
    },
    onError: () => client.invalidateQueries({ queryKey: ['proposals'] }),
    onSettled: () => {
      if (!reject) for (const key of ['plan', 'compare', 'backlog']) void client.invalidateQueries({ queryKey: [key] });
    },
  });
  const busy = check.isPending || decision.isPending;
  const error = decision.error ?? check.error ?? (!reject && calendar.error);
  function edit(index: number, patch: Partial<Session>, include = rows[index].include) {
    check.reset();
    setRows(rows.map((row, i) => i === index ? { session: { ...row.session, ...patch }, include } : row));
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent onCloseAutoFocus={event => { event.preventDefault(); restoreFocus(); }}>
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1}>
            {t(reject ? 'proposals.confirmReject' : checked ? 'proposals.approval' : 'proposals.review')}
          </DialogTitle>
          <DialogDescription>{t(reject ? 'proposals.rejectHint' : checked ? 'proposals.approvalHint' : 'proposals.editHint')}</DialogDescription>
        </DialogHeader>
        <h3 className="break-words font-medium">{task.label}</h3>
        <p className="mb-4 break-words text-sm text-muted"><bdi>{agent}</bdi> · {formatPlanDate(first)} – {formatPlanDate(last)}</p>

        {limits && pending && (
          <p className="mb-3 text-sm font-medium">
            {t('negotiation.limits', { start: blockTime(limits.start, format), end: blockTime(limits.end, format) })}
            {limits.deadline && ' · ' + t('negotiation.by', { date: formatPlanDate(limits.deadline) })}
          </p>
        )}
        {!reject && pending && calendar.data && !!estimate && (
          <div className="mb-3 text-sm text-muted">
            <p>{t('proposals.breakdown', { estimate: formatMinutes(estimate), linked: formatMinutes(linked) })}</p>
            {linked + total > estimate && <p className="status-warning mt-1 rounded p-2 text-ink">
              {t('proposals.excess', { time: formatMinutes(linked + total - estimate) })}
            </p>}
          </div>
        )}
        {!reject && pending && (
          checked ? (
            <>
              {!edited && checked.fingerprint !== item.fingerprint && (
                <p className="status-warning mb-3 rounded p-3 text-sm" role="status">{t('proposals.updated')}</p>
              )}
              <ol className="divide-y divide-line border-y border-line text-sm tabular-nums">
                {rows.map(({ include, session }, i) => (
                  <li key={original[i].date} className="grid gap-1 py-3">
                    {include ? (
                      <>
                        <strong className="font-medium">{sessionLabel(session, format)} · {formatMinutes(session.duration)}</strong>
                        {!sameSession(session, original[i]) && (
                          <span className="text-muted">{t('proposals.changed', { session: sessionLabel(original[i], format) })}</span>
                        )}
                      </>
                    ) : <span className="text-muted">{t('proposals.omitted')} · {sessionLabel(original[i], format)}</span>}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <form id="proposal-review" onSubmit={event => {
              event.preventDefault();
              if (selected.length && !busy) check.mutate(selected);
            }}>
              <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
                {rows.map(({ session, include }, i) => {
                  const overlap = include && calendar.data && overlappingBlock(session, calendar.data);
                  return (
                    <div className="rounded border border-line p-3" key={original[i].date}
                      role="group" aria-label={sessionLabel(original[i], format)}>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 font-medium tabular-nums">
                        <input type="checkbox" className="size-4" checked={include}
                          aria-label={t('proposals.include', { date: formatPlanDate(original[i].date) })}
                          onChange={event => edit(i, {}, event.target.checked)} />
                        {sessionLabel(original[i], format)}
                      </label>
                      {include && (
                        <div className="grid gap-2 sm:grid-cols-3">
                          <label>{t('proposals.date')}
                            <Input type="date" min={first} max={last} required value={session.date}
                              onChange={event => edit(i, { date: event.target.value })} />
                          </label>
                          <label>{t('multiDay.start')}
                            <Input type="time" required value={session.start}
                              onChange={event => edit(i, { start: event.target.value })} />
                          </label>
                          <label>{t('planner.durationMinutes')}
                            <Input type="number" min={Math.max(15, config?.min_duration ?? 15)} max={config?.max_duration ?? 480}
                              required value={session.duration || ''} onChange={event => edit(i, { duration: Number(event.target.value) })} />
                          </label>
                        </div>
                      )}
                      {limits && include && outsideLimits(session, limits) &&
                        <p className="mt-2 text-danger">{t('negotiation.revise')}</p>}
                      {overlap && <p className="mt-2 break-words text-danger" role="status">
                        {t('proposals.overlap', { label: overlap.label, start: blockTime(parseTime(overlap.start), format) })}
                      </p>}
                    </div>
                  );
                })}
              </fieldset>
            </form>
          )
        )}
        <div className="sticky -bottom-6 mt-2 grid gap-2 bg-surface py-3">
          {!pending && !busy ? <p role="alert">{closed}</p> : (
            <>
              {!reject && <p className="text-sm font-medium tabular-nums">
                {t('proposals.total', { count: selected.length, time: formatMinutes(total) })}
              </p>}
              {busy ? <p role="status">{t(check.isPending ? 'proposals.checking' : 'proposals.saving')}</p>
                : (error || stale) && <p role="alert" className="text-sm text-danger">
                  {error ? error.message : t('weeklySessions.stale')}
                </p>}
              <div className="flex flex-wrap justify-end gap-2">
                {reject ? (
                  <>
                    <Button disabled={busy} variant="outline" onClick={() => close()}>{t('proposals.cancel')}</Button>
                    <Button disabled={busy || !!decision.error} variant="danger" onClick={() => decision.mutate(null)}>
                      {t('proposals.confirmReject')}
                    </Button>
                  </>
                ) : checked ? (
                  <>
                    <Button disabled={busy} variant="outline" onClick={() => { decision.reset(); check.reset(); title.current?.focus(); }}>
                      {t('weeklySessions.back')}
                    </Button>
                    <Button disabled={busy || !!stale || !!error || calendar.isFetching} onClick={() => decision.mutate(checked)}>
                      {t('proposals.approve')}
                    </Button>
                  </>
                ) : (
                  <>
                    {edited && <Button variant="ghost" disabled={busy} onClick={() => {
                      check.reset();
                      setRows(original.map(session => ({ session, include: true })));
                    }}>{t('proposals.undoEdits')}</Button>}
                    {calendar.error ? <Button variant="outline" onClick={() => void calendar.refetch()}>{t('app.retry')}</Button> :
                      <Button form="proposal-review" type="submit" disabled={busy || !selected.length || !calendar.data || calendar.isFetching}>
                        {t('proposals.check')}
                      </Button>}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
