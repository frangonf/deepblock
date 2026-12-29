import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMinutes } from '@/lib/utils';
import { revisionReason } from '@/i18n';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { restoreRevision, type Block, type Revision, type RestoreRequest } from '@/lib/api';
import type { RebasePreview } from '@/hooks/use-planner-draft';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { RevisionChanges } from './RevisionChanges';
import { DayOverview } from './DayOverview';

type Props = {
  date: string;
  editable: boolean;
  onRestored: () => Promise<void>;
  revisions: Revision[];
  draft?: Block[];
  rebasePreview?: RebasePreview | null;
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
  rebasePreview,
  reason,
  timeFormat,
  close,
}: Props) {
  const { t, i18n } = useTranslation();
  const opener = useRef<HTMLElement | null>(null);
  const projected = rebasePreview && rebasePreview.kind !== 'blocked' ? rebasePreview.blocks : undefined;
  const snapshots = draft
    ? [...revisions, { id: 'draft', blocks: projected ?? draft, reason, created_at: '' }]
    : revisions;
  const [picked, pick] = useState(snapshots.at(-1)?.id);
  const [base, setBase] = useState<string>();
  const [full, setFull] = useState(false);
  const [selection, setSelection] = useState<{ active: Revision; source: Revision; ids: string[] }>();
  const [preview, setPreview] = useState<{ request: RestoreRequest; result: Revision }>();
  const restore = useMutation({
    mutationFn: (request: RestoreRequest) => restoreRevision(request, date),
    onSuccess: async (result, request) => {
      if (request.mode === 'preview') {
        setFull(false);

        setPreview({ request, result });
      } else {
        await onRestored();
        toast.success(t('planner.revisionCreated'));
        close();
      }
    },
  });
  const active = revisions.at(-1);
  const expected = preview?.request.base_revision ?? selection?.active;
  const expectedSource = preview?.request.source_revision ?? selection?.source;
  const stale = !!expected && (JSON.stringify(expected) !== JSON.stringify(active) ||
    !revisions.some(item => item.id === expectedSource?.id && JSON.stringify(item) === JSON.stringify(expectedSource)));
  const choosing = !preview && selection;
  const stage = choosing ? 'choose' : preview ? 'preview' : 'history';
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  useLayoutEffect(() => {
    // When the activating button is replaced, keep keyboard focus inside
    // the dialog and show the start of the new comparison even on a phone.
    if (previousStage.current !== stage) {
      previousStage.current = stage;
      const dialog = heading.current?.closest('[role="dialog"]');
      if (dialog) dialog.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    }
  }, [stage]);
  const target = preview?.result ?? snapshots.find((item) => item.id === picked) ?? snapshots.at(-1);
  if (!target) return null;
  const index = snapshots.indexOf(target);
  const earlier = snapshots.slice(0, index);
  // If replay fails, show the original draft without implying a comparison is safe.
  const blocked = target.id === 'draft' && rebasePreview?.kind === 'blocked' ? rebasePreview.message : null;
  const source = blocked ? undefined : preview?.request.base_revision ?? earlier.find((item) => item.id === base) ?? earlier.at(-1);
  function select(id: string) {
    restore.reset();
    pick(id);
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
  const title = (item: Revision) =>
    item.id === 'draft' ? t(projected ? 'inspect.projected' : 'inspect.draft') : t('planner.revision') + ' ' + item.id;
  const totals = (item: Revision) => {
    const live = item.blocks.filter(block => block.status !== 'cancelled');
    return t('selective.planned', { count: live.length, minutes: formatMinutes(live.reduce((sum, b) => sum + b.duration, 0)) });
  };
  const caption = (item: Revision) => revisionReason(item.reason, item.id) || t('planner.noReasonRecorded');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !restore.isPending) close();
      }}
    >
      <DialogContent
        className="h-[min(44rem,calc(100dvh-32px))]"
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle ref={heading} tabIndex={-1} className="focus:outline-none">{t('inspect.title')}</DialogTitle>
          <DialogDescription>{choosing ? t('selective.hint') : preview ? t('restore.hint') : t('inspect.hint')}</DialogDescription>
        </DialogHeader>
        {choosing ? (
          <>
            <section aria-label={t('selective.compare')} className="grid gap-2 text-sm sm:grid-cols-2">
              {[choosing.active, choosing.source].map((item, index) => (
                <div key={item.id} className="min-w-0 rounded border border-line bg-raised p-3">
                  <h3 className="font-medium">{index ? t('selective.after') : t('selective.before')} · {title(item)}</h3>
                  <p className="tabular-nums">{totals(item)}</p>
                  <p className="break-words text-muted">{caption(item)}</p>
                </div>
              ))}
            </section>
            <p className="mt-2 text-sm text-muted">{t('selective.description')}</p>
            <RevisionChanges before={choosing.active.blocks} after={choosing.source.blocks} timeFormat={timeFormat}
              selection={{
                ids: choosing.ids, disabled: restore.isPending || stale,
                toggle: id => {
                  restore.reset();
                  setSelection({ ...choosing, ids: choosing.ids.includes(id)
                    ? choosing.ids.filter(value => value !== id) : [...choosing.ids, id] });
                },
              }} />
            <div className="sticky -bottom-6 mt-3 bg-surface py-3">
              {(stale || restore.error) && <p role="alert" className="mb-2 text-sm text-danger">
                {stale ? t('restore.stale') : restore.error?.message}
              </p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="outline" disabled={restore.isPending}
                  onClick={() => { setSelection(undefined); restore.reset(); }}>{t('restore.back')}</Button>
                <Button size="sm" disabled={restore.isPending || stale || !editable || !!draft || !choosing.ids.length}
                  onClick={() => restore.mutate({ base_revision: choosing.active, source_revision: choosing.source,
                    block_ids: choosing.ids, mode: 'preview' })}>
                  {t('selective.preview', { total: choosing.ids.length })}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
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
              <p className="mb-2 break-words text-sm text-muted">
                {target.id === 'draft' && projected && reason.trim() && <span className="font-medium">{t('inspect.draftReason')} · </span>}
                {caption(target)}
              </p>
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

                      setFull(false);
                      restore.reset();
                    }}
                  >
                    {selection ? t('selective.edit') : t('restore.back')}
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
                  <>
                    <Button variant="outline" size="sm" disabled={restore.isPending}
                      onClick={() => restore.mutate({ base_revision: active, source_revision: target, mode: 'preview' })}>
                      {t('restore.preview')}
                    </Button>
                    <Button variant="outline" size="sm" disabled={restore.isPending}
                      onClick={() => {
                        restore.reset();
                        setSelection({ active, source: target, ids: [] });
                      }}>{t('selective.choose')}</Button>
                  </>
                ))
              )}
            </div>
            {!restore.isPending && (stale || restore.error) && (
              <p className="mt-2 text-sm text-danger" role="alert">
                {stale ? t('restore.stale') : restore.error?.message}
              </p>
            )}
            {blocked && <p role="alert" className="mt-2 text-sm text-danger">{blocked}</p>}
            {!source || full ? (
              <div className="mt-3">
                <DayOverview blocks={target.blocks} timeFormat={timeFormat} />
              </div>
            ) : (
              <RevisionChanges
                key={JSON.stringify([source.id, target.id])}
                before={source.blocks}
                after={target.blocks}
                timeFormat={timeFormat}
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
