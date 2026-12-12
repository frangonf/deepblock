import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { scheduleBlock, type Block, type ScheduleProposal } from '@/lib/api';
import { formatMinutes, formatPlanDate, parseTime, shiftDate, todayString } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { blockTime } from './DayOverview';
import { isFixed } from './calendarDraft';

type Props = {
  source: string;
  blocks: Block[];
  draftDates: string[];
  timeFormat: '12h' | '24h';
  close: () => void;
  onSaved: () => Promise<void>;
};

function movable(block: Block) {
  return !isFixed(block) && block.status !== 'done' && block.actual_duration == null &&
    block.focus_rating == null && !block.reality && !('outcome_completed' in block.metadata);
}

export function ScheduleDialog({ source, blocks, draftDates, close, onSaved, timeFormat }: Props) {
  const { t } = useTranslation();
  const [block, setBlock] = useState(blocks[0]);
  const [kind, setKind] = useState<ScheduleProposal['kind']>(block && movable(block) ? 'move' : 'repeat');
  const [first, setFirst] = useState(shiftDate(source, 1));
  const [interval, setIntervalDays] = useState(7);
  const [count, setCount] = useState('3');
  const [start, setStart] = useState(block?.start ?? '');
  const [flexible, setFlexible] = useState(false);
  const [latest, setLatest] = useState('');
  const [preview, setPreview] = useState<{
    proposal: ScheduleProposal;
    result: Awaited<ReturnType<typeof scheduleBlock>>;
  }>();
  const mutation = useMutation({
    mutationFn: ({ proposal, fingerprint }: { proposal: ScheduleProposal; fingerprint?: string }) =>
      scheduleBlock(proposal, fingerprint),
    onSuccess: async (result, { proposal, fingerprint }) => {
      if (!fingerprint) {
        setPreview({ proposal, result });
        return;
      }
      await onSaved();
      toast.success(t('multiDay.success'));
      close();
    },
  });
  const busy = mutation.isPending;
  const repeat = kind === 'repeat';
  const dirty = draftDates.find(d => d === source || preview?.proposal.dates.includes(d));
  const stale = !block || !blocks.some(b => JSON.stringify(b) === JSON.stringify(block));
  const disabled = busy || !!dirty || stale;
  const after = shiftDate(source, 1);
  const range = (time: string) => {
    const mins = parseTime(time);
    return blockTime(mins, timeFormat) + ' – ' + blockTime(mins + block.duration, timeFormat);
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t('multiDay.title')}</DialogTitle>
        <DialogDescription>{t('multiDay.hint')}</DialogDescription>
      </DialogHeader>
      {stale ? <p role="alert">{t('multiDay.changed')}</p> : preview ? (
        <div className="grid gap-3">
          <strong className="break-words">{block.label} · {formatMinutes(block.duration)}</strong>
          <p className="text-sm">{repeat ? t('multiDay.copyHint') : t('multiDay.remove', { date: formatPlanDate(source) })}</p>
          <ul className="grid gap-1">
            {Object.entries(preview.result.slots).map(([day, slot]) =>
              <li key={day} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line p-2 text-sm">
                <time dateTime={day}>{formatPlanDate(day)}</time>
                {slot ? <strong className="tabular-nums">{range(slot)}</strong> :
                  <span className="text-danger">{t('multiDay.blocked')}</span>}
                {repeat && preview.proposal.dates.length > 1 && <Button variant="ghost" size="sm" disabled={busy}
                  onClick={() => {
                    mutation.mutate({ proposal: { ...preview.proposal, dates: preview.proposal.dates.filter(d => d !== day) } });
                  }}>{t('multiDay.skip', { date: day })}</Button>}
              </li>)}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => {
              setPreview(undefined);
              mutation.reset();
            }}>{t('multiDay.back')}</Button>
            <Button disabled={disabled || !!mutation.error || Object.values(preview.result.slots).some(s => !s)}
              onClick={() => mutation.mutate({ proposal: preview.proposal, fingerprint: preview.result.fingerprint })}>
              {t('multiDay.save')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={event => {
          event.preventDefault();
          if (disabled) return;
          const dates = Array.from({ length: repeat ? Number(count) : 1 }, (_, i) => shiftDate(first, interval * i));
          mutation.mutate({ proposal: { source, block, dates, kind, start, latest: flexible ? latest : null } });
        }}>
          <fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="grid gap-1 sm:col-span-2">{t('multiDay.block')}
              <Select value={block.id} onChange={event => {
                const item = blocks.find(b => b.id === event.target.value);
                if (!item) return;
                setBlock(item);
                setStart(item.start);
                setFlexible(false);
                if (!movable(item)) setKind('repeat');
              }}>
                {blocks.map(b => <option key={b.id} value={b.id}>{b.start} · {b.label}</option>)}
              </Select>
            </label>
            <label className="grid gap-1">{t('multiDay.kind')}
              <Select value={kind} onChange={event => {
                setKind(event.target.value === 'move' ? 'move' : 'repeat');
                if (first <= source) setFirst(after);
              }}>
                <option value="move" disabled={!movable(block)}>{t('multiDay.move')}</option>
                <option value="repeat">{t('multiDay.repeat')}</option>
              </Select>
            </label>
            <label className="grid gap-1">{repeat ? t('multiDay.first') : t('multiDay.date')}
              <Input type="date" required min={repeat ? after : todayString()} value={first} onChange={e => setFirst(e.target.value)} />
            </label>
            {!movable(block) && <p className="text-muted sm:col-span-2">{t('multiDay.locked')}</p>}
            {repeat && <>
              <label className="grid gap-1">{t('multiDay.cadence')}
                <Select value={interval} onChange={e => setIntervalDays(Number(e.target.value))}>
                  <option value={1}>{t('multiDay.daily')}</option>
                  <option value={7}>{t('multiDay.weekly')}</option>
                </Select>
              </label>
              <label className="grid gap-1">{t('multiDay.count')}
                <Input type="number" min={1} max={52} required value={count} onChange={e => setCount(e.target.value)} />
              </label>
            </>}
            <label className="grid gap-1">{t('multiDay.start')}
              <Input type="time" required value={start} onChange={e => setStart(e.target.value)} />
            </label>
            {flexible && <label className="grid gap-1">{t('multiDay.latest')}
              <Input type="time" required min={start} value={latest} onChange={e => setLatest(e.target.value)} />
            </label>}
            {!isFixed(block) && <label className="flex items-center gap-2 sm:col-span-2">
              <input type="checkbox" checked={flexible} onChange={e => setFlexible(e.target.checked)} />
              {t('multiDay.flex')}
            </label>}
            <Button className="sm:col-span-2" type="submit" disabled={disabled || first === source}>{t('multiDay.preview')}</Button>
          </fieldset>
        </form>
      )}
      {busy && <p role="status">{t('multiDay.pending')}</p>}
      {dirty && <p role="alert">{t('multiDay.draft', { date: dirty })}</p>}
      {mutation.error && <p role="alert" className="text-danger">{mutation.error.message}</p>}
    </DialogContent>
  </Dialog>;
}
