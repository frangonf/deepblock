import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { usePlannerDraft } from '@/hooks/use-planner-draft';
import { createDraftBlock, normalizeDraftBlocks } from './calendarDraft';
import cases from './schedule-cases.json';

it.each(cases)('previews the shared API case – $name', ({ initial, changes, expected }) => {
  sessionStorage.clear();
  const blocks = normalizeDraftBlocks(
    initial.map(({ label, start, duration, status }) => ({
      ...createDraftBlock({
        label,
        start,
        duration,
        type: 'focus',
        status: status === 'cancelled' ? 'cancelled' : 'proposed',
      }),
      id: label,
    })),
  );
  const saved = structuredClone(blocks);
  const head = { id: 'A', reason: null, created_at: '2060-01-01T08:00:00', blocks };
  const { result } = renderHook(() => usePlannerDraft('2060-01-01', head, false));
  const edit = () =>
    act(() =>
      result.current.updateMany(
        changes.map(({ label, start, duration }) => ({ blockId: label, payload: { start, duration } })),
      ),
    );
  if (expected === null) {
    expect(edit).toThrow(/24:00/);
    expect(result.current.dirty).toBe(false);
  } else {
    edit();
    expect(
      result.current.blocks.map(({ label, start, duration, status }) => ({ label, start, duration, status })),
    ).toEqual(expected);
    act(() => result.current.undo());
  }
  expect(result.current.blocks).toEqual(saved);
  expect(head.blocks).toEqual(saved);
});
