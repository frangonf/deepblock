import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDraftBlock } from '@/components/planner/calendarDraft';
import { usePlannerDraft, type PlannerDraft } from './use-planner-draft';
const date = '2060-01-01';
const block = createDraftBlock({ label: 'Read', start: '10:00', duration: 30, type: 'focus' });
const revision = { id: 'A', reason: 'Start', created_at: '2060-01-01T08:00:00', blocks: [block] };
const alternative: PlannerDraft = {
  date,
  baseRevision: revision,
  reason: 'Later',
  blocks: [{ ...block, start: '12:00' }],
  operations: [{ type: 'update', blockId: block.id, payload: { start: '12:00' } }],
  undoPoints: [0],
};
beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('restores a detached copy, drops old redo, and persists the switch across reloads', () => {
  const { result, unmount } = renderHook(() => usePlannerDraft(date, revision, false));
  act(() => result.current.update(block.id, { label: 'First' }));
  act(() => result.current.undo());
  expect(result.current.canRedo).toBe(true);
  const copy = structuredClone(alternative);
  act(() => result.current.openAlternative(copy));
  copy.operations.length = 0;
  expect(result.current.current).toEqual(alternative);
  expect(result.current.canRedo).toBe(false);
  unmount();
  const again = renderHook(() => usePlannerDraft(date, revision, false));
  expect(again.result.current.current).toEqual(alternative);
  act(() => again.result.current.undo());
  expect(again.result.current.dirty).toBe(false);
});

it('rechecks the latest day, full base and pending save on every switch', () => {
  const { result, rerender } = renderHook(({ day, base, busy }) => usePlannerDraft(day, base, busy), {
    initialProps: { day: date, base: revision, busy: false },
  });
  for (const props of [
    { day: '2060-01-02', base: revision, busy: false },
    { day: date, base: { ...revision, reason: 'Changed' }, busy: false },
    { day: date, base: revision, busy: true },
  ]) {
    rerender(props);
    expect(() => act(() => result.current.openAlternative(alternative))).toThrow('earlier plan');
    expect(result.current.dirty).toBe(false);
  }
  expect(sessionStorage.length).toBe(0);
});

it('preserves working edits when replay differs or persisting the switch fails', () => {
  const { result } = renderHook(() => usePlannerDraft(date, revision, false));
  act(() => result.current.update(block.id, { label: 'Keep' }));
  const retained = structuredClone(result.current.current);
  const stored = JSON.stringify(sessionStorage);
  expect(() => act(() => result.current.openAlternative({ ...alternative, blocks: [block] }))).toThrow(
    'cannot be replayed',
  );
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  expect(() => act(() => result.current.openAlternative(alternative))).toThrow('draft is unchanged');
  expect(result.current.current).toEqual(retained);
  expect(JSON.stringify(sessionStorage)).toEqual(stored);
});
