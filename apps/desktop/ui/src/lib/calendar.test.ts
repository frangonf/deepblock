import { expect, it } from 'vitest';
import { calendarWeek } from './calendar';

function week(lines: string) {
  return calendarWeek(['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:example','SUMMARY:Reading',lines,'END:VEVENT','END:VCALENDAR'].join('\r\n'), '2051-05-08', '2051-05-14').events;
}
it('bounds recurrence, honors exclusions and clips overnight events', () => {
  const events = week('DTSTART:20510508T233000\r\nDTEND:20510509T003000\r\nRRULE:FREQ=DAILY;COUNT=3\r\nEXDATE:20510509T233000');
  expect(events.map(item => [item.date, item.start, item.duration])).toEqual([
    ['2051-05-08', 1410, 30], ['2051-05-09', 0, 30], ['2051-05-10', 1410, 30], ['2051-05-11', 0, 30],
  ]);
});
it('keeps all-day context separate and rejects missing timezone definitions', () => {
  expect(week('DTSTART;VALUE=DATE:20510509')[0]).toMatchObject({ start: null, date: '2051-05-09' });
  expect(week('DTSTART:20510508T120000\r\nSTATUS:CANCELLED')).toEqual([]);
  expect(() => week('DTSTART;TZID=Unknown:20510509T100000')).toThrow();
});

function calendar(...events: string[][]) {
  const text = ['BEGIN:VCALENDAR','VERSION:2.0',...events.flatMap(lines => ['BEGIN:VEVENT',...lines,'END:VEVENT']),'END:VCALENDAR'].join('\r\n');
  return calendarWeek(text, '2051-05-08', '2051-05-14').events.map(item => [item.date, item.start, item.duration, item.label]);
}
// Mondays 10:00-11:00. The visible week holds the May 8 occurrence.
const weekly = (uid: string, ...extra: string[]) =>
  ['UID:' + uid,'SUMMARY:' + uid,'DTSTART:20510501T100000','DTEND:20510501T110000','RRULE:FREQ=WEEKLY',...extra];
const override = (uid: string, replaced: string, start: string, ...extra: string[]) =>
  ['UID:' + uid,'SUMMARY:' + uid + ' moved','RECURRENCE-ID:' + replaced,'DTSTART:' + start,'DURATION:PT30M',...extra];

it('places moved occurrences by their own time', () => {
  const original = ['2051-05-08', 600, 60, 'team'];
  const same = override('team', '20510508T100000', '20510508T150000');
  expect(calendar(weekly('team'), same)).toEqual([['2051-05-08', 900, 30, 'team moved']]);
  expect(calendar(same, weekly('team'))).toEqual([['2051-05-08', 900, 30, 'team moved']]);
  expect(calendar(weekly('team'), override('team', '20510508T100000', '20510516T150000'))).toEqual([]);
  // Moved into this week from a later and an earlier one.
  expect(calendar(weekly('team'), override('team', '20510515T100000', '20510512T150000'))).toEqual([original, ['2051-05-12', 900, 30, 'team moved']]);
  expect(calendar(weekly('team'), override('team', '20510501T100000', '20510512T150000'))).toEqual([original, ['2051-05-12', 900, 30, 'team moved']]);
});
it('removes cancelled occurrences and keeps invitations to a single date', () => {
  expect(calendar(weekly('team'), override('team', '20510508T100000', '20510508T100000', 'STATUS:CANCELLED'))).toEqual([]);
  expect(calendar(override('guest', '20510510T100000', '20510510T150000'))).toEqual([['2051-05-10', 900, 30, 'guest moved']]);
  expect(calendar(weekly('team', 'STATUS:CANCELLED'), override('team', '20510508T100000', '20510508T150000'))).toEqual([]);
});
it('applies an override only to its own series', () => {
  expect(calendar(weekly('team'), weekly('client'), override('team', '20510508T100000', '20510508T150000'))).toEqual([
    ['2051-05-08', 600, 60, 'client'], ['2051-05-08', 900, 30, 'team moved'],
  ]);
});
it('carries a change to this and later occurrences forward', () => {
  const later = ['UID:team','SUMMARY:team later','RECURRENCE-ID;RANGE=THISANDFUTURE:20510501T100000','DTSTART:20510501T130000','DTEND:20510501T140000'];
  expect(calendar(weekly('team'), later)).toEqual([['2051-05-08', 780, 60, 'team later']]);
});
it('rejects overrides with a missing timezone definition', () => {
  expect(() => calendar(weekly('team'), ['UID:team','RECURRENCE-ID:20510508T100000','DTSTART;TZID=Unknown:20510508T150000'])).toThrow();
});
it('reads many daily series that started years ago', () => {
  const series = Array.from({ length: 40 }, (_, index) =>
    ['UID:' + index,'SUMMARY:Standup','DTSTART:19900101T090000','DTEND:19900101T091500','RRULE:FREQ=DAILY']);
  expect(calendar(...series)).toHaveLength(280);
});
it('gives each counted series its own limit', () => {
  const series = Array.from({ length: 3 }, (_, index) =>
    ['UID:' + index,'SUMMARY:Standup','DTSTART:20250101T090000','DTEND:20250101T091500','RRULE:FREQ=DAILY;COUNT=15000']);
  expect(calendar(...series)).toHaveLength(21);
  expect(() => calendar(['UID:dense','SUMMARY:Dense','DTSTART:20510101T000000','RRULE:FREQ=MINUTELY'])).toThrow();
});
it.each([
  ['DTSTART:20320301T093000', 'RRULE:FREQ=DAILY;INTERVAL=3'],
  ['DTSTART:20320302T093000', 'RRULE:FREQ=DAILY;INTERVAL=2;BYDAY=MO,WE,FR'],
  ['DTSTART:20320304T093000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
  ['DTSTART:20320304T093000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=SU,TH'],
  ['DTSTART:20320318T093000', 'RRULE:FREQ=WEEKLY;INTERVAL=3;UNTIL=20510511T000000;BYDAY=TU,WE'],
  ['DTSTART;VALUE=DATE:20320301', 'RRULE:FREQ=DAILY;INTERVAL=5'],
  ['DTSTART:20320308T220000', 'DURATION:P3D', 'RRULE:FREQ=WEEKLY;INTERVAL=2'],
  ['DTSTART:20320301T093000', 'RRULE:FREQ=DAILY', 'EXDATE:20320305T093000,20510509T093000,20510512T093000'],
])('skips ahead without changing the dates of %s %s', (...lines) => {
  // An RDATE long before the window disables skipping and adds nothing visible.
  const event = ['UID:one','SUMMARY:One',...lines];
  const early = lines[0].includes('DATE:') ? 'RDATE;VALUE=DATE:20320302' : 'RDATE:20320302T093000';
  const expected = calendar([...event, early]);
  expect(expected).not.toEqual([]);
  expect(calendar(event)).toEqual(expected);
});
