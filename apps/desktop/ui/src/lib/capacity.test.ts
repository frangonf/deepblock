import { expect, test } from 'vitest';
import { availability, spreadEstimate, sessionDuration } from './capacity';
import { readCalendar } from './feed';

test('capacity merges overlaps, protects edges and treats all-day events conservatively', () => {
  const block = { start: '08:30', duration: 60 };
  const event = { date: '2050-01-01', start: 555, duration: 60, label: 'Meet' };
  expect(availability([block], [event], 540, 660)).toEqual({
    conflict: true,
    minutes: 45,
    gaps: [{ start: 615, duration: 45 }],
  });
  expect(availability([], [{ ...event, start: null }], 540, 660).minutes).toBe(0);
  expect(availability([], [], 660, 540).gaps).toEqual([]);
});
test('feed requests reject plaintext or embedded credentials before fetching', async () => {
  for (const address of ['http://example.test/a', 'webcal://user@example.test/a']) {
    await expect(readCalendar(address, new AbortController().signal)).rejects.toThrow();
  }
});

test('long tasks fit one session per day without changing capacity or losing small remainders', () => {
  const days = [
    { date: '2050-01-01', gaps: [{ start: 540, duration: 480 }] },
    {
      date: '2050-01-02',
      gaps: [
        { start: 540, duration: 10 },
        { start: 720, duration: 60 },
      ],
    },
  ];
  expect(sessionDuration(1)).toBe(15);
  expect(sessionDuration(900)).toBe(480);
  expect(spreadEstimate(days, 490)).toEqual({
    remaining: 0,
    sessions: [
      { date: days[0].date, start: 540, duration: 475 },
      { date: days[1].date, start: 720, duration: 15 },
    ],
  });
  expect(spreadEstimate(days, 600).remaining).toBe(60);
  expect(spreadEstimate(days, 600, { min_duration: 30, max_duration: 45 }).remaining).toBe(510);
  expect(spreadEstimate(days, 0).sessions).toHaveLength(0);
  expect(days[0].gaps[0].duration).toBe(480);
});
