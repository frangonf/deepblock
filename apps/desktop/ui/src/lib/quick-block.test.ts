import { expect, test } from 'vitest';
import { readRange, suggestStart } from './quick-block';
import type { Block } from './api';

test('clock ranges need a title and valid time and duration bounds', () => {
  expect(readRange('Write proposal 9–11')).toEqual({
    label: 'Write proposal',
    start: '09:00',
    duration: '120',
  });
  expect(readRange('Lectura 23:15 - 24:00')).toEqual({ label: 'Lectura', start: '23:15', duration: '45' });
  for (const value of [
    '9–11',
    'Do 9:60-11',
    'Review 9-21',
    'Tea 12-12:10',
    'Tea 11-9',
    'Tea 23-24:15',
    'Notes 2025-2026',
  ]) {
    expect(readRange(value)).toBeUndefined();
  }
  expect(readRange('Walk 8-9', { min_duration: 15, max_duration: 45 })).toBeUndefined();
});
test('start suggestions round forward around commitments and never fall back to the past', () => {
  const blocks = [
    { start: '09:00', duration: 60, status: 'confirmed' },
    { start: '10:00', duration: 60, status: 'cancelled' },
  ] as Block[];
  expect(suggestStart(blocks, 60, null)).toBe('10:00');
  expect(suggestStart(blocks, 60, 601)).toBe('10:15');
  expect(suggestStart(blocks, 60, 1420)).toBe('');
});
