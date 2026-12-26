import { describe, expect, it } from 'vitest';
import type { BlockStatus } from '@/lib/api';
import { applyDraftCreate, applyDraftUpdate, collisions, createDraftBlock, isFixed } from './calendarDraft';
import { startTimeForDrop } from './shared';

function block(
  id: string,
  start: string,
  duration: number,
  status: BlockStatus = 'proposed',
  fixed_time?: boolean,
) {
  return { ...createDraftBlock({ label: id, start, duration, status, fixed_time, type: 'focus' }), id };
}

describe('list drop positions', () => {
  const day = [block('A', '09:00', 60), block('B', '10:00', 60), block('C', '11:00', 60)];

  it('inserts before the indicated row when moving down or up', () => {
    const start = startTimeForDrop(day, 'A', 2);
    expect(start).toBe('11:00');
    expect(applyDraftUpdate(day, 'A', { start }).map(b => b.id)).toEqual(['B', 'A', 'C']);
    expect(startTimeForDrop(day, 'C', 0)).toBe('09:00');
  });

  it('leaves the block in place on either side of its own row', () => {
    expect(startTimeForDrop(day, 'B', 1)).toBe('10:00');
    expect(startTimeForDrop(day, 'B', 2)).toBe('10:00');
  });

  it('allows an appended block to end at midnight but never wraps into the morning', () => {
    const append = (start: string) => startTimeForDrop([day[0], block('last', start, 60)], 'A', 2);
    expect(append('22:00')).toBe('23:00');
    expect(append('22:01')).toBeNull();
    expect(append('23:00')).toBeNull();
  });
});

describe('fixed commitments', () => {
  it.each([
    ['confirmed', undefined, true],
    ['proposed', undefined, false],
    ['done', undefined, false],
    ['confirmed', false, false],
    ['proposed', true, true],
    ['cancelled', undefined, false],
    ['cancelled', true, false],
  ] as const)('resolves %s with explicit flag %s', (status, flag, expected) => {
    expect(isFixed(block('a', '00:00', 60, status, flag))).toBe(expected);
  });

  it('only treats boolean metadata as an override', () => {
    expect(isFixed({ status: 'confirmed', metadata: { fixed_time: 'false' } })).toBe(true);
    expect(isFixed({ status: 'proposed', metadata: { fixed_time: 1 } })).toBe(false);
  });

  const call = block('call', '10:00', 60, 'confirmed');
  it.each([
    [480, 30, false],
    [540, 60, false],
    [540, 61, true],
    [600, 60, true],
    [610, 5, true],
    [659, 10, true],
    [660, 30, false],
    [720, 60, false],
    [540, 180, true],
  ] as const)('checks the interval starting at minute %i for %i minutes', (start, length, overlap) => {
    const day = [block('edited', '10:00', 60), block('cancelled', '10:00', 60, 'cancelled', true), call];
    expect(collisions(day, start, length, 'edited')).toEqual(overlap ? [call] : []);
  });

  it('returns every intersecting block in input order without treating the edited block as a conflict', () => {
    const second = block('second', '10:30', 45);
    expect(collisions([second, call], 640, 10)).toEqual([second, call]);
    expect(collisions([second, call], 640, 10, 'call')).toEqual([second]);
  });

  it('allows adjacency, rejects either direction of a fixed overlap, and ignores cancellations', () => {
    const work = block('work', '09:00', 60);
    const late = { ...work, start: '09:01' };
    expect(applyDraftCreate([call], work)).toEqual([work, call]);
    expect(applyDraftCreate([call], block('next', '11:00', 1))).toHaveLength(2);
    expect(() => applyDraftCreate([call], late)).toThrow('call');
    expect(() => applyDraftCreate([late], call)).toThrow('call');
    expect(applyDraftCreate([{ ...call, status: 'cancelled' }], late)).toHaveLength(2);
    expect(applyDraftCreate([call], { ...late, status: 'cancelled' })).toHaveLength(2);
    expect(applyDraftUpdate([call], call.id, { label: 'rename' })[0].start).toBe('10:00');
    expect(() => applyDraftUpdate([call], call.id, { duration: 61 })).toThrow('call');
  });

  it('moves and resizes a cancelled block that was fixed, and protects it again once restored', () => {
    const cancelled = block('gone', '10:00', 60, 'cancelled', true);
    const moved = applyDraftUpdate([call, cancelled], 'gone', { start: '14:00', duration: 30 });
    expect(moved.find(b => b.id === 'gone')).toMatchObject({ start: '14:00', duration: 30, metadata: { fixed_time: true } });
    expect(moved.find(b => b.id === 'call')?.start).toBe('10:00');
    const restored = applyDraftUpdate(moved, 'gone', { status: 'proposed' });
    expect(() => applyDraftUpdate(restored, 'gone', { start: '15:00' })).toThrow('gone');
  });

  it('keeps both ends of a day and the eight-hour limit exact', () => {
    const early = block('early', '00:00', 480);
    const last = block('last', '23:59', 1);
    expect(applyDraftCreate([early], last)).toEqual([early, last]);
    expect(() => applyDraftCreate([], { ...early, duration: 481 })).toThrow();
    expect(() => applyDraftCreate([], { ...early, duration: 0 })).toThrow();
    expect(() => applyDraftUpdate([last], last.id, { duration: 2 })).toThrow();
    expect(() => applyDraftCreate([], { ...last, start: '24:00' })).toThrow();
    expect(last.duration).toBe(1);
  });
});
