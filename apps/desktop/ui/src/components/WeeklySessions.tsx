import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { getPlan, scheduleSessions, type getCalendar, type SessionProposal } from '@/lib/api';
import type { spreadEstimate } from '@/lib/capacity';
import { formatMinutes, formatTime, parseTime, todayString } from '@/lib/utils';
import { hasPendingPlan } from '@/hooks/use-planner-draft';
import type { CalendarWindow } from './CalendarContext';
import { createDraftId } from './planner/calendarDraft';
import { blockTime } from './planner/DayOverview';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type Props = Pick<SessionProposal, 'first' | 'last' | 'task' | 'progress_fingerprint'> & {
  recovery?: boolean;
  estimate: number;
  linked: number;
  sessions: ReturnType<typeof spreadEstimate>['sessions'];
  dayFormat: Intl.DateTimeFormat;
  timeFormat: '12h' | '24h';
  calendar: Awaited<ReturnType<typeof getCalendar>>;
  overlay: CalendarWindow;
};

type Review = Pick<Props, 'calendar' | 'overlay'> & {
  proposal: SessionProposal;
  today: string;
  total: number;
  remaining: number;
};

type Preview = Awaited<ReturnType<typeof scheduleSessions>>;

// The same times can be scheduled independently by another client. Only the
// block IDs from our own preview identify this attempt after a lost response.
async function landed(proposal: SessionProposal, preview: Preview) {
  const found = await Promise.all(proposal.sessions.map(async ({ date }) => {
    const plan = await getPlan(date, undefined, true);
    return plan.revisions.at(-1)?.blocks.some(block =>
      block.id === preview.block_ids[date] && block.metadata.backlog_task_id === proposal.task.id);
  }));
  return found.every(Boolean);
}

function expired({ today, proposal }: Review) {
  const now = new Date();
  return today !== todayString() || proposal.sessions.some(item =>
    item.date === today && parseTime(item.start) <= now.getHours() * 60 + now.getMinutes());
}

