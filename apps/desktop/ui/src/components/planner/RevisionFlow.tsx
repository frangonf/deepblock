import type { Block } from '@/lib/api';
import { parseTime } from '@/lib/utils';
import { blockTime } from './DayOverview';

type Span = { id: string; start: number; end: number };

function spans(blocks: Block[]) {
  return blocks
    .filter((block) => block.status !== 'cancelled')
    .map(({ id, start, duration }) => {
      const minute = parseTime(start);
      return { id, start: minute, end: minute + duration };
    });
}

type Props = {
  before: Block[];
  after: Block[];
  focus?: string;
  timeFormat: '12h' | '24h';
};

// Time runs left to right on both tracks. A ribbon joins the same block across revisions.
// Exact times and changes are always present in the text list.
export function RevisionFlow({ before, after, focus, timeFormat }: Props) {
  const prior = spans(before);
  const next = spans(after);
  if (!prior.length && !next.length) return null;
  const byId = (rows: Span[]) => new Map(rows.map((row) => [row.id, row]));
  const from = byId(prior);
  const to = byId(next);
  const all = [...prior, ...next];
  const start = Math.floor(Math.min(...all.map((row) => row.start)) / 60) * 60;
  const end = Math.ceil(Math.max(...all.map((row) => row.end)) / 60) * 60;
  const width = end - start || 60;
  const bar = (row: Span, y: number, other: Span | undefined) => {
    const changed = !other || row.start !== other.start || row.end !== other.end;
    const color = !other
      ? y
        ? 'var(--db-success)'
        : 'var(--db-danger)'
      : changed || focus === row.id
        ? 'var(--db-accent)'
        : 'var(--db-muted)';
    return (
      <rect
        key={row.id}
        x={row.start}
        y={y}
        width={row.end - row.start}
        height="10"
        fill={color}
        opacity={focus && focus !== row.id ? 0.25 : 1}
        stroke="var(--db-surface)"
        vectorEffect="non-scaling-stroke"
      />
    );
  };
  return (
    <div aria-hidden="true" className="my-3 rounded bg-raised px-3 py-2">
      <svg viewBox={[start, 0, width, 62].join(' ')} preserveAspectRatio="none" className="block h-16 w-full">
        {[0, 52].map((y) => (
          <rect key={y} x={start} y={y} width={width} height="10" fill="var(--db-line)" />
        ))}
        {prior.map((a) => {
          const b = to.get(a.id);
          if (!b || (focus && focus !== a.id)) return null;
          const moved = a.start !== b.start || a.end !== b.end;
          return (
            <path
              key={a.id}
              d={[
                'M',
                a.start,
                10,
                'C',
                a.start,
                31,
                b.start,
                31,
                b.start,
                52,
                'H',
                b.end,
                'C',
                b.end,
                31,
                a.end,
                31,
                a.end,
                10,
                'Z',
              ].join(' ')}
              fill={moved || focus ? 'var(--db-accent)' : 'var(--db-muted)'}
              opacity={focus ? 0.65 : moved ? 0.4 : 0.12}
            />
          );
        })}
        {prior.map((row) => bar(row, 0, to.get(row.id)))}
        {next.map((row) => bar(row, 52, from.get(row.id)))}
      </svg>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted">
        {[start, start + width / 2, end].map((minute) => (
          <span key={minute}>{blockTime(minute, timeFormat)}</span>
        ))}
      </div>
    </div>
  );
}
