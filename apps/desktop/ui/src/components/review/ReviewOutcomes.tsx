import { useTranslation } from 'react-i18next';
import { translate } from '@/i18n';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { saveBlockOutcome, type Block, type BlockOutcome } from '@/lib/api';
import { useDayPlan } from '@/hooks/use-day-plan';
import { formatMinutes, todayString } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

function completion(block: Block): boolean | null {
  return typeof block.metadata.outcome_completed === 'boolean' ? block.metadata.outcome_completed : block.status === 'done' ? true : null;
}

function interruptionMinutes(block: Block): number | null {
  const value = block.metadata.outcome_interruption_minutes;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1440 ? value : null;
}

function outcomeFacts(block: Block): string {
  const interruptions = interruptionMinutes(block);
  const facts = [
    block.actual_duration == null ? null : translate('review.actual', { duration: formatMinutes(block.actual_duration) }),
    interruptions === null ? null : translate('review.interruptionSummary', { time: formatMinutes(interruptions) }),
    block.focus_rating == null ? null : translate('review.focusRatingSummary', { rating: block.focus_rating }),
    completion(block) == null ? null : completion(block) ? translate('review.completedLabel') : translate('review.notCompleted'),
  ];
  return facts.filter(Boolean).join(' · ') || translate('review.noOutcomeRecorded');
}

function OutcomeForm({ block, date, onClose }: { block: Block; date: string; onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [minutes, setMinutes] = useState(String(block.actual_duration ?? ''));
  const [interruptions, setInterruptions] = useState(String(interruptionMinutes(block) ?? ''));
  const [rating, setRating] = useState(String(block.focus_rating ?? ''));
  const [completed, setCompleted] = useState(String(completion(block) ?? ''));
  const save = useMutation({
    mutationFn: (payload: BlockOutcome) => saveBlockOutcome(block.id, payload, date),
    onSuccess: async (plan) => {
      client.setQueryData(['plan', date], plan);
      onClose();
      await client.invalidateQueries({ queryKey: ['plan'] });
      await client.invalidateQueries({ queryKey: ['compare'] });
    },
  });
  return <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{t('review.outcomeFor')} {block.label}</DialogTitle>
        <DialogDescription>{t('review.clearFieldsHint')}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        const payload: BlockOutcome = {};
        const actual = minutes === '' ? null : Number(minutes);
        const extra = interruptions === '' ? null : Number(interruptions);
        const focus = rating === '' ? null : Number(rating);
        const done = completed === '' ? null : completed === 'true';
        // The form holds an opening snapshot. Omit unedited fields so a
        // concurrent client's feedback survives; explicit blanks still clear.
        if (actual !== (block.actual_duration ?? null)) payload.actual_duration = actual;
        if (extra !== interruptionMinutes(block)) payload.interruption_minutes = extra;
        if (focus !== (block.focus_rating ?? null)) payload.focus_rating = focus;
        if (done !== completion(block)) payload.completed = done;
        save.mutate(payload);
      }}>
        <label className="grid gap-1 text-sm text-muted"><span>{t('review.actualMinutes')}</span>
          <Input type="number" min={0} max={1440} step={1} value={minutes} disabled={save.isPending} onChange={(event) => setMinutes(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-muted"><span>{t('review.interruptionMinutes')}</span>
          <Input type="number" aria-label={t('review.interruptionMinutes')} aria-describedby="outcome-interruptions-help"
            min={0} max={1440} step={1} value={interruptions} disabled={save.isPending}
            onChange={(event) => setInterruptions(event.target.value)} />
          <small id="outcome-interruptions-help">{t('review.interruptionHint')}</small>
        </label>
        <label className="grid gap-1 text-sm text-muted"><span>{t('planner.focusRating')}</span>
          <Input aria-label={t('planner.focusRating')} aria-describedby="outcome-focus-help" type="number" min={1} max={5} step={1} value={rating} disabled={save.isPending} onChange={(event) => setRating(event.target.value)} />
          <small id="outcome-focus-help">{t('review.ratingHint')}</small>
        </label>
        <label className="grid gap-1 text-sm text-muted"><span>{t('review.completion')}</span>
          <Select aria-label={t('review.completion')} value={completed} disabled={save.isPending} onChange={(event) => setCompleted(event.target.value)}>
            <option value="">{t('review.notRecorded')}</option><option value="true">{t('review.completedLabel')}</option><option value="false">{t('review.notCompleted')}</option>
          </Select>
        </label>
        {save.error && <p role="alert" className="text-sm text-danger">{save.error.message}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={save.isPending} onClick={onClose}>{t('dataSettings.cancel')}</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? t('planner.saving') : t('review.saveOutcome')}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ReviewOutcomes({ date }: { date: string }) {
  const { t } = useTranslation();
  const plan = useDayPlan(date);
  const [selected, setSelected] = useState<Block | null>(null);
  const blocks = plan.data?.revisions.at(-1)?.blocks.filter((block) => block.status !== 'cancelled') ?? [];
  return <Card>
    <CardHeader><CardTitle>{t('review.recordOutcomes')}</CardTitle>
      <CardDescription>{t('review.outcomeHint')}</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-3">
      {plan.isLoading ? <p className="text-sm text-muted">{t('review.loadingBlocks')}</p> : plan.error ? <p role="alert" className="text-sm text-danger">{t('review.couldNotLoadBlocks')} {plan.error.message}</p> : blocks.length === 0 ? <p className="text-sm text-muted">{t('review.emptyOutcomes')}</p> : blocks.map((block) => <div key={block.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--db-radius)] border border-line p-3">
        <div><p className="font-medium text-ink">{block.label}</p>
          <p className="text-sm text-muted">{t('review.plannedLabel')} {block.start} · {formatMinutes(block.duration)}</p>
          <p className="text-sm text-muted">{outcomeFacts(block)}</p>
        </div>
        <Button size="sm" variant="outline" aria-label={t('review.recordOutcomeFor', { label: block.label })} disabled={date > todayString()} onClick={() => setSelected(block)}>{t('review.recordOutcome')}</Button>
      </div>)}
      {date > todayString() && <p className="text-sm text-muted">{t('review.outcomeDates')}</p>}
      {selected && <OutcomeForm key={selected.id} date={date} block={selected} onClose={() => setSelected(null)} />}
    </CardContent>
  </Card>;
}
