import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getContext, type Block } from '@/lib/api';
import { Select } from '@/components/ui/select';
import { useState } from 'react';
import { Link } from 'react-router-dom';

export function PlannerContext({ blocks, onUpdate, disabled }: { blocks: Block[]; onUpdate: (id: string, payload: Record<string, unknown>) => unknown; disabled: boolean }) {
  const { t } = useTranslation();
  const catalog = useQuery({ queryKey: ['context'], queryFn: getContext });
  const [selected, setSelected] = useState('');
  const [open, setOpen] = useState(false);
  const block = blocks.find((b) => b.id === selected) ?? blocks[0];
  return <details className="rounded-[var(--db-radius)] border border-line p-4" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{t('planner.associations')}</summary>
    <p className="my-3 text-sm text-muted">{t('planner.associationHint')} <Link to="/settings">{t('planner.manageProjectsAndGoals')}</Link>.</p>
    {catalog.isError && <p role="alert">{t('planner.contextError')}</p>}
    {open && (block ? <div className="grid min-w-0 gap-3 sm:grid-cols-3">
      <label className="grid min-w-0 gap-2">{t('planner.block')}<Select aria-label={t('planner.contextBlock')} value={block.id} onChange={(e) => setSelected(e.target.value)}>{blocks.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></label>
      <label className="grid min-w-0 gap-2">{t('planner.project')}<Select aria-label={t('planner.blockProject')} disabled={disabled || !catalog.data} value={typeof block.metadata.project_id === 'string' ? block.metadata.project_id : ''} onChange={(e) => onUpdate(block.id, { project_id: e.target.value || null })}><option value="">{t('planner.unassigned')}</option>{catalog.data?.projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {displayValue(p.ownership)}</option>)}</Select></label>
      <label className="grid min-w-0 gap-2">{t('planner.goal')}<Select aria-label={t('planner.blockGoal')} disabled={disabled || !catalog.data} value={typeof block.metadata.goal_id === 'string' ? block.metadata.goal_id : ''} onChange={(e) => onUpdate(block.id, { goal_id: e.target.value || null })}><option value="">{t('planner.unassigned')}</option>{catalog.data?.goals.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</Select></label>
    </div> : <p className="text-sm text-muted">{t('planner.addABlockToAssociateIt')}</p>)}
  </details>;
}
