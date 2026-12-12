import ICAL from 'ical.js';
import { shiftDate } from './local-date';

export type Occurrence = { date: string; start: number | null; duration: number; label: string };

// Expand only for the selected week or month. The dedicated worker also has a wall-clock limit.
export function calendarWeek(text: string, first: string, last: string): Occurrence[] {
  const calendar = new ICAL.Component(ICAL.parse(text));
  if (calendar.name !== 'vcalendar') throw new TypeError();
  const events: Occurrence[] = [];
  const days = Array.from({ length: 31 }, (_, i) => shiftDate(first, i)).filter(date => date <= last);
  const midnight = (date: string) => new Date(date + 'T00:00:00').getTime();
  const limit = midnight(shiftDate(last, 1));
  let budget = 20000;
  for (const component of calendar.getAllSubcomponents('vevent')) {
    if (component.hasProperty('recurrence-id') || component.getFirstPropertyValue('status') === 'CANCELLED') continue;
    const event = new ICAL.Event(component);
    for (const field of ['dtstart', 'dtend']) {
      const zone = component.getFirstProperty(field)?.getParameter('tzid');
      if (zone && !calendar.getTimeZoneByID(String(zone))) throw new RangeError();
    }
    const iterator = event.iterator();
    for (let time = iterator.next(); time; time = iterator.next()) {
      if (--budget < 0 || events.length > 500) throw new RangeError();
      if (time.toJSDate().getTime() >= limit) break;
      const { item, startDate, endDate } = event.getOccurrenceDetails(time);
      if (item.component.getFirstPropertyValue('status') === 'CANCELLED') continue;
      const from = startDate.toJSDate().getTime();
      const until = Math.max(from + 60000, endDate.toJSDate().getTime());
      if (!Number.isFinite(until)) throw new RangeError();
      if (until <= midnight(first)) continue;
      for (const date of days) {
        const start = Math.max(midnight(date), from);
        const end = Math.min(midnight(shiftDate(date, 1)), until);
        if (start >= end) continue;
        const local = new Date(start);
        const minute = local.getHours() * 60 + local.getMinutes();
        events.push({ date, start: startDate.isDate ? null : minute, duration: Math.min(1440 - minute, Math.ceil((end - start) / 60000)), label: item.summary ?? '' });
      }
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
}
