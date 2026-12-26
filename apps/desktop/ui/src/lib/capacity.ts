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

// Preserve every saved commitment. Use at most one gap per day, avoid rounding
// up a shortfall, and keep today's elapsed time out of the supplied windows.
export function recoverEffort(
  days: { date: string; gaps: Slot[] }[],
  remaining: number,
  strategy: 'soon' | 'spread',
  config?: Limits,
) {
  const minimum = sessionDuration(1, config);
  const maxDays = Math.floor(remaining / minimum);
  const candidates: { date: string; gaps: Slot[]; capacity: number }[] = [];
  if (maxDays > 0) {
    // At most 31 dates. Keep the highest capacities within the earliest
    // feasible prefix, with one minimum-sized session reserved per date.
    const preferred = Math.min(maxDays, strategy === 'spread' ? 3 : 1);
    for (const day of days) {
      const capacity = Math.min(sessionDuration(480, config), Math.max(0, ...day.gaps.map(gap => gap.duration)));
      if (capacity < minimum) continue;
      candidates.push({ ...day, capacity });
      candidates.sort((a, b) => b.capacity - a.capacity);
      if (candidates.length > maxDays) candidates.pop();
      if (candidates.length >= preferred && candidates.reduce((sum, item) => sum + item.capacity, 0) >= remaining) break;
    }
  }

  // Splitting evenly must leave enough work for each later session, and
  // enough capacity to fit the rest when later gaps are shorter.
  const sessions: (Slot & { date: string })[] = [];
  candidates.sort((a, b) => a.date.localeCompare(b.date));
  for (const [index, day] of candidates.entries()) {
    const after = candidates.slice(index + 1);
    const later = after.reduce((sum, item) => sum + item.capacity, 0);
    const target = strategy === 'soon' ? remaining : Math.max(remaining - later, Math.ceil(remaining / (1 + after.length)));
    const duration = Math.min(day.capacity, remaining - minimum * after.length, target);
    const gap = day.gaps.find(slot => slot.duration >= duration);
    if (gap) {
      sessions.push({ date: day.date, start: gap.start, duration });
      remaining -= duration;
    }
  }
  return sessions;
}
