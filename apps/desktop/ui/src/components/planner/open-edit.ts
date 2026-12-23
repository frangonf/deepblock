import { useEffect } from 'react';
import { draftNamespace } from '@/lib/dataset';
import type { Block } from '@/lib/api';
import type { BlockFormInitialValues, BlockFormValues } from './BlockFields';
import type { DraftBlockInput } from './calendarDraft';

// What was typed in a block editor but not applied to the draft yet.
// Only touched fields are kept, so the rest follows the block as it is now.
export type OpenEdit<Initial = DraftBlockInput> = ({ blockId: string } | { initial: Initial }) & {
  values?: Partial<BlockFormValues>;
};
// The pop-up editor also adds planned tasks, whose links must survive.
export type DialogInitial = BlockFormInitialValues & Pick<DraftBlockInput, 'backlog_task_id' | 'project_id'>;

// The calendar's editor and the pop-up can each hold a block of the same day.
type Editor = 'calendar' | 'dialog';
const storageKey = (date: string, editor: Editor) =>
  `deepblock.planner-draft.edit.v1:${draftNamespace()}:${date}${editor === 'dialog' ? ':dialog' : ''}`;

export function dropEdit(date: string, editor: Editor = 'calendar') {
  try { sessionStorage.removeItem(storageKey(date, editor)); }
  catch { /* Nothing was kept without session storage. */ }
}

// Leaving the day, the view or the page unmounts an editor without closing it.
export function useKeepEdit(date: string, editor: Editor, edit: OpenEdit<DraftBlockInput | DialogInitial>) {
  const text = Object.keys(edit.values ?? {}).length > 0 ? JSON.stringify(edit) : null;
  useEffect(() => {
    if (!text) return dropEdit(date, editor);
    try { sessionStorage.setItem(storageKey(date, editor), text); }
    catch { /* The open editor still works if session storage is denied. */ }
  }, [date, editor, text]);
}

export function findEdit<Initial = DraftBlockInput>(date: string, blocks: Block[], editor: Editor = 'calendar'): OpenEdit<Initial> | null {
  try {
    const edit = JSON.parse(sessionStorage.getItem(storageKey(date, editor)) ?? 'null') as OpenEdit<Initial> | null;
    if (!edit) return null;
    return 'initial' in edit || blocks.some(block => block.id === edit.blockId) ? edit : null;
  } catch { return null; }
}
