import { applyDraftUpdate, collisions, isFixed } from './calendarDraft';
import { formatTime, parseTime } from '@/lib/utils';
import { readRange, suggestStart } from '@/lib/quick-block';
import { Button } from '@/components/ui/button';
import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useId, useMemo, useState } from 'react';
import type { ClientConfig, Block, BlockStatus, BlockType } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { statusOptions, typeOptions } from './shared';

export type BlockFormValues = {
  label: string;
  start: string;
  duration: string;
  type: BlockType;
  status: BlockStatus;
  fixed?: boolean;
  focusRating: string;
  nextAction: string;
  contentPath: string;
};

export type BlockFormInitialValues = Partial<Omit<BlockFormValues, 'duration' | 'focusRating'>> & {
  duration?: string | number;
  focusRating?: string | number;
};

function blockPayload(values: BlockFormValues) {
  return {
    ...(values.fixed === undefined ? {} : {fixed_time: values.fixed}),
    label: values.label,
    start: values.start,
    duration: Number(values.duration),
    type: values.type,
    status: values.status,
    focus_rating: values.focusRating ? Number(values.focusRating) : null,
    next_action: values.nextAction || null,
    content_path: values.contentPath || null,
  };
}

export function useBlockForm(block: Block | null, initialValues?: BlockFormInitialValues, typed?: Partial<BlockFormValues>) {
  const [initial] = useState<BlockFormValues>(() => ({
    label: initialValues?.label ?? block?.label ?? '',
    start: initialValues?.start ?? block?.start ?? '09:00',
    duration: String(initialValues?.duration ?? block?.duration ?? 60),
    type: initialValues?.type ?? block?.type ?? 'focus',
    fixed: typeof block?.metadata.fixed_time === 'boolean' ? block.metadata.fixed_time : undefined,
    status: initialValues?.status ?? block?.status ?? 'proposed',
    focusRating: String(initialValues?.focusRating ?? block?.focus_rating ?? ''),
    nextAction: initialValues?.nextAction ?? block?.next_action ?? '',
    contentPath: initialValues?.contentPath ?? block?.content_path ?? '',
  }));
  const [values, setValues] = useState<BlockFormValues>(() => ({ ...initial, ...typed }));
  const update = <K extends keyof BlockFormValues>(key: K, value: BlockFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };
  const touched = useMemo<Partial<BlockFormValues>>(() => Object.fromEntries(
    Object.entries(values).filter(([key, value]) => value !== initial[key as keyof BlockFormValues])), [values, initial]);
  const opened: Record<string, unknown> = blockPayload(initial);
  const payload = blockPayload(values);
  // The block can change elsewhere while its editor is open. Leave out what
  // this form did not touch, so applying it cannot put old values back.
  const changes: Partial<typeof payload> = Object.fromEntries(
    Object.entries(payload).filter(([key, value]) => value !== opened[key]));
  return { block, values, touched, update, payload, changes };
}

export function SelectField({ value, onChange, options, label, labels }: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  label: string;
  labels?: Record<string, string>;
}) {
  return <label className="grid min-w-0 gap-2 text-sm text-muted">
    <span>{label}</span>
    <Select value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option} value={option} className="bg-canvas">{labels?.[option] ?? displayValue(option)}</option>)}
    </Select>
  </label>;
}

