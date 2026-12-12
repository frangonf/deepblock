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
