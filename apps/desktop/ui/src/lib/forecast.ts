import type { BacklogItem, LinkedSession } from './api';
import { taskProgress } from './task-progress';

export type ForecastDay = { date: string; gaps: { duration: number }[]; conflict: boolean };
type Inputs = {
  tasks: BacklogItem[];
  sessions: Record<string, LinkedSession[]>;
  days: ForecastDay[];
  today: string;
  minute: number;
  minimum: number;
  reserve: number;
  weekdaysOnly: boolean;
  remaining: Record<string, string>;
};

export function dueTasks(tasks: BacklogItem[], through: string) {
  return tasks.filter(t => t.status !== 'done' && t.details?.deadline && t.details.deadline <= through);
}

function usable(day: ForecastDay, { minimum, reserve, today, weekdaysOnly }: Inputs) {
  if (day.date < today || (weekdaysOnly && [0, 6].includes(new Date(day.date + 'T12:00:00').getDay()))) return 0;
  const minutes = day.gaps.reduce((sum, gap) => sum + (gap.duration >= minimum ? gap.duration : 0), 0);
  const available = minutes - reserve;
  return available < minimum ? 0 : available;
}

// This is an upper bound on usable minutes, not a promise that every session
// fits. Count each gap once, and check every deadline before looking further.
export function forecast(input: Inputs) {
  const { tasks, days, today, minute, sessions, remaining } = input;
  const capacity = days.map(day => ({ date: day.date, minutes: usable(day, input) }));
  const through = days[days.length - 1].date;
  const done = new Set(tasks.filter(t => t.status === 'done').map(t => t.id));
  const rows = dueTasks(tasks, through).map(task => {
    const { estimate, deadline, waiting, after } = task.details!;
    const due = deadline!;
    const progress = taskProgress(sessions[task.id] ?? [], today, minute);
    const scheduled = progress.rows.reduce((sum, b) => sum + (b.future && b.date <= due ? b.duration : 0), 0);
    const late = progress.upcoming - scheduled;
    const fallback = estimate == null ? '' : String(Math.max(0, estimate - (progress.reported ?? 0)));
    const value = Object.hasOwn(remaining, task.id) ? remaining[task.id] : fallback;
    const minutes = Number(value);
    const valid = value.trim() !== '' && Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440;
    return {
      task, due, value, scheduled, late, reported: progress.reported,
      blocked: waiting || (!!after && !done.has(after)),
      review: progress.needsReview && !Object.hasOwn(remaining, task.id),
      need: valid ? Math.max(0, minutes - scheduled) : null,
    };
  }).sort((a, b) => a.due.localeCompare(b.due));

  let demand = 0;
  const checkpoints: { date: string; demand: number; capacity: number; shortfall: number }[] = [];
  for (const [index, row] of rows.entries()) {
    demand += row.need ?? 0;
    if (rows[index + 1]?.due === row.due) continue;
    const minutes = capacity.reduce((sum, day) => sum + (day.date <= row.due ? day.minutes : 0), 0);
    checkpoints.push({ date: row.due, demand, capacity: minutes, shortfall: Math.max(0, demand - minutes) });
  }
  return {
    rows, checkpoints,
    firstRisk: checkpoints.find(d => d.shortfall > 0),
    uncertain: rows.some(r => r.need === null || r.review || r.blocked || r.late > 0)
      || days.some(d => d.date >= today && d.conflict),
  };
}
