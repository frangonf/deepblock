import type { WeekMove, WeekSlot } from './api';
import { availability } from './capacity';
import type { Occurrence } from './calendar';
import { parseTime } from './utils';

export type Variant = 'A' | 'B';
type Position = Pick<WeekSlot, 'date' | 'start'>;
type Row = { A?: Position; B?: Position; use?: Variant };
export type Alternatives = Record<string, Row>;
export type WeekWindow = {
  dates: string[]; events: Occurrence[]; from: number; until: number; today: string; minute: number;
};

export function readAlternatives(storageKey: string): Alternatives {
  try {
    const rows = JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') as Alternatives;
    return Object.fromEntries(Object.entries(rows).filter(([key, row]) =>
      /^[a-f0-9]{64}$/.test(key) && row && (!row.use || row.use === 'A' || row.use === 'B') &&
      [row.A, row.B].every(p => p === undefined ||
        (typeof p?.date === 'string' && typeof p?.start === 'string'))));
  } catch {
    return {};
  }
}

export function changePosition(rows: Alternatives, slot: WeekSlot, variant: Variant, patch: Partial<Position>) {
  const row = { ...rows[slot.key] };
  const { date, start } = { date: slot.date, start: slot.start, ...row[variant], ...patch };
  if (date === slot.date && start === slot.start) {
    delete row[variant];
    if (row.use === variant) delete row.use;
  } else {
    row[variant] = { date, start };
    row.use = variant;
  }
  const next = { ...rows, [slot.key]: row };
  if (!row.A && !row.B) delete next[slot.key];
  return next;
}

export function future(p: Position, window: WeekWindow) {
  return p.date > window.today || (p.date === window.today && parseTime(p.start) > window.minute);
}

function overlaps(start: number, duration: number, other: number, length: number) {
  return start < other + length && other < start + duration;
}

// Score only the resulting layout. A pre-existing overlap elsewhere is not
// a reason to block an independent move, and a swap vacates both sources.
export function layout(slots: WeekSlot[], rows: Alternatives, window: WeekWindow, variant?: Variant) {
  const moves: WeekMove[] = [];
  const blocks = slots.map(slot => {
    const row = rows[slot.key];
    const choice = variant ?? row?.use;
    const target = choice && row?.[choice];
    if (!target) return slot;
    moves.push({ key: slot.key, date: target.date, start: target.start });
    return { ...slot, date: target.date, start: target.start };
  });
  const conflicts = new Map<string, string>();
  let free = 0, longGaps = 0, outside = 0;
  for (const [index, block] of blocks.entries()) {
    const source = slots[index];
    const start = parseTime(block.start);
    if (block !== source) {
      if (!source.flexible || !future(source, window) || !future(block, window) ||
          !window.dates.includes(block.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(block.start) ||
          start + block.duration > 1440) {
        conflicts.set(block.key, '');
        continue;
      }
      const other = blocks.find(b => b !== block && b.date === block.date &&
        overlaps(start, block.duration, parseTime(b.start), b.duration));
      const event = window.events.find(e => e.date === block.date &&
        (e.start === null || overlaps(start, block.duration, e.start, e.duration)));
      if (other || event) conflicts.set(block.key, other?.label || event?.label || '');
    }
    if (future(block, window)) {
      outside += block.duration - Math.max(0, Math.min(start + block.duration, window.until) - Math.max(start, window.from));
    }
  }
  for (const date of window.dates) {
    if (date < window.today) continue;
    const open = availability(blocks.filter(b => b.date === date && b.start),
      window.events.filter(e => e.date === date),
      date === window.today ? Math.max(window.from, window.minute + 1) : window.from, window.until);
    free += open.minutes;
    longGaps += open.gaps.filter(gap => gap.duration >= 60).length;
  }
  return { moves, conflicts, free, longGaps, outside };
}
