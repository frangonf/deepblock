import { expect, test } from 'vitest';
import { compareSessions, outsideLimits } from './proposal-comparison';

const now = new Date('2098-04-04T10:00:00');
const today = '2098-04-04';
const first = '2098-04-05';
const last = '2098-04-06';
const limits = { start: 540, end: 1020, deadline: last };
const slot = (date: string, start: string, duration = 60) => ({ date, start, duration });
const busy = (start: string, duration: number) => ({ id: 'm', label: 'Meeting', start, duration });

test('trade-offs use chronological dates and counteroffers preserve original order and duration', () => {
  const sessions = [slot(last, '16:30'), slot(first, '10:00', 90)];
  const result = compareSessions(sessions, { [first]: [busy('10:45', 60)] }, limits, now);
  expect(result.total).toBe(150);
  expect(result.longest).toBe(90);
  expect(result.rows.map(row => row.session.date)).toEqual([first, last]);
  expect(result.conflicts).toBe(2);
  expect(result.rows[0].conflict?.label).toBe('Meeting');
  expect(result.rows[1].outsideHours).toBe(true);
  expect(result.adjusted).toEqual([slot(last, '16:00'), slot(first, '09:15', 90)]);
  expect(sessions).toEqual([slot(last, '16:30'), slot(first, '10:00', 90)]);
});

test('accept exact edges and prefer the earlier gap when two adjustments are equally close', () => {
  const calendar = { [last]: [busy('10:00', 60)] };
  const clean = compareSessions([slot(first, '16:00'), slot(last, '09:00')], calendar, limits, now);
  expect(clean.conflicts).toBe(0);
  expect(clean.adjusted).toBeUndefined();
  expect(compareSessions([slot(last, '10:00')], calendar, limits, now).adjusted).toEqual([slot(last, '09:00')]);
  expect(outsideLimits(slot(last, '16:00'), limits)).toBe(false);
  expect(outsideLimits(slot(last, '16:01'), limits)).toBe(true);
  expect(outsideLimits(slot(first, '08:59'), limits)).toBe(true);
});

test('keep elapsed minutes out of alternatives and never omit a session to manufacture a fit', () => {
  const started = compareSessions([slot(today, '10:00')], {}, limits, now);
  expect(started.rows[0].elapsed).toBe(true);
  expect(started.adjusted).toEqual([slot(today, '10:01')]);
  const full = compareSessions([slot(first, '08:00'), slot(last, '12:00')], {
    [last]: [busy('09:00', 480)],
  }, limits, now);
  expect(full.adjusted).toBeUndefined();
  expect(compareSessions([slot('2098-04-03', '11:00')], {}, limits, now).adjusted).toBeUndefined();
});

test('a session after the deadline needs manual editing even with an otherwise empty day', () => {
  const late = slot('2098-04-07', '11:00');
  const result = compareSessions([late], {}, limits, now);
  expect(result.rows[0].late).toBe(true);
  expect(result.adjusted).toBeUndefined();
  expect(outsideLimits(late, limits)).toBe(true);
  expect(outsideLimits(late, { ...limits, deadline: '' })).toBe(false);
});