export function WeeklySessions({ first, last, task, progress_fingerprint, recovery, estimate, linked, sessions, dayFormat, timeFormat, calendar, overlay }: Props) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const reviewButton = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLElement>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [review, setReview] = useState<Review>();
  const chosen = sessions.filter(item => !skipped.includes(item.date))
    .map(item => ({ ...item, start: formatTime(item.start) }));
  const total = chosen.reduce((sum, item) => sum + item.duration, 0);
  const remaining = Math.max(0, estimate - linked - total);
  const stale = review && (review.overlay !== overlay || review.calendar !== calendar ||
    review.proposal.task !== task || review.proposal.progress_fingerprint !== progress_fingerprint || expired(review));

  const refresh = () => Promise.all(['plan', 'compare', 'backlog'].map(key =>
    client.invalidateQueries({ queryKey: [key] })));
  const preview = useMutation({
    mutationFn: (proposal: SessionProposal) => scheduleSessions(proposal),
    retry: false,
    onError: refresh,
  });
  const commit = useMutation({
    retry: false,
    mutationFn: async ({ checked, result }: { checked: Review; result: Preview }) => {
      if (stale || expired(checked)) throw new Error(t('weeklySessions.stale'));
      const { proposal } = checked;
      const draft = proposal.sessions.find(item => hasPendingPlan(item.date));
      if (draft) throw new Error(t('multiDay.draft', { date: dateLabel(draft.date) }));
      try {
        await scheduleSessions(proposal, result.fingerprint);
        return 'multiDay.success';
      } catch (error) {
        if (await landed(proposal, result).catch(() => false)) return 'multiDay.landed';
        throw error;
      }
    },
    onSuccess: message => {
      toast.success(t(message));
      setReview(undefined);
      setSkipped([]);
    },
    onSettled: refresh,
  });
  const busy = preview.isPending || commit.isPending;
  const error = preview.error ?? commit.error;
  const dateLabel = (date: string) => dayFormat.format(new Date(date + 'T12:00:00'));
  const timeRange = (start: number, duration: number) =>
    blockTime(start, timeFormat) + ' – ' + blockTime(start + duration, timeFormat);
  function openReview() {
    const proposal = { task, first, last, progress_fingerprint, sessions: chosen, submission_id: createDraftId() };
    commit.reset();
    setReview({ proposal, today: todayString(), calendar, overlay, total, remaining });
    preview.mutate(proposal);
  }

  return (
    <details open={recovery || undefined} className="rounded border border-line p-3 text-sm">
      <summary ref={summary} className="cursor-pointer font-medium">{t(recovery ? 'recoverEffort.title' : 'capacity.spread')}</summary>
      <p className="my-2 text-muted">
        {t(recovery ? 'recoverEffort.breakdown' : 'capacity.breakdown', { estimate: formatMinutes(estimate), linked: formatMinutes(linked) })}
      </p>
      {sessions.length === 0 ? (
        <p>{t(remaining ? 'capacity.full' : 'weeklySessions.covered')}</p>
      ) : (
        <>
          <p>{t(recovery ? 'recoverEffort.hint' : 'capacity.separate')}</p>
          <ol className="mt-2 grid gap-2">
            {sessions.map(({ date, start, duration }) => (
              <li key={date} className="flex flex-wrap items-center justify-between gap-x-4 rounded border border-line px-3">
                <label className="flex min-h-11 flex-auto cursor-pointer items-center gap-3">
                  <input type="checkbox" className="size-4" checked={!skipped.includes(date)}
                    onChange={event => setSkipped(event.target.checked
                      ? skipped.filter(day => day !== date) : [...skipped, date])} />
                  <span className="flex flex-wrap gap-x-3">
                    <time dateTime={date} className="font-medium">{dateLabel(date)}</time>
                    <span className="tabular-nums">{timeRange(start, duration)} · {formatMinutes(duration)}</span>
                  </span>
                </label>
                <Link className="inline-flex min-h-10 items-center underline"
                  aria-label={t('weeklySessions.openOn', { date: dateLabel(date) })}
                  to={'/planner?' + new URLSearchParams({
                    date, scheduleTask: task.id, start: formatTime(start), duration: String(duration),
                  })}>
                  {t('weeklySessions.open')}
                </Link>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="tabular-nums">
              {t('weeklySessions.total', { selected: formatMinutes(total), remaining: formatMinutes(remaining) })}
            </p>
            <Button ref={reviewButton} className="whitespace-normal" disabled={busy || !chosen.length} onClick={openReview}>
              {t('weeklySessions.review')}
            </Button>
          </div>
        </>
      )}
      {review && (
        <Dialog open onOpenChange={open => { if (!open && !busy) setReview(undefined); }}>
          <DialogContent onCloseAutoFocus={event => {
            event.preventDefault();
            const button = reviewButton.current;
            (button && !button.disabled ? button : summary.current)?.focus();
          }}>
            <DialogHeader>
              <DialogTitle>{t('weeklySessions.review')}</DialogTitle>
              <DialogDescription>{t('weeklySessions.hint')}</DialogDescription>
            </DialogHeader>
            <h3 className="break-words font-medium">{review.proposal.task.label}</h3>
            <p className="mb-3 text-sm text-muted">
              {t('weeklySessions.total', { selected: formatMinutes(review.total), remaining: formatMinutes(review.remaining) })}
            </p>
            <ol className="grid gap-2">
              {review.proposal.sessions.map(({ date, start, duration }) => (
                <li key={date} className="flex flex-wrap justify-between gap-x-3 rounded border border-line p-2 text-sm">
                  <time dateTime={date}>{dateLabel(date)}</time>
                  <strong className="tabular-nums">{timeRange(parseTime(start), duration)} · {formatMinutes(duration)}</strong>
                </li>
              ))}
            </ol>
            <div className="sticky -bottom-6 mt-3 bg-surface py-3">
              {busy ? <p role="status">{t(preview.isPending ? 'multiDay.pending' : 'planner.saving')}</p>
                : (error || stale) && <p role="alert" className="mb-2 text-sm text-danger">
                  {error?.message ?? t('weeklySessions.stale')} {commit.error && t('weeklySessions.check')}
                </p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" disabled={busy} onClick={() => setReview(undefined)}>
                  {t('weeklySessions.back')}
                </Button>
                <Button disabled={busy || !preview.data || !!error || stale}
                  onClick={() => preview.data && commit.mutate({ checked: review, result: preview.data })}>
                  {t('weeklySessions.save')}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </details>
  );
}
