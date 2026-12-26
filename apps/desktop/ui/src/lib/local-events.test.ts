import { expect, test } from 'vitest';
import { affectedByDay, missedChange } from './local-events';

test('changes include dependent dates and inclusive ranges without touching drafts', () => {
  const date = '2051-01-03';
  const matches = (...key: string[]) => affectedByDay(key, date);
  expect(matches('plan', date)).toBe(true);
  expect(matches('plan', '2051-01-02')).toBe(false);
  expect(matches('plan', 'range-review', date, '2051-01-04')).toBe(true);
  expect(matches('plan', 'calendar', '2051-01-01', date)).toBe(true);
  expect(matches('plan', 'calendar', '2051-01-04', '2051-01-05')).toBe(false);
  expect(matches('plan', 'task-progress', 'paper')).toBe(true);
  expect(matches('plan', 'week', '2051-01-01', date)).toBe(true);
  expect(matches('plan', 'week', '2051-01-04', '2051-01-10')).toBe(false);
  expect(matches('plan', 'review', date)).toBe(true);
  expect(affectedByDay(['plan', 'transactions', date, 17], date)).toBe(true);
  expect(matches('plan', 'transactions', '2051-01-02')).toBe(false);
  expect(matches('compare', date, 'A', 'B')).toBe(true);
  expect(matches('intent-history', date)).toBe(true);
  expect(matches('note-draft', date)).toBe(false);
});

test('accept a new socket and detect gaps or replay within the socket', () => {
  expect(missedChange(undefined, 20)).toBe(false);
  expect(missedChange(20, 21)).toBe(false);
  expect(missedChange(20, 22)).toBe(true);
  expect(missedChange(20, 20)).toBe(true);
});
