import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Ellipsis, Redo2, Undo2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { RebasePreview } from '@/hooks/use-planner-draft';
import { Button } from '@/components/ui/button';

export function PlannerDraftControls({ onInspect, dirty, saving, conflict, rebasePreview, error, changeCount, reason, onReasonChange, onSave, onDiscard, onRebase, onUndo, onRedo }: {
  onInspect: () => void;
  dirty: boolean;
  saving: boolean;
  conflict: boolean;
  rebasePreview?: RebasePreview | null;
  error?: string;
  changeCount: number;
  reason: string;
  onReasonChange: (reason: string) => void;
  onSave: () => Promise<void>;
  onDiscard: () => void;
  onRebase: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}) {
  const { t } = useTranslation();
  const matching = rebasePreview?.kind === 'matching';
  const bar = useRef<HTMLDivElement>(null);
  // Tell notifications how much of the window's lower edge is taken.
  useEffect(() => {
    if (!bar.current || typeof ResizeObserver === 'undefined') return;
    const page = document.documentElement.style;
    const observer = new ResizeObserver(([entry]) =>
      page.setProperty('--db-save-bar', `${Math.max(0, window.innerHeight - entry.target.getBoundingClientRect().top)}px`));
    observer.observe(bar.current);
    return () => { observer.disconnect(); page.removeProperty('--db-save-bar'); };
  }, []);
  return (
    <div ref={bar} className="planner-draft-controls" data-dirty={dirty}>
      {error && dirty && !conflict && <p role="alert" className="status-danger rounded-[var(--db-radius)] border p-2 text-sm">{error} {t('planner.retrySave')}</p>}
      {conflict && (
        <div role="alert" data-testid="planner-draft-conflict" className="status-warning rounded-[var(--db-radius)] border p-2 text-sm">
          {matching ? (
            <>
              {t('planner.matchingDraft')}{reason.trim() && ' ' + t('planner.keepReason')}
            </>
          ) : rebasePreview?.kind === 'blocked' ? rebasePreview.message : (
            <>
              {t('planner.conflict')}
              <Button variant="outline" size="sm" className="ml-2" onClick={onRebase} disabled={saving}>{t('planner.applyEditsToLatestPlan')}</Button>
            </>
          )}
        </div>
      )}
      <div className="planner-save-bar">
        <span role="status" className="planner-save-bar__status text-sm text-muted">
          {saving ? t('planner.savingRevisedPlan') : dirty ?
            <button type="button" className="text-left underline underline-offset-4" onClick={onInspect} title={t('inspect.title')}
              aria-haspopup="dialog">{matching ? t('planner.reviewDraft') : t('counts.unsaved_change', { count: changeCount })}</button> : t('planner.allChangesSaved')}
        </span>
        {dirty && onUndo && (
          <Button variant="ghost" size="sm" onClick={onUndo} disabled={saving} aria-label={t('planner.undoEdit')} title={t('planner.undoEdit')} aria-keyshortcuts="Control+Z Meta+Z">
            <Undo2 aria-hidden="true" className="size-4" />
            <span className="planner-save-bar__wide-label">{t('planner.undoEdit')}</span>
          </Button>
        )}
        {onRedo && (
          <Button variant="ghost" size="sm" onClick={onRedo} disabled={saving} aria-label={t('planner.redoEdit')} title={t('planner.redoEdit')} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">
            <Redo2 aria-hidden="true" className="size-4" />
            <span className="planner-save-bar__wide-label">{t('planner.redoEdit')}</span>
          </Button>
        )}
        <Button size="sm" aria-label={saving ? t('planner.saving') : t('planner.saveRevisedPlan')} aria-keyshortcuts="Control+S Meta+S" data-testid="planner-commit-replan" onClick={() => { void onSave().catch(() => { /* Mutation errors are shown by the planner. */ }); }} disabled={!dirty || saving || conflict}>
          <span className="planner-save-bar__wide-label">{saving ? t('planner.saving') : t('planner.saveRevisedPlan')}</span>
          <span className="planner-save-bar__short-label">{saving ? t('planner.saving') : t('planner.shortSave')}</span>
        </Button>
        {dirty && (
          <details className="relative">
            <summary aria-label={t('planner.draftActions')} title={t('planner.draftActions')} className="db-button inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--db-radius)] border border-line px-3 text-sm text-muted">
              <Ellipsis aria-hidden="true" className="size-4" />
              <span className="planner-save-bar__wide-label">{t('planner.draftActions')}</span>
            </summary>
            <div className="planner-save-bar__details absolute right-0 bottom-full z-20 mb-2 grid gap-2 rounded-[var(--db-radius)] border border-line bg-surface p-3 shadow-[0_4px_16px_var(--db-shadow)]">
              <label className="grid gap-1 text-sm text-muted">
                <span>{t('planner.reasonOptional')}</span>
                <Input value={reason} onChange={(event) => onReasonChange(event.target.value)} disabled={saving} placeholder={t('planner.reasonPlaceholder')} />
              </label>
              <Button variant="ghost" size="sm" data-testid="planner-discard-draft" onClick={onDiscard} disabled={saving}>{t('planner.discardChanges')}</Button>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
