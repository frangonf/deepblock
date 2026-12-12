import { parseTime } from './utils';
import type { Occurrence } from './calendar';

type Slot = { start: number; duration: number };
export function availability(
  blocks: { start: string; duration: number }[],
  events: Occurrence[],
  from: number,
  until: number,
) {
  const busy = [
    ...blocks.map((b) => ({ start: parseTime(b.start), duration: b.duration })),
    ...events.map((e) =>
      e.start === null ? { start: 0, duration: 1440 } : { start: e.start, duration: e.duration },
    ),
  ].sort((a, b) => a.start - b.start);
  const gaps: Slot[] = [];
  let cursor = from;
  let end = 0;
  let conflict = false;
  for (const slot of busy) {
    if (slot.start < end) conflict = true;
    end = Math.max(end, slot.start + slot.duration);
    const stop = Math.min(slot.start, until);
    if (stop > cursor) gaps.push({ start: cursor, duration: stop - cursor });
    cursor = Math.max(cursor, end);
  }
  if (cursor < until) gaps.push({ start: cursor, duration: until - cursor });
  return { conflict, gaps, minutes: gaps.reduce((sum, g) => sum + g.duration, 0) };
}

type Limits = { min_duration: number; max_duration: number };
export function sessionDuration(estimate: number, config?: Limits) {
  const minimum = Math.max(15, config?.min_duration ?? 15);
  return Math.min(480, config?.max_duration ?? 480, Math.max(minimum, estimate));
}

// Suggest at most one session per day. All inputs are already free of commitments.
export function spreadEstimate(days: { date: string; gaps: Slot[] }[], remaining: number, config?: Limits) {
  const minimum = sessionDuration(1, config);
  const sessions: (Slot & { date: string })[] = [];
  for (const day of days) {
    if (remaining <= 0) break;
    const target = sessionDuration(remaining, config);
    const gap =
      day.gaps.find((slot) => slot.duration >= target) ??
      day.gaps.filter((slot) => slot.duration >= minimum).sort((a, b) => b.duration - a.duration)[0];
    if (!gap) continue;
    let duration = Math.min(gap.duration, target);
    // Avoid leaving a remainder shorter than the minimum when the split allows it.
    if (remaining > duration && remaining - duration < minimum && remaining >= 2 * minimum) {
      duration = remaining - minimum;
    }
    sessions.push({ date: day.date, start: gap.start, duration });
    remaining -= duration;
  }
  return { sessions, remaining: Math.max(0, remaining) };
}
