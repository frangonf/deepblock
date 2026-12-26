import { expect, test } from 'vitest';
import type { BacklogItem } from './api';
import { forecast } from './forecast';

const today = '2099-03-23';
const next = '2099-03-24';
const day = (date: string, ...gaps: number[]) => ({ date, conflict: false, gaps: gaps.map(duration => ({ duration })) });
const task = (id: string, deadline: string, estimate: number | null): BacklogItem => ({
  id, status: 'todo', label: id, details: {
    estimate, deadline, project_id: null, priority: 1, waiting: false, after: null, repeat_days: null, steps: [],
  },
});
const session = { id: 'one', date: today, start: '10:00', duration: 30, actual_duration: null, completed: null };
const input = {
  today, minute: 480, remaining: {}, reserve: 0, weekdaysOnly: false, minimum: 15,
  tasks: [task('a', today, 60), task('b', next, 30)],
  days: [day(today, 30, 10), day(next, 120)], sessions: {},
};

test('a later free afternoon never hides an earlier shortfall', () => {
  const view = forecast(input);
  expect(view.checkpoints).toEqual([
    { date: today, demand: 60, capacity: 30, shortfall: 30 },
    { date: next, demand: 90, capacity: 150, shortfall: 0 },
  ]);
  expect(view.firstRisk?.date).toBe(today);
});

test('same-day obligations share capacity and cannot both claim the same gap', () => {
  const view = forecast({ ...input, reserve: 15, tasks: [task('a', today, 15), task('b', today, 15)] });
  expect(view.checkpoints).toEqual([{ date: today, demand: 30, capacity: 15, shortfall: 15 }]);
});

test('reports, late bookings and unreported sessions stay distinct from on-time commitments', () => {
  const view = forecast({ ...input, sessions: { a: [
    { ...session, actual_duration: 15 }, { ...session, date: '2099-03-21' }, session, { ...session, date: next },
  ] } });
  expect(view.rows[0]).toMatchObject({ reported: 15, scheduled: 30, late: 30, need: 15, review: true });
  expect(view.uncertain).toBe(true);
});

test('missing estimates never produce reassurance, explicit zero is valid, and nothing changes the task', () => {
  const tasks = [task('a', today, null), task('b', next, 90), task('c', '2099-04-04', 500)];
  tasks[1].status = 'done';
  const base = { ...input, tasks };
  expect(forecast(base).uncertain).toBe(true);
  expect(forecast(base).rows).toHaveLength(1);
  expect(forecast({ ...base, remaining: { a: '0' } }).uncertain).toBe(false);
  expect(forecast({ ...base, remaining: { a: '90' } }).firstRisk?.shortfall).toBe(60);
  expect(tasks[0].details?.estimate).toBeNull();
});

test('exclude elapsed days, busy weekends and insufficient fragments when reserving free time', () => {
  const view = forecast({ ...input, tasks: [task('a', '2099-03-28', 30)], reserve: 10, weekdaysOnly: true,
    days: [day('2099-03-22', 400), day(today, 20, 10), day('2099-03-28', 420)] });
  expect(view.firstRisk?.shortfall).toBe(30);
});
