import { expect, it } from 'vitest';
import { createDraftBlock } from './calendarDraft';
import { focusBlocks } from './FocusSummary';

it('keeps overlapping commitments, ignores completed work and leaves gaps open', () => {
  const block = (start: string) => createDraftBlock({ start, label: start, duration: 30, type: 'focus' });
  const blocks = [block('12:00'), block('09:15'), block('09:00'), block('11:00'),
    { ...block('09:30'), status: 'done' as const }, { ...block('10:00'), status: 'cancelled' as const }];
  const atQuarterPast = focusBlocks(blocks, 555);
  expect(atQuarterPast.current.map(item => item.block.label)).toEqual(['09:00', '09:15']);
  expect(atQuarterPast.next?.label).toBe('11:00');
  expect(focusBlocks(blocks, 570).current.map(item => item.block.label)).toEqual(['09:15']);
  expect(focusBlocks(blocks, 600).current).toEqual([]);
  expect(focusBlocks(blocks, 750)).toEqual({ current: [], next: undefined });
});
