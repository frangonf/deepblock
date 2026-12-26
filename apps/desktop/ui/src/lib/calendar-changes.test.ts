import { expect, it } from 'vitest';
import { calendarWeek, PartialCalendarError } from './calendar';
import { compareCalendars } from './calendar-changes';

function read(events: string[][], ...headers: string[]) {
  return calendarWeek([
    'BEGIN:VCALENDAR', 'VERSION:2.0', ...headers,
    ...events.flatMap(fields => ['BEGIN:VEVENT', ...fields, 'END:VEVENT']), 'END:VCALENDAR',
  ].join('\r\n'), '2051-05-08', '2051-05-14');
}
const meeting = (id: string, start: string, label = 'Review') =>
  ['UID:' + id, 'DTSTART:' + start, 'SUMMARY:' + label, 'DURATION:PT30M'];
const monday = meeting('a', '20510508T100000');
const tuesday = meeting('b', '20510509T110000');
const weekly = [...monday, 'RRULE:FREQ=WEEKLY'];

it('matches only event identity, including a move and a title change among identical titles', () => {
  const prior = read([monday, tuesday]);
  const next = read([meeting('b', '20510509T110000', 'Lunch'), meeting('a', '20510509T110000')]);
  expect(compareCalendars(prior, next)?.changes).toMatchObject([
    { kind: 'moved', before: { uid: 'a', start: 600 }, after: { uid: 'a', start: 660 } },
    { kind: 'updated', before: { label: 'Review' }, after: { label: 'Lunch' } },
  ]);
  expect(compareCalendars(next, next)).toEqual({ changes: [], incomplete: false });
  expect(compareCalendars(read([monday]), read([meeting('other', '20510508T100000')]))?.changes)
    .toMatchObject([{ kind: 'missing' }, { kind: 'added' }]);
});

it('tracks an override by the original recurrence ID even when moved twice then cancelled', () => {
  const recurrence = 'RECURRENCE-ID:20510508T100000';
  const moved = (start: string) => [...meeting('a', start), recurrence];
  const first = read([weekly]);
  const second = read([weekly, moved('20510509T120000')]);
  const third = read([moved('20510511T120000')]);
  const last = read([weekly, ['UID:a', recurrence, 'STATUS:CANCELLED']]);
  expect(compareCalendars(first, second)?.changes).toMatchObject([{ kind: 'moved' }]);
  expect(compareCalendars(second, third)?.changes).toMatchObject([{ kind: 'moved' }]);
  expect(compareCalendars(third, last)?.changes).toMatchObject([{ kind: 'cancelled' }]);
  expect(last.events).toEqual([]);
  expect(compareCalendars(third, read([['UID:a', 'STATUS:CANCELLED']]))?.changes)
    .toMatchObject([{ kind: 'cancelled' }]);
});

it.each(['CANCEL', 'request', 'REPLY', 'ADD', 'COUNTER', 'REFRESH'])('rejects a partial METHOD:%s message', method => {
  expect(() => read([monday], 'METHOD:' + method)).toThrow(PartialCalendarError);
});

it('accepts a published calendar with an explicit cancellation alongside other events', () => {
  const full = read([['UID:a', 'STATUS:CANCELLED'], tuesday], 'METHOD:PUBLISH');
  expect(full.events).toHaveLength(1);
  expect(compareCalendars(read([monday, tuesday]), full)?.changes).toMatchObject([{ kind: 'cancelled' }]);
});

it('does not turn a missing export, exclusion or move out of the period into a cancellation', () => {
  for (const events of [[], [[...weekly, 'EXDATE:20510508T100000']],
    [weekly, [...meeting('a', '20510519T120000'), 'RECURRENCE-ID:20510508T100000']]]) {
    expect(compareCalendars(read([weekly]), read(events))?.changes).toMatchObject([{ kind: 'missing' }]);
  }
});

it('skips missing or repeated IDs and refuses unrelated calendars', () => {
  const noId = tuesday.slice(1);
  expect(compareCalendars(read([monday, noId]), read([monday, monday, noId])))
    .toEqual({ incomplete: true, changes: [] });
  expect(compareCalendars(read([monday], 'UID:work'), read([monday], 'UID:personal'))).toBeNull();
  expect(compareCalendars(read([monday], 'X-WR-RELCALID:work'), read([monday], 'X-WR-RELCALID:personal'))).toBeNull();
});

it('reviews one overnight meeting once, keeping the per-day slices for capacity', () => {
  const before = read([meeting('a', '20510508T235000')]);
  expect(before.events).toHaveLength(2);
  expect(compareCalendars(before, read([monday]))?.changes)
    .toMatchObject([{ kind: 'moved', before: { duration: 30, start: 1430 } }]);
});

it('matches a UTC override to the same named-zone occurrence', () => {
  const zone = ['BEGIN:VTIMEZONE', 'TZID:Test/Zone', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0100', 'END:STANDARD', 'END:VTIMEZONE'];
  const series = ['UID:a', 'DTSTART;TZID=Test/Zone:20510508T110000', 'RRULE:FREQ=WEEKLY', 'DURATION:PT30M'];
  const moved = [...meeting('a', '20510508T150000Z'), 'RECURRENCE-ID:20510508T100000Z'];
  const after = read([series, moved], ...zone);
  expect(after.events).toHaveLength(1);
  expect(compareCalendars(read([series], ...zone), after)?.changes).toMatchObject([{ kind: 'moved' }]);
});
