import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { revisionReason } from '@/i18n';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { restoreRevision, type Block, type Revision, type RestoreRequest } from '@/lib/api';
import { describeBlockChanges } from '@/lib/comparison';
import { formatMinutes, parseTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { RevisionFlow } from './RevisionFlow';
import { DayOverview, blockTime } from './DayOverview';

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
  date: string;
  editable: boolean;
  onRestored: () => Promise<void>;
  revisions: Revision[];
  draft?: Block[];
  reason: string;
  timeFormat: '12h' | '24h';
  close: () => void;
};

export function RevisionInspector({
  date,
  editable,
  onRestored,
  revisions,
  draft,
  reason,
  timeFormat,
  close,
}: Props) {
  const { t, i18n } = useTranslation();
  const snapshots = draft
    ? [...revisions, { id: 'draft', blocks: draft, reason, created_at: '' }]
    : revisions;
  const [picked, pick] = useState(snapshots.at(-1)?.id);
  const [base, setBase] = useState<string>();
  const [focus, setFocus] = useState<string>();
  const [full, setFull] = useState(false);
  const [preview, setPreview] = useState<{ request: RestoreRequest; result: Revision }>();
  const restore = useMutation({
    mutationFn: (request: RestoreRequest) => restoreRevision(request, date),
    onSuccess: async (result, request) => {
      if (request.mode === 'preview') {
        setFull(false);
        setFocus(undefined);
        setPreview({ request, result });
      } else {
        await onRestored();
        toast.success(t('planner.revisionCreated'));
        close();
      }
    },
  });
  const active = revisions.at(-1);
  const stale = preview && JSON.stringify(preview.request.base_revision) !== JSON.stringify(active);
  const target = preview?.result ?? snapshots.find((item) => item.id === picked) ?? snapshots.at(-1);
  if (!target) return null;
  const index = snapshots.indexOf(target);
  const earlier = snapshots.slice(0, index);
  const source = preview?.request.base_revision ?? earlier.find((item) => item.id === base) ?? earlier.at(-1);
  const rows = source ? changes(source.blocks, target.blocks) : [];
  function select(id: string) {
    restore.reset();
    pick(id);
    setFocus(undefined);
  }
  const created = new Date(target.created_at);
  const stamp = Number.isFinite(created.getTime())
    ? created.toLocaleString(i18n.language, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
      })
    : '';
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
        if (!open && !restore.isPending) close();
      }}
    >
      <DialogContent className="h-[min(44rem,calc(100dvh-32px))]">
        <DialogHeader>
          <DialogTitle>{t('inspect.title')}</DialogTitle>
          <DialogDescription>{preview ? t('restore.hint') : t('inspect.hint')}</DialogDescription>
        </DialogHeader>
        {!preview && snapshots.length > 1 && (
          <>
            <input
              type="range"
              disabled={restore.isPending}
              min={0}
              max={snapshots.length - 1}
              step={1}
              value={index}
              className="block h-8 w-full cursor-pointer accent-[var(--db-accent)]"
              aria-label={t('inspect.timeline')}
              aria-valuetext={title(target)}
              onChange={(event) => select(snapshots[event.target.valueAsNumber].id)}
            />
            <div className="mb-3 grid grid-cols-2 gap-3 text-sm text-muted">
              <label className="min-w-0">
                {t('compare.baseRevision')}
                <Select
                  className="mt-1"
                  disabled={!source || restore.isPending}
                  value={earlier.some((item) => item.id === base) ? base : ''}
                  onChange={(event) => {
                    setBase(event.target.value);
                    setFocus(undefined);
                  }}
                >
                  <option value="">{t('inspect.previous')}</option>
                  {earlier.map((item) => (
                    <option key={item.id} value={item.id}>
                      {title(item)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="min-w-0">
                {t('compare.compareRevision')}
                <Select
                  className="mt-1"
                  disabled={restore.isPending}
                  value={target.id}
                  onChange={(event) => select(event.target.value)}
                >
                  {snapshots.map((item) => (
                    <option key={item.id} value={item.id}>
                      {title(item)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          </>
        )}
        <div aria-live="polite" aria-atomic="true">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <h3 className="break-words font-medium">
              {source && !full ? title(source) + ' → ' : ''}
              {title(target)}
            </h3>
            {!preview && stamp && (
              <time dateTime={target.created_at} className="text-xs text-muted">
                {stamp}
              </time>
            )}
          </div>
          <p className="mb-2 break-words text-sm text-muted">{caption(target)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {source && (
            <Button variant="outline" size="sm" onClick={() => setFull(!full)}>
              {full ? t('inspect.changes') : t('inspect.schedule')}
            </Button>
          )}
          {preview ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={restore.isPending}
                onClick={() => {
                  setPreview(undefined);
                  setFocus(undefined);
                  setFull(false);
                  restore.reset();
                }}
              >
                {t('restore.back')}
              </Button>
              <Button
                size="sm"
                className="whitespace-normal"
                disabled={restore.isPending || !editable || !!draft || stale}
                onClick={() => restore.mutate({ ...preview.request, mode: 'commit' })}
              >
                {t('restore.save')}
              </Button>
            </>
          ) : (
            editable &&
            active &&
            index < revisions.length - 1 &&
            (draft ? (
              <p className="text-sm text-muted">{t('restore.dirty')}</p>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={restore.isPending}
                onClick={() =>
                  restore.mutate({ base_revision: active, source_revision: target, mode: 'preview' })
                }
              >
                {t('restore.preview')}
              </Button>
            ))
          )}
        </div>
        {!restore.isPending && (stale || restore.error) && (
          <p className="mt-2 text-sm text-danger" role="alert">
            {stale ? t('restore.stale') : restore.error?.message}
          </p>
        )}
        {!source || full ? (
          <div className="mt-3">
            <DayOverview blocks={target.blocks} timeFormat={timeFormat} />
          </div>
        ) : (
          <>
            {rows.length === 0 ? (
              <p className="mt-3">{t('compare.noChanges')}</p>
            ) : (
              <>
                <RevisionFlow
                  before={source.blocks}
                  after={target.blocks}
                  timeFormat={timeFormat}
                  focus={focus}
                />
                <p className="mb-2 text-xs text-muted">{t('inspect.flow')}</p>
              </>
            )}
            <ol className="grid grid-cols-1 gap-2">
              {rows.map(({ block, from, to, details }) => (
                <li key={block.id} className="min-w-0 break-words rounded border border-line p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-1">
                    <button
                      type="button"
                      className="min-w-0 break-words text-left font-semibold underline decoration-dotted underline-offset-4 aria-pressed:text-accent"
                      aria-pressed={focus === block.id}
                      onClick={() => setFocus(focus === block.id ? undefined : block.id)}
                    >
                      {block.label}
                    </button>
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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
