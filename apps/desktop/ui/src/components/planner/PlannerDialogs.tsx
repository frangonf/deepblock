import { useTranslation } from 'react-i18next';
import { useState } from 'react';

import type { Block, ClientConfig, RevisionCopyMode } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { copyModeLabels, copyModeOptions } from '@/components/planner/shared';
import { BlockFields, SelectField, useBlockForm } from './BlockFields';
import { useKeepEdit, type DialogInitial, type OpenEdit } from './open-edit';

function BlockDialogForm({
  date,
  block,
  initialValues,
  typed,
  blocks,
  config,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  date: string;
  block: Block | null;
  initialValues?: DialogInitial;
  typed?: OpenEdit['values'];
  blocks?: Block[];
  config?: ClientConfig;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const form = useBlockForm(block, initialValues, typed);
  useKeepEdit(date, 'dialog', { ...(block ? { blockId: block.id } : { initial: initialValues ?? {} }), values: form.touched, form: form.values });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{block ? t('planner.editBlock') : t('planner.addBlock')}</DialogTitle>
        <DialogDescription>
          {t('planner.requiredFields')}
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setIsSubmitting(true);
          setSubmitError(null);
          try {
            await onSubmit(block ? form.changes : form.payload);
            onOpenChange(false);
          } catch (error) {
            setSubmitError(error instanceof Error ? error.message : t('planner.couldNotApplyThisBlock'));
          } finally {
            setIsSubmitting(false);
          }
        }}
      >
        {submitError && <p role="alert" className="text-sm text-danger">{submitError}</p>}
        <BlockFields blocks={blocks} config={config} form={form} />
        <div className="sticky bottom-0 flex flex-wrap justify-between gap-3 bg-surface py-1">
          <div>
            {block && onDelete ? (
              <Button
                variant="danger"
                type="button"
                disabled={isDeleting || isSubmitting}
                onClick={async () => {
                  setIsDeleting(true);
                  try {
                    await onDelete();
                    onOpenChange(false);
                  } finally {
                    setIsDeleting(false);
                  }
                }}
              >
                {isDeleting ? t('planner.deleting') : t('planner.deleteBlock')}
              </Button>
            ) : null}
          </div>
          <div className="flex gap-3">
            <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
              {t('dataSettings.cancel')}
            </Button>
            <Button type="submit" disabled={isSubmitting || isDeleting}>
              {isSubmitting ? t('planner.applying') : t('planner.applyToDraft')}
            </Button>
          </div>
        </div>
      </form>
    </DialogContent>
  );
}

export function BlockDialog({
  date,
  open,
  block,
  initialValues,
  typed,
  blocks,
  config,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  date: string;
  open: boolean;
  block: Block | null;
  initialValues?: DialogInitial;
  typed?: OpenEdit['values'];
  blocks?: Block[];
  config?: ClientConfig;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const dialogKey = `${date}:${block?.id ?? ''}:${initialValues?.start ?? '09:00'}:${initialValues?.duration ?? '60'}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <BlockDialogForm
          key={dialogKey}
          date={date}
          block={block}
          initialValues={initialValues}
          typed={typed}
          blocks={blocks}
          config={config}
          onOpenChange={onOpenChange}
          onSubmit={onSubmit}
          onDelete={onDelete}
        />
      ) : null}
    </Dialog>
  );
}

export function RevisionDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: { reason?: string; copy_mode?: RevisionCopyMode }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [copyMode, setCopyMode] = useState<RevisionCopyMode>('all');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('planner.reviseTheDay')}</DialogTitle>
          <DialogDescription>{t('planner.revisionHint')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            await onSubmit({ reason: reason || undefined, copy_mode: copyMode });
            setReason('');
            setCopyMode('all');
            onOpenChange(false);
          }}
        >
          <label className="grid gap-2 text-sm text-muted">
            <span>{t('planner.reason')}</span>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('planner.whyIsThePlanChanging')} />
          </label>
          <SelectField value={copyMode} onChange={(value) => setCopyMode(value as RevisionCopyMode)} options={copyModeOptions} labels={copyModeLabels()} label={t('planner.carryForward')} />
          <div className="flex justify-end gap-3">
            <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
              {t('dataSettings.cancel')}
            </Button>
            <Button type="submit">{t('planner.createRevision')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ArtifactDialog({
  block,
  open,
  onOpenChange,
  onAdd,
  onRemove,
}: {
  block: Block | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (value: string) => Promise<void>;
  onRemove: (value: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [artifact, setArtifact] = useState('');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('planner.artifacts')}</DialogTitle>
          <DialogDescription>{t('planner.artifactHint')} {block?.label ?? t('planner.thisBlock')}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-3">
            {(block?.artifacts ?? []).length === 0 ? (
              <div className="rounded-[var(--db-radius)] border border-dashed border-line p-4 text-sm text-muted">{t('planner.noArtifactsYet')}</div>
            ) : (
              block?.artifacts.map((item) => (
                <div key={item} className="flex items-center gap-3 rounded-[var(--db-radius)] border border-line bg-raised p-3 text-sm">
                  <span className="min-w-0 flex-1 truncate">{item}</span>
                  <Button variant="ghost" size="sm" onClick={() => void onRemove(item)}>
                    {t('planner.remove')}
                  </Button>
                </div>
              ))
            )}
          </div>
          <form
            className="grid gap-3"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!artifact.trim()) return;
              await onAdd(artifact.trim());
              setArtifact('');
            }}
          >
            <Input value={artifact} onChange={(event) => setArtifact(event.target.value)} placeholder={t('planner.artifactPlaceholder')} />
            <div className="flex justify-end gap-3">
              <Button variant="ghost" type="button" onClick={() => onOpenChange(false)}>
                {t('planner.done')}
              </Button>
              <Button type="submit">{t('planner.addArtifact')}</Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
