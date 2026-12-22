import { expect, it } from 'vitest';
import { calendarWeek } from './calendar';

function week(lines: string) {
  return calendarWeek(['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:example','SUMMARY:Reading',lines,'END:VEVENT','END:VCALENDAR'].join('\r\n'), '2051-05-08', '2051-05-14');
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
  return calendarWeek(text, '2051-05-08', '2051-05-14').map(item => [item.date, item.start, item.duration, item.label]);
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
