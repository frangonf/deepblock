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

  function checkZones(component: ICAL.Component) {
    for (const field of ['dtstart', 'dtend']) {
      const zone = component.getFirstProperty(field)?.getParameter('tzid');
      if (zone && !calendar.getTimeZoneByID(String(zone))) throw new RangeError();
    }
  }
  function add(item: ICAL.Event, startDate: ICAL.Time, endDate: ICAL.Time) {
    if (isCancelled(item.component)) return;
    const from = startDate.toJSDate().getTime();
    const until = Math.max(from + 60000, endDate.toJSDate().getTime());
    if (!Number.isFinite(until)) throw new RangeError();
    if (until <= midnight(first)) return;
    for (const date of days) {
      const start = Math.max(midnight(date), from);
      const end = Math.min(midnight(shiftDate(date, 1)), until);
      if (start >= end) continue;
      const local = new Date(start);
      const minute = local.getHours() * 60 + local.getMinutes();
      events.push({ date, start: startDate.isDate ? null : minute, duration: Math.min(1440 - minute, Math.ceil((end - start) / 60000)), label: item.summary ?? '' });
    }
    if (events.length > 500) throw new RangeError();
  }

  const components = calendar.getAllSubcomponents('vevent');
  const series = components.filter(component => !component.hasProperty('recurrence-id'));
  // An override can move an occurrence into this window from any other week, or arrive
  // without its series when only one date was shared. Place each one by its own time.
  const overrides = new Map<string, Map<string, ICAL.Component>>();
  for (const component of components) {
    const replaced = component.getFirstPropertyValue('recurrence-id');
    if (!replaced) continue;
    const uid = uidOf(component);
    if (!overrides.has(uid)) overrides.set(uid, new Map());
    overrides.get(uid)!.set(String(replaced), component);
  }
  const cancelledSeries = new Set(series.filter(isCancelled).map(uidOf));
  for (const [uid, replacements] of overrides) {
    if (cancelledSeries.has(uid)) continue;
    for (const component of replacements.values()) {
      if (isCancelled(component)) continue;
      checkZones(component);
      const event = new ICAL.Event(component);
      add(event, event.startDate, event.endDate);
    }
  }

  for (const component of series) {
    if (isCancelled(component)) continue;
    checkZones(component);
    const replacements = overrides.get(uidOf(component)) ?? new Map<string, ICAL.Component>();
    // Without an explicit list, ical.js applies every override in the file to every series.
    const event = new ICAL.Event(component, { exceptions: [...replacements.values()] });
    // Limit each series separately so one long calendar history cannot use up the others' share.
    let budget = 20000;
    const iterator = event.iterator(nearbyStart(event, midnight(first)));
    for (let time = iterator.next(); time; time = iterator.next()) {
      if (--budget < 0) throw new RangeError();
      if (time.toJSDate().getTime() >= limit) break;
      if (replacements.has(time.toString()) || replacements.has(time.convertToZone(ICAL.Timezone.utcTimezone).toString())) continue;
      const { item, startDate, endDate } = event.getOccurrenceDetails(time);
      add(item, startDate, endDate);
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
}

// A daily or weekly rule repeats in whole-day steps, so skipping a multiple of its interval
// keeps the same dates. Rules that count occurrences or combine other parts start at the beginning.
function nearbyStart(event: ICAL.Event, from: number) {
  const { component, startDate } = event;
  const rules = component.getAllProperties('rrule');
  const rule = rules[0]?.getFirstValue();
  if (rules.length !== 1 || !(rule instanceof ICAL.Recur) || component.hasProperty('rdate')) return startDate;
  const period = rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : 0;
  if (!period || rule.count || Object.keys(rule.parts).some(part => part !== 'BYDAY')) return startDate;
  // A change to later occurrences can shift them by any amount.
  if (event.rangeExceptions.length) return startDate;
  const step = period * rule.interval;
  const day = 86400000;
  // Stay two days clear of the window, beyond any timezone or daylight saving difference.
  const gap = (from - startDate.toJSDate().getTime()) / day - event.duration.toSeconds() / 86400 - 2;
  const steps = Math.floor(gap / step);
  if (!(steps > 0)) return startDate;
  const start = startDate.clone();
  start.adjust(steps * step, 0, 0, 0);
  return start;
}

function isCancelled(component: ICAL.Component) {
  return component.getFirstPropertyValue('status') === 'CANCELLED';
}

function uidOf(component: ICAL.Component) {
  return String(component.getFirstPropertyValue('uid'));
}
