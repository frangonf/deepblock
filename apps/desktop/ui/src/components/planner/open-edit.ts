import { useEffect } from 'react';
import { draftNamespace } from '@/lib/dataset';
import { todayString } from '@/lib/utils';
import type { Block } from '@/lib/api';
import type { BlockFormInitialValues, BlockFormValues } from './BlockFields';
import type { DraftBlockInput } from './calendarDraft';

// What was typed in a block editor but not applied to the draft yet.
// Only touched fields are kept, so the rest follows the block as it is now.
export type OpenEdit<Initial = DraftBlockInput> = ({ blockId: string } | { initial: Initial }) & {
  values?: Partial<BlockFormValues>;
  // Everything the editor showed, for when its day ends and the block is out of reach.
  form?: BlockFormValues;
};
// The pop-up editor also adds planned tasks, whose links must survive.
export type DialogInitial = BlockFormInitialValues & Pick<DraftBlockInput, 'backlog_task_id' | 'project_id'>;

// The calendar's editor and the pop-up can each hold a block of the same day.
type Editor = 'calendar' | 'dialog';
const prefix = () => `deepblock.planner-draft.edit.v1:${draftNamespace()}:`;
const storageKey = (date: string, editor: Editor) =>
  `${prefix()}${date}${editor === 'dialog' ? ':dialog' : ''}`;

export function hasOpenEdit(date: string): boolean {
  try {
    return !!(sessionStorage.getItem(storageKey(date, 'calendar')) || sessionStorage.getItem(storageKey(date, 'dialog')));
  } catch { return false; }
}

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

// Past days are read-only, so an editor left open there cannot come back.
export function findEndedEdit() {
  try {
    const today = todayString();
    for (const key of Object.keys(sessionStorage).filter(name => name.startsWith(prefix())).sort().reverse()) {
      const [date, editor = 'calendar'] = key.slice(prefix().length).split(':') as [string, Editor?];
      if (date >= today) continue;
      const edit = JSON.parse(sessionStorage.getItem(key) ?? 'null') as OpenEdit<DialogInitial> | null;
      if (edit?.form) return { date, editor, form: edit.form, initial: 'initial' in edit ? edit.initial : undefined };
    }
  } catch { /* Nothing was kept without session storage. */ }
  return null;
}

// Hand the text to today's pop-up as a new block, unless that already holds one.
export function continueToday(ended: NonNullable<ReturnType<typeof findEndedEdit>>, start: string) {
  const { label, nextAction, contentPath, duration, type } = ended.form;
  const key = storageKey(todayString(), 'dialog');
  const edit: OpenEdit<DialogInitial> = {
    initial: { start, duration, type, backlog_task_id: ended.initial?.backlog_task_id, project_id: ended.initial?.project_id },
    values: { label, nextAction, contentPath },
  };
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, JSON.stringify(edit));
    dropEdit(ended.date, ended.editor);
  } catch { /* The text stays where it is. */ }
}
