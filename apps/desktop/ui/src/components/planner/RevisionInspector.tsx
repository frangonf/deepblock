import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { revisionReason } from '@/i18n';
import type { Block, Revision } from '@/lib/api';
import { describeBlockChanges } from '@/lib/comparison';
import { formatMinutes, parseTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { blockTime } from './DayOverview';

function changes(before: Block[], after: Block[]) {
  const prior = new Map(before.map((b) => [b.id, b]));
  const next = new Map(after.map((b) => [b.id, b]));
  return [...new Set([...prior.keys(), ...next.keys()])]
    .flatMap((id) => {
      const from = prior.get(id);
      const to = next.get(id);
      const block = to ?? from;
      if (!block) return [];
      const fields = [
        'start',
        'duration',
        'label',
        'type',
        'status',
        'content_path',
        'next_action',
        'focus_rating',
        'actual_duration',
        'metadata',
        'artifacts',
        'reality',
      ] as const;
      const differences =
        from && to ? fields.filter((key) => JSON.stringify(from[key]) !== JSON.stringify(to[key])) : [];
      if (from && to && !differences.length) return [];
      const details =
        from && to
          ? Object.fromEntries(
              differences
                .filter((key) => key !== 'start' && key !== 'duration')
                .map((key) => [key, { before: from[key], after: to[key] }]),
            )
          : {};
      return [{ block, from, to, details: describeBlockChanges(details) }];
    })
    .sort((a, b) => a.block.start.localeCompare(b.block.start));
}

type Props = {
  revisions: Revision[];
  draft?: Block[];
  reason: string;
  timeFormat: '12h' | '24h';
  close: () => void;
};

export function RevisionInspector({ revisions, draft, reason, timeFormat, close }: Props) {
  const { t } = useTranslation();
  const snapshots = draft
    ? [...revisions, { id: 'draft', blocks: draft, reason, created_at: '' }]
    : revisions;
  const [picked, pick] = useState(snapshots.at(-1)?.id);
  const [base, setBase] = useState<string>();
  const index = snapshots.findIndex((item) => item.id === picked);
  const target = snapshots[index > 0 ? index : snapshots.length - 1];
  const earlier = snapshots.slice(0, snapshots.indexOf(target));
  const source = earlier.find((item) => item.id === base) ?? earlier.at(-1);
  if (!source || !target) return null;
  const rows = changes(source.blocks, target.blocks);
  const range = (b: Block) => {
    const start = parseTime(b.start);
    return blockTime(start, timeFormat) + ' – ' + blockTime(start + b.duration, timeFormat);
  };
  const summary = (from: Block, to: Block) => {
    const shift = parseTime(to.start) - parseTime(from.start);
    const length = to.duration - from.duration;
    return (
      [
        shift && t(shift > 0 ? 'inspect.later' : 'inspect.earlier', { time: formatMinutes(Math.abs(shift)) }),
        length &&
          t(length > 0 ? 'inspect.longer' : 'inspect.shorter', { time: formatMinutes(Math.abs(length)) }),
      ]
        .filter(Boolean)
        .join(' · ') || t('compare.modified')
    );
  };
  const title = (item: Revision) =>
    item.id === 'draft' ? t('inspect.draft') : t('planner.revision') + ' ' + item.id;
  const caption = (item: Revision) => revisionReason(item.reason, item.id) || t('planner.noReasonRecorded');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('inspect.title')}</DialogTitle>
          <DialogDescription>{t('inspect.hint')}</DialogDescription>
        </DialogHeader>
        <div
          className="flex gap-2 overflow-x-auto py-1"
          role="group"
          aria-label={t('compare.compareRevision')}
        >
          {snapshots.slice(1).map((item) => (
            <Button
              key={item.id}
              variant={target === item ? 'default' : 'outline'}
              size="sm"
              aria-pressed={target === item}
              title={caption(item)}
              onClick={() => {
                pick(item.id);
                setBase(undefined);
              }}
            >
              {title(item)}
            </Button>
          ))}
        </div>
        <label className="my-3 grid gap-1 text-sm text-muted">
          {t('compare.baseRevision')}
          <Select value={source.id} onChange={(event) => setBase(event.target.value)}>
            {earlier.map((item) => (
              <option key={item.id} value={item.id}>
                {title(item)} · {caption(item)}
              </option>
            ))}
          </Select>
        </label>
        <h3 className="break-words font-medium">
          {title(source)} → {title(target)}
        </h3>
        <p className="mb-4 break-words text-sm text-muted">{caption(target)}</p>
        {rows.length === 0 && <p>{t('compare.noChanges')}</p>}
        <ol className="grid grid-cols-1 gap-2">
          {rows.map(({ block, from, to, details }) => (
            <li key={block.id} className="min-w-0 break-words rounded border border-line p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-1">
                <strong className="min-w-0 break-words">{block.label}</strong>
                <span className={!from ? 'text-success' : !to ? 'text-danger' : 'text-warning'}>
                  {!from ? t('compare.added') : !to ? t('compare.removed') : summary(from, to)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 tabular-nums">
                {from && <span className="text-muted">{range(from)}</span>}
                {from && to && (from.start !== to.start || from.duration !== to.duration) && (
                  <span>→ {range(to)}</span>
                )}
                {!from && to && <span>{range(to)}</span>}
              </div>
              {details.map((line, i) => (
                <p key={i} className="text-muted">
                  {line}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
