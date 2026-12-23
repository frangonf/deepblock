import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { draftNamespace } from '@/lib/dataset';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { getPlan } from '@/lib/api';
import { formatMinutes, shiftDate } from '@/lib/utils';
import type { DraftBlockInput } from './calendarDraft';

type Template = { name: string; blocks: DraftBlockInput[] };
function readTemplates(key: string) {
  try {
    const raw = localStorage.getItem(key);
    const templates: Template[] = JSON.parse(raw ?? '[]');
    if (!Array.isArray(templates) || !templates.every(item => typeof item.name === 'string' &&
      Array.isArray(item.blocks) && item.blocks.every(block => typeof block.label === 'string' &&
        typeof block.start === 'string' && Number.isInteger(block.duration) && ['focus','shallow','urgent','break'].includes(block.type)))) return null;
    return { raw, templates };
  } catch { return null; }
}

export function DayTemplate({ date, onClose, onApply, allowApply }: {
  allowApply: boolean;
  date: string;
  onClose: () => void;
  onApply: (inputs: DraftBlockInput[]) => void;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState(() => shiftDate(date, -1));
  const [error, setError] = useState('');
  const key = 'deepblock.templates.v1:' + draftNamespace();
  const [stored, setStored] = useState(() => readTemplates(key));
  const [name, setName] = useState('');
  const [selected, setSelected] = useState('');
  const templates = stored?.templates ?? [];
  const saved = templates.find(item => item.name === selected);
  const valid = !!saved || (!!source && source !== date);
  const plan = useQuery({ queryKey: ['plan', source], queryFn: () => getPlan(source), enabled: !!source && !saved });
  const blocks = saved?.blocks ?? plan.data?.revisions.at(-1)?.blocks.filter(block => block.status !== 'cancelled') ?? [];
  const inputs = blocks.map(({ label, start, duration, type, next_action }) => ({ label, start, duration, type, next_action }));
  const ready = !!blocks.length && (!!saved || (!plan.isFetching && !plan.error));
  function store(next: Template[], selection: string) {
    try {
      if (!stored || localStorage.getItem(key) !== stored.raw) return setError(t('planner.templateError'));
      const raw = JSON.stringify(next);
      localStorage.setItem(key, raw);
      setStored({ raw, templates: next });
      setSelected(selection);
      setName('');
      setError('');
    } catch { setError(t('planner.templateError')); }
  }
  const apply = () => {
    try {
      onApply(inputs);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('planner.noSpace'));
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="grid gap-4">
        <DialogTitle>{t('planner.useTemplate')}</DialogTitle>
        <DialogDescription>{t('planner.templateHint')}</DialogDescription>
        <p className="text-sm text-muted">{t('planner.templateLocal')}</p>
        {!!templates.length && <Select aria-label={t('planner.savedTemplates')} value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">{t('planner.chooseSource')}</option>
          {templates.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
        </Select>}
        {!saved && <label className="grid gap-2 text-sm">
          {t('planner.sourceDay')}
          <Input type="date" value={source} onChange={event => {
            setSource(event.target.value);
            setError('');
          }} />
        </label>}
        {!saved && stored && <div className="flex flex-wrap gap-2">
          <Input value={name} maxLength={80} aria-label={t('planner.templateName')} placeholder={t('planner.templateName')} onChange={event => setName(event.target.value)} />
          <Button variant="outline" disabled={!ready || !name.trim() || templates.some(item => item.name === name.trim())}
            onClick={() => store([...templates, { name: name.trim(), blocks: inputs }], name.trim())}>{t('planner.saveTemplate')}</Button>
        </div>}
        {saved && <Button variant="outline" onClick={() => store(templates.filter(item => item !== saved), '')}>{t('planner.removeTemplate')}</Button>}
        {!stored && <p role="alert">{t('planner.templateError')}</p>}
        {!valid ? <p>{t('planner.otherDay')}</p>
          : !saved && plan.isLoading ? <p role="status">{t('planner.loadingPlanner')}</p>
          : !saved && plan.error ? <p role="alert">{t('compare.couldNotLoadThisDay')}</p>
          : !blocks.length ? <p>{t('planner.noBlocksPlanned')}</p>
          : <ul className="max-h-60 overflow-y-auto">{blocks.map((block, index) => (
            <li className="break-words py-1 text-sm" key={index}>
              {block.start} · {formatMinutes(block.duration)} · {block.label}
            </li>
          ))}</ul>}
        {error && <p role="alert">{error}</p>}
        <Button onClick={apply} disabled={!valid || !ready || !allowApply}>
          {t('planner.applyToDraft')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
