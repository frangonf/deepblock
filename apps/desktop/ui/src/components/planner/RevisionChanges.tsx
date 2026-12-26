import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Block } from '@/lib/api';
import { describeBlockChanges } from '@/lib/comparison';
import { formatMinutes, parseTime } from '@/lib/utils';
import { RevisionFlow } from './RevisionFlow';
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

function comparisonFields(b: Block) {
  const metadata = { ...b.metadata };
  delete metadata.outcome_completed;
  delete metadata.outcome_interruption_minutes;
  delete metadata.fixed_time;
  return [b.label, b.type, b.start, b.duration, b.next_action, b.content_path, metadata];
}

function restorable(from: Block | undefined, to: Block | undefined) {
  if (!from || !to) return true;
  return (from.status !== to.status && from.status !== 'done' && to.status !== 'done') ||
    JSON.stringify(comparisonFields(from)) !== JSON.stringify(comparisonFields(to));
}

function TimingDiff({ from, to }: { from?: Block; to?: Block }) {
  const { t } = useTranslation();
  return <div className="my-2 grid gap-1" aria-hidden="true">
    {[from, to].map((block, index) => (
      <div key={index} className="relative h-2 rounded bg-line">
        {block && <div className={index ? 'absolute h-2 rounded bg-accent' : 'absolute h-2 rounded bg-muted'}
          style={{ left: parseTime(block.start) / 14.4 + '%', width: block.duration / 14.4 + '%' }} />}
      </div>
    ))}
    <span className="text-xs text-muted">{t('selective.timing')}</span>
  </div>;
}

export function RevisionChanges({
  before,
  after,
  timeFormat,
  selection,
}: {
  selection?: { ids: string[]; toggle: (id: string) => void; disabled: boolean };
  before: Block[];
  after: Block[];
  timeFormat: '12h' | '24h';
}) {
  const { t } = useTranslation();
  const [focus, setFocus] = useState<string>();
  const rows = changes(before, after);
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
  return (
    <>
      {rows.length === 0 ? (
        <p className="mt-3">{t('compare.noChanges')}</p>
      ) : (
        <>
          <RevisionFlow before={before} after={after} timeFormat={timeFormat} focus={focus} />
          <p className="mb-2 text-xs text-muted">{selection ? t('selective.flow') : t('inspect.flow')}</p>
        </>
      )}
      <ol className="grid grid-cols-1 gap-2">
        {rows.map(({ block, from, to, details }) => (
          <li key={block.id} data-selected={selection?.ids.includes(block.id)}
            className="min-w-0 break-words rounded border border-line p-3 text-sm data-[selected=true]:border-accent data-[selected=true]:bg-raised">
            {selection && (restorable(from, to) ? (
              <label className="mb-2 flex min-h-9 cursor-pointer items-center gap-2 font-medium">
                <input className="scroll-mb-28" type="checkbox" checked={selection.ids.includes(block.id)} disabled={selection.disabled}
                  onChange={() => selection.toggle(block.id)} />
                {!to ? t('selective.remove', { label: block.label }) :
                  !from ? t('selective.add', { label: block.label }) : t('selective.restore', { label: block.label })}
              </label>
            ) : <p className="mb-2 text-muted">{t('selective.none')}</p>)}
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
            {focus === block.id && <TimingDiff from={from} to={to} />}
            {details.map((line, i) => (
              <p key={i} className="text-muted">
                {line}
              </p>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}
