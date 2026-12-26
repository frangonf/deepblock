import type { CalendarSnapshot, Occurrence } from './calendar';

type Change =
  | { kind: 'added'; after: Occurrence }
  | { kind: 'cancelled' | 'missing'; before: Occurrence }
  | { kind: 'moved' | 'updated'; before: Occurrence; after: Occurrence };

// The caller must first select the same calendar and the same visible period.
// Titles and scheduled times are editable, so neither identifies a meeting.
export function compareCalendars(previous: CalendarSnapshot, current: CalendarSnapshot) {
  if (previous.calendarId && current.calendarId && previous.calendarId !== current.calendarId) return null;
  const ambiguous = new Set([...previous.ambiguous, ...current.ambiguous]);
  const changes: Change[] = [];
  for (const [id, before] of previous.meetings) {
    if (ambiguous.has(before.uid)) continue;
    const after = current.meetings.get(id);
    if (!after) {
      const cancelled = current.cancelledSeries.has(before.uid) || current.cancelled.has(id);
      changes.push({ kind: cancelled ? 'cancelled' : 'missing', before });
    } else if (before.date !== after.date || before.start !== after.start) {
      changes.push({ kind: 'moved', before, after });
    } else if (before.duration !== after.duration || before.label !== after.label) {
      changes.push({ kind: 'updated', before, after });
    }
  }
  for (const [id, after] of current.meetings) {
    if (!ambiguous.has(after.uid) && !previous.meetings.has(id)) changes.push({ kind: 'added', after });
  }
  return { changes, incomplete: ambiguous.size > 0 };
}
