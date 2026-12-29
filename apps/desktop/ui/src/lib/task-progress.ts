import type { LinkedSession } from './api';
import { parseTime } from './utils';

export function taskProgress(sessions: LinkedSession[], today: string, minute: number) {
  let reported: number | null = null;
  let unreported = 0;
  let upcoming = 0;
  const rows = sessions.map(session => {
    const start = parseTime(session.start);
    const pending = session.actual_duration === null && session.completed === null;
    const future = pending && (session.date > today || (session.date === today && start > minute));
    const active = pending && session.date === today && start <= minute && minute < start + session.duration;
    if (future) upcoming += session.duration;
    else if (session.actual_duration !== null) reported = (reported ?? 0) + session.actual_duration;
    else if (!active) unreported++;
    return { ...session, future, active };
  });
  return { rows, reported, unreported, upcoming, needsReview: rows.some(row => !row.future) };
}
