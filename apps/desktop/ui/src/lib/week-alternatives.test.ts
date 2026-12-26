import { expect, test } from 'vitest';
import { changePosition, layout, type WeekWindow } from './week-alternatives';

const dates = ['2099-03-23', '2099-03-24'];
const window: WeekWindow = { dates, from: 540, until: 720, today: dates[0], minute: 480, events: [] };
const first = { key: 'first', label: 'Read', date: dates[0], start: '09:00', duration: 60, flexible: true };
const second = { ...first, key: 'second', label: 'Write', date: dates[1] };
const blocks = [first, second];

test('alternatives can conflict independently and a selective mix can swap occupied times', () => {
  const a = changePosition({}, first, 'A', { date: second.date });
  const both = changePosition(a, second, 'B', { date: first.date });
  expect(layout(blocks, both, window, 'A').conflicts.get(first.key)).toBe('Write');
  expect(layout(blocks, both, window, 'B').conflicts.get(second.key)).toBe('Read');
  expect(layout(blocks, both, window)).toMatchObject({ free: 240, longGaps: 2, outside: 0 });
  expect(layout(blocks, both, window).conflicts.size).toBe(0);
  expect(changePosition(both, second, 'B', second)).toEqual(a);
});

test('counts only remaining gaps and outside minutes, refusing elapsed, overnight, fixed and imported conflicts', () => {
  const a = changePosition({}, first, 'A', { start: '11:30' });
  expect(layout(blocks, a, window)).toMatchObject({ free: 270, longGaps: 2, outside: 30 });
  const event = { date: dates[0], start: 700, duration: 15, label: 'Call' };
  expect(layout(blocks, a, { ...window, events: [event] }).conflicts.get(first.key)).toBe('Call');
  expect(layout(blocks, a, { ...window, minute: 540 }).conflicts.has(first.key)).toBe(true);
  expect(layout([{ ...first, flexible: false }], a, window).conflicts.has(first.key)).toBe(true);
  for (const start of ['23:30', '07:00', '']) {
    expect(layout(blocks, changePosition(a, first, 'A', { start }), window).conflicts.has(first.key)).toBe(true);
  }
});
