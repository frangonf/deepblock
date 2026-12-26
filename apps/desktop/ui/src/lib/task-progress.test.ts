import { expect, test } from 'vitest';
import { taskProgress } from './task-progress';

const today = '2088-04-05';
const block = { date: today, id: 'one', start: '10:00', duration: 120, actual_duration: null, completed: null };

test('keeps elapsed sessions unknown and counts all upcoming dates', () => {
  const rows = [block, { ...block, date: '2088-07-14' }];
  expect(taskProgress(rows, today, 599)).toMatchObject({
    unreported: 0, reported: null, upcoming: 240, needsReview: false,
  });
  const during = taskProgress(rows, today, 600);
  expect(during).toMatchObject({ unreported: 0, reported: null, upcoming: 120, needsReview: true });
  expect(during.rows[0].active).toBe(true);
  expect(taskProgress(rows, today, 720)).toMatchObject({
    unreported: 1, reported: null, upcoming: 120, needsReview: true,
  });
});

test('explicit zero survives, and completing a block never supplies a duration', () => {
  const missed = { ...block, actual_duration: 0, completed: false };
  expect(taskProgress([missed], today, 720).reported).toBe(0);
  expect(taskProgress([missed, { ...block, completed: true }, { ...block, actual_duration: 75 }], today, 720))
    .toMatchObject({ unreported: 1, reported: 75, upcoming: 0, needsReview: true });
});
