import { act, renderHook } from '@testing-library/react';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { createDraftBlock } from '@/components/planner/calendarDraft';
import type { Revision } from '@/lib/api';
import { usePlannerDraft } from './use-planner-draft';

// Independent history of visible labels. Each edit has a unique name so a
// return to the saved plan can only happen via an explicit action.
function initial(day: string) {
  const labels = ['Read ' + day, 'Walk ' + day];
  const head: Revision = {
    id: 'A',
    reason: null,
    created_at: day + 'T07:00:00',
    blocks: labels.map((label, i) => ({
      ...createDraftBlock({ label, start: i ? '11:00' : '10:00', duration: 30, type: 'focus' }),
      id: String(i),
    })),
  };
  return { day, head, steps: [labels], cursor: 0, versions: [structuredClone(head)] };
}
const action = fc.constantFrom(
  'edit',
  'pair',
  'undo',
  'redo',
  'switch',
  'discard',
  'save',
  'reload',
  'overflow',
);

it('models two days through arbitrary groups of edits, failures, saves and reloads', () => {
  fc.assert(
    fc.property(fc.array(action, { minLength: 8, maxLength: 30 }), (actions) => {
      sessionStorage.clear();
      const days = [initial('2061-05-01'), initial('2061-05-02')];
      let index = 0;
      const mount = () => renderHook(() => usePlannerDraft(days[index].day, days[index].head, false));
      let hook = mount();
      try {
        for (const [sequence, command] of actions.entries()) {
          const model = days[index];
          const draft = hook.result.current;
          const labels = model.steps[model.cursor];
          const headBefore = structuredClone(model.head);
          switch (command) {
            case 'switch':
              index = 1 - index;
              hook.rerender();
              break;
            case 'reload':
              hook.unmount();
              for (const day of days) day.steps.length = day.cursor + 1;
              hook = mount();
              break;
            case 'edit':
            case 'pair': {
              const next = ['Writing ' + sequence, command === 'pair' ? 'Break ' + sequence : labels[1]];
              const updates = next
                .slice(0, command === 'pair' ? 2 : 1)
                .map((label, id) => ({ blockId: String(id), payload: { label } }));
              act(() => draft.updateMany(updates));
              model.steps.splice(++model.cursor, Infinity, next);
              break;
            }
            case 'overflow':
              expect(() =>
                act(() =>
                  draft.updateMany([
                    { blockId: '0', payload: { label: 'Must roll back' } },
                    { blockId: '1', payload: { start: '23:55' } },
                  ]),
                ),
              ).toThrow();
              break;
            case 'undo':
              if (model.cursor) {
                act(() => draft.undo());
                model.cursor--;
              }
              break;
            case 'redo':
              if (model.cursor + 1 < model.steps.length) {
                act(() => draft.redo());
                model.cursor++;
              }
              break;
            case 'discard':
              act(() => draft.discard());
              model.steps = [model.steps[0]];
              model.cursor = 0;
              break;
            case 'save':
              if (!model.cursor) break;
              // Emulate the successful server reply. The cross-runtime cases
              // separately exercise the real endpoint.
              model.head = {
                ...headBefore,
                id: String.fromCharCode(65 + model.versions.length),
                blocks: headBefore.blocks.map((row, i) => ({ ...row, label: labels[i] })),
              };
              model.versions.push(structuredClone(model.head));
              model.steps = [labels];
              model.cursor = 0;
              act(() => draft.complete());
              hook.rerender();
              break;
          }
          const active = days[index];
          const view = hook.result.current;
          expect(active.head).toEqual(active.versions.at(-1));
          expect(view.blocks.map((b) => b.label)).toEqual(active.steps[active.cursor]);
          expect(view.dirty).toBe(active.cursor > 0);
          expect(view.canRedo).toBe(active.cursor + 1 < active.steps.length);
          expect(view.conflict).toBe(false);
        }
      } finally {
        hook.unmount();
        sessionStorage.clear();
      }
    }),
    { seed: 20261009, numRuns: 100 },
  );
}, 20000);
