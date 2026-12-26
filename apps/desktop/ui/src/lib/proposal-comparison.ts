import type { getCalendar, SessionProposal } from './api';
import { availability } from './capacity';
import { formatLocalDate } from './local-date';
import { formatTime, parseTime } from './utils';

type Session = SessionProposal['sessions'][number];
type Calendar = Awaited<ReturnType<typeof getCalendar>>;

export type ProposalLimits = { start: number; end: number; deadline: string };
export type ProposalChoice = { rivalId: string; limits: ProposalLimits; adjusted?: Session[] };

function violations(session: Session, limits: ProposalLimits) {
  const start = parseTime(session.start);
  return {
    outsideHours: start < limits.start || start + session.duration > limits.end,
    late: !!limits.deadline && session.date > limits.deadline,
  };
}

export function outsideLimits(session: Session, limits: ProposalLimits) {
  const { late, outsideHours } = violations(session, limits);
  return late || outsideHours;
}

export function overlappingBlock(session: Session, calendar: Calendar) {
  const start = parseTime(session.start);
  return calendar[session.date]?.find(block =>
    parseTime(block.start) < start + session.duration && parseTime(block.start) + block.duration > start);
}

// A proposal has at most one session per date. This lets us find the closest
// available time on each original date independently, without moving saved work.
export function compareSessions(sessions: Session[], calendar: Calendar, limits: ProposalLimits, now: Date) {
  const today = formatLocalDate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const adjusted: Session[] = [];
  const rows = sessions.map(session => {
    const { date, duration } = session;
    const start = parseTime(session.start);
    const blocks = calendar[date] ?? [];
    const conflict = overlappingBlock(session, calendar);
    const elapsed = date < today || (date === today && start <= minute);
    const { late, outsideHours } = violations(session, limits);
    let closest: number | undefined;
    if (date >= today && !late) {
      const from = date === today ? Math.max(limits.start, minute + 1) : limits.start;
      const { gaps } = availability(blocks, [], from, limits.end);
      for (const gap of gaps) {
        if (gap.duration < duration) continue;
        const candidate = Math.max(gap.start, Math.min(start, gap.start + gap.duration - duration));
        if (closest === undefined || Math.abs(candidate - start) < Math.abs(closest - start)) closest = candidate;
      }
    }
    if (closest !== undefined) adjusted.push({ ...session, start: formatTime(closest) });
    return { session, elapsed, late, outsideHours, conflict, adjustment: closest === start ? undefined : closest };
  });
  const conflicts = rows.filter(row => row.elapsed || row.late || row.outsideHours || row.conflict).length;
  return {
    rows: rows.sort((a, b) => a.session.date.localeCompare(b.session.date)),
    conflicts,
    // Preserve original order so each adjustment is compared with the correct
    // input in the editor. Never silently omit a session that could not fit.
    adjusted: conflicts && adjusted.length === sessions.length ? adjusted : undefined,
    total: sessions.reduce((sum, session) => sum + session.duration, 0),
    longest: Math.max(...sessions.map(session => session.duration)),
  };
}