export function BlockFields({ blocks = [], config, form: { block, values, update, payload }, compact = false }: {
  form: ReturnType<typeof useBlockForm>;
  blocks?: Block[];
  config?: ClientConfig;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const range = readRange(values.label, config);
  const step = Math.max(5,config?.rounding_interval ?? 15);
  const start = parseTime(values.start);
  const fixed = values.fixed ?? values.status === 'confirmed';
  // The checkbox keeps its value for a cancelled block, but no longer holds its time.
  const locked = fixed && values.status !== 'cancelled';
  const timingChanged = block?.start !== values.start || block.duration !== payload.duration;
  const conflicts = timingChanged && values.status !== 'cancelled'
    ? collisions(blocks, parseTime(values.start),payload.duration,block?.id) : [];
  const alternative = conflicts.length && payload.duration > 0
    ? suggestStart(blocks.filter(item=>item.id!==block?.id),payload.duration,parseTime(values.start),config) : '';
  let blocked: string | undefined;
  if (block && timingChanged && values.start && payload.duration > 0) {
    try { applyDraftUpdate(blocks,block.id,payload); }
    catch (error) { if (error instanceof Error) blocked = error.message; }
  }
  const columns = compact ? 'block-fields__row grid min-w-0 gap-3' : 'block-fields__row grid min-w-0 gap-4';
  const status = <SelectField value={values.status} onChange={(value) => update('status', value as BlockStatus)} options={statusOptions} label={t('planner.status')} />;
  const details = <>
    {status}
    <div className={columns}>
      <label className="grid min-w-0 gap-2 text-sm text-muted">
        <span>{t('planner.focusRating')}</span>
        {!compact && <small id={`${id}-focus`}>{t('planner.optional1LowTo5High')}</small>}
        <Input type="number" aria-label={t('planner.focusRating')} min={1} max={5} aria-describedby={compact ? undefined : `${id}-focus`} value={values.focusRating} onChange={(event) => update('focusRating', event.target.value)} />
      </label>
      <label className="grid min-w-0 gap-2 text-sm text-muted">
        <span>{t('planner.artifactPath')}</span>
        {!compact && <small>{t('planner.optional')}</small>}
        <Input aria-label={t('planner.artifactPath')} value={values.contentPath} onChange={(event) => update('contentPath', event.target.value)} />
      </label>
    </div>
    <label className="grid min-w-0 gap-2 text-sm text-muted">
      <span>{t('planner.nextAction')}</span>
      {!compact && <small>{t('planner.optional')}</small>}
      <Textarea aria-label={t('planner.nextAction')} className={compact ? 'min-h-20' : undefined} value={values.nextAction} onChange={(event) => update('nextAction', event.target.value)} />
    </label>
  </>;
  return <>
    <label className="grid min-w-0 gap-2 text-sm text-muted">
      <span>{t('planner.label')}</span>
      <Input required placeholder={t('quick.example')} value={values.label} onChange={(event) => update('label', event.target.value)} />
    </label>
    {range && <Button variant="outline" type="button" className="whitespace-normal" onClick={()=>{
      update('label',range.label);
      update('start',range.start);
      update('duration',range.duration);
    }}>{t('quick.use',{start:range.start,duration:range.duration})}</Button>}
    <div className={columns}>
      <label className="grid min-w-0 gap-2 text-sm text-muted">
        <span>{t('planner.start')}</span>
        <Input required type="time" value={values.start} onChange={(event) => update('start', event.target.value)} />
      </label>
      <label className="grid min-w-0 gap-2 text-sm text-muted">
        <span>{t('planner.durationMinutes')}</span>
        {!compact && <small id={`${id}-duration`}>{t('planner.durationHint')}</small>}
        <Input required type="number" aria-label={t('planner.durationMinutes')} min={compact ? 5 : 15} max={480} aria-describedby={compact ? undefined : `${id}-duration`} value={values.duration} onChange={(event) => update('duration', event.target.value)} />
      </label>
    </div>
    <div className={columns}>
      <SelectField value={values.type} onChange={(value) => update('type', value as BlockType)} options={typeOptions} label={t('planner.type')} />
    </div>
    <details className="planner-adjust">
      <summary className="cursor-pointer text-sm text-muted">{t('adjust.title',{step})}</summary>
      <div className="mt-1 grid grid-cols-2 gap-2">
        {([-step, step] as const).map(delta=>
          <Button type="button" key={delta} variant="outline" size="sm"
            disabled={locked || !Number.isFinite(start) || start+delta<0 || start+delta+payload.duration>1440}
            onClick={()=>update('start', formatTime(start+delta))}>
            {delta<0 ? t('adjust.earlier') : t('adjust.later')}
          </Button>)}
        {([-step,step] as const).map(delta=>
          <Button type="button" key={delta} variant="outline" size="sm"
            disabled={locked || !payload.duration || payload.duration+delta<Math.max(compact ? 5 : 15, config?.min_duration ?? 15) ||
              payload.duration+delta>Math.min(480,config?.max_duration ?? 480) || start+payload.duration+delta>1440}
            onClick={()=>update('duration', String(payload.duration+delta))}>
            {delta<0 ? t('adjust.shorter') : t('adjust.longer')}
          </Button>)}
      </div>
      <div aria-live="polite" aria-atomic="true" className="mt-1 text-center text-sm tabular-nums">
        {locked ? t('guard.fixed') : t('adjust.value',{start:values.start,duration:values.duration})}
      </div>
    </details>
    <label className="planner-fixed flex items-center gap-2 text-sm">
      <input type="checkbox" checked={fixed} onChange={event=>update('fixed',event.target.checked)} />
      {t('guard.fixed')}
    </label>
    {(blocked || conflicts.length > 0) && <div className="status-warning grid gap-2 rounded border p-2 text-sm" role="status">
      <span>{blocked || t(conflicts.some(isFixed) || fixed ? 'guard.collision' : 'guard.overlap',{names:conflicts.map(item=>item.label).join(', ')})}</span>
      {alternative && <Button variant="outline" type="button" size="sm" onClick={()=>update('start',alternative)}>
        {t('guard.alternate',{start:alternative})}
      </Button>}
    </div>}
    <details className="border-t border-line">
      <summary className="cursor-pointer py-2 text-sm text-muted">{t('planner.blockDetails')}</summary>
      <div className="grid gap-3 pt-1">{details}</div>
    </details>
  </>;
}
