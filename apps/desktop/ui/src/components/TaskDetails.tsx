import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { saveTaskDetails, type Project, type BacklogItem, type TaskDetails } from '@/lib/api';
import { shiftDate, todayString } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';

const defaults: TaskDetails = {
  project_id: null, priority: 0, estimate: null, waiting: false,
  deadline: null, after: null, repeat_days: null, steps: [],
};

export function TaskEditor({ item, tasks, projects, date }: {
  item: BacklogItem; tasks: BacklogItem[]; projects: Project[]; date: string;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [base, edit] = useState<BacklogItem>();
  const [draft, set] = useState(defaults);
  const [step, setStep] = useState('');
  const save = useMutation({
    mutationFn: (source: BacklogItem) => saveTaskDetails(source, draft),
    onSuccess: async () => {
      edit(undefined);
      await client.invalidateQueries({ queryKey: ['backlog'] });
    },
  });
  const d = item.details;
  const parent = tasks.find(other => other.id === d?.after);
  const next = d?.repeat_days && shiftDate(date, d.repeat_days);
  return <div className="grid gap-2 text-sm">
    <p className="text-muted break-words">{[
      projects.find(p => p.id === d?.project_id)?.name,
      d?.deadline, d?.estimate && t('board.minutes', { value: d.estimate }),
      d?.priority && t('board.rank', { value: d.priority }),
      d?.steps.length && t('board.progress', { done: d.steps.filter(s => s.done).length, total: d.steps.length }),
    ].filter(Boolean).join(' · ')}</p>
    {parent && parent.status !== 'done' && <Link className="underline" to={'/backlog?date=' + date + '&task=' + encodeURIComponent(parent.id)}>{t('board.depends', { label: parent.label })}</Link>}
    {next && next >= todayString() && item.status !== 'done' && <Link className="underline" to={'/planner?date=' + next + '&scheduleTask=' + encodeURIComponent(item.id)}>{t('board.next', { date: next })}</Link>}
    {!base ? <Button size="sm" variant="outline" onClick={() => { save.reset(); edit(item); set(d ?? defaults); setStep(''); }}>{t('board.details')}</Button> :
      <fieldset className="grid min-w-0 gap-2" disabled={save.isPending}>
        <label>{t('planner.project')}<Select value={draft.project_id ?? ''} onChange={e => set({...draft, project_id:e.target.value || null})}>
          <option value="">{t('planner.unassigned')}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select></label>
        <label>{t('board.after')}<Select value={draft.after ?? ''} onChange={e => set({...draft,after:e.target.value || null})}>
          <option value="">{t('planner.unassigned')}</option>
          {tasks.filter(task => task.id !== item.id).map(task => <option key={task.id} value={task.id}>{task.label}</option>)}
        </Select></label>
        <label>{t('board.deadline')}<Input type="date" value={draft.deadline ?? ''} onChange={e => set({...draft,deadline:e.target.value || null})}/></label>
        {(['priority','estimate','repeat_days'] as const).map(field => <label key={field}>{t(`board.${field}` as const)}
          <Input type="number" min={field === 'priority' ? 0 : 1} max={{priority:3,estimate:1440,repeat_days:365}[field]} value={draft[field] ?? ''}
            onChange={e => set({...draft,[field]:e.target.value || field === 'priority' ? Number(e.target.value) : null})}/>
        </label>)}
        <label><input type="checkbox" checked={draft.waiting} onChange={e => set({...draft,waiting:e.target.checked})}/> {t('board.waiting')}</label>
        {draft.steps.map((entry,i) => <div key={i} className="flex items-center justify-between gap-2">
          <label className="break-all"><input type="checkbox" checked={entry.done} onChange={() => set({...draft,steps:draft.steps.map((v,j) => i===j ? {...v,done:!v.done}:v)})}/> {entry.label}</label>
          <Button size="sm" variant="ghost" onClick={() => set({...draft,steps:draft.steps.filter((_,j)=>j!==i)})}>{t('planner.delete')}</Button>
        </div>)}
        <Input aria-label={t('board.step')} value={step} onChange={e => setStep(e.target.value)}/>
        <Button size="sm" variant="outline" disabled={!step.trim()} onClick={() => {set({...draft,steps:[...draft.steps,{label:step.trim(),done:false}]}); setStep('');}}>{t('board.step')}</Button>
        {save.error && <p role="alert">{save.error.message}</p>}
        <Button size="sm" disabled={!!step.trim()} onClick={() => save.mutate(base)}>{t('board.save')}</Button>
        <Button size="sm" variant="ghost" onClick={() => edit(undefined)}>{t('board.cancel')}</Button>
      </fieldset>}
  </div>;
}
