import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function PlannerDraftControls({ dirty, saving, conflict, error, changeCount, reason, onReasonChange, onSave, onDiscard, onRebase }: {
  dirty: boolean;
  saving: boolean;
  conflict: boolean;
  error?: string;
  changeCount: number;
  reason: string;
  onReasonChange: (reason: string) => void;
  onSave: () => Promise<void>;
  onDiscard: () => void;
  onRebase: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="planner-draft-controls grid gap-2" data-dirty={dirty}>
      <div className="planner-save-bar">
        <span role="status" className="text-sm text-muted">
          {saving ? t('planner.savingRevisedPlan') : dirty ? t('counts.unsaved_change', { count: changeCount }) : t('planner.allChangesSaved')}
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" data-testid="planner-discard-draft" onClick={onDiscard} disabled={!dirty || saving}>{t('planner.discardChanges')}</Button>
          <Button size="sm" data-testid="planner-commit-replan" onClick={() => { void onSave().catch(() => { /* Mutation errors are shown by the planner. */ }); }} disabled={!dirty || saving || conflict}>
            {saving ? t('planner.saving') : t('planner.saveRevisedPlan')}
          </Button>
        </div>
      </div>
      {dirty && <label className="grid gap-1 text-sm text-muted">
        <span>{t('planner.reasonOptional')}</span>
        <Input value={reason} onChange={(event) => onReasonChange(event.target.value)} disabled={saving} placeholder={t('planner.reasonPlaceholder')} />
      </label>}
      {error && dirty && !conflict && <p role="alert" className="status-danger rounded-[var(--db-radius)] border p-3 text-sm">{error} {t('planner.retrySave')}</p>}
      {conflict && (
        <div role="alert" data-testid="planner-draft-conflict" className="rounded-[var(--db-radius)] border status-warning p-3 text-sm">
          {t('planner.conflict')}
          <Button variant="outline" size="sm" className="ml-3" onClick={onRebase} disabled={saving}>{t('planner.applyEditsToLatestPlan')}</Button>
        </div>
      )}
    </div>
  );
}
