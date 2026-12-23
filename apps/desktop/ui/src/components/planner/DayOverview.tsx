import { useTranslation } from 'react-i18next';
import { displayValue } from '@/i18n';
import type { Block } from '@/lib/api';
import { formatClock, formatMinutes, formatTime, parseTime } from '@/lib/utils';
import { isFixed, normalizeDraftBlocks } from './calendarDraft';

export function blockTime(minutes: number, format: '12h' | '24h') {
  return format === '24h'
    ? minutes === 1440
      ? '24:00'
      : formatTime(minutes)
    : formatClock(new Date(2000, 0, 1, 0, minutes), format);
}

type Props = {
  blocks: Block[];
  timeFormat: '12h' | '24h';
  onEdit?: (block: Block) => void;
};

export function DayOverview({ blocks, timeFormat, onEdit }: Props) {
  const { t } = useTranslation();
  const live = normalizeDraftBlocks(blocks.filter((block) => block.status !== 'cancelled'));
  if (!live.length) return <p className="text-sm text-muted">{t('planner.noBlocksPlanned')}</p>;

  const first = parseTime(live[0].start);
  let end = first;
  const rows = [];
  for (const block of live) {
    const start = parseTime(block.start);
    const stop = start + block.duration;
    rows.push({ block, start, stop, gap: start - end });
    end = Math.max(end, stop);
  }
  return (
    <ol className="grid gap-1" aria-label={t('canvas.fit')}>
      {rows.map(({ block, start, stop, gap }) => {
        const contents = (
          <>
            <span className="tabular-nums text-muted">
              {blockTime(start, timeFormat)} – {blockTime(stop, timeFormat)}
            </span>
            <strong className="min-w-0 break-words font-medium">{block.label}</strong>
            <span className="text-xs text-muted">
              {displayValue(block.type)} · {isFixed(block) ? t('guard.fixed') : displayValue(block.status)}
            </span>
            <span aria-hidden="true" className="relative h-2 rounded-full bg-line">
              <span
                className="absolute h-full rounded-full"
                style={{
                  background: 'var(--db-' + block.type + '-block)',
                  left: ((start - first) * 100) / (end - first) + '%',
                  width: (block.duration * 100) / (end - first) + '%',
                }}
              />
            </span>
          </>
        );
        return (
          <li key={block.id}>
            {gap > 0 && (
              <p className="px-3 py-1 text-xs text-muted">{t('canvas.open', { time: formatMinutes(gap) })}</p>
            )}
            {gap < 0 && <p className="px-3 py-1 text-xs text-warning">{t('canvas.conflict')}</p>}
            {onEdit ? (
              <button className="day-overview-row hover:bg-raised" onClick={() => onEdit(block)}>
                {contents}
              </button>
            ) : (
              <div className="day-overview-row">{contents}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
