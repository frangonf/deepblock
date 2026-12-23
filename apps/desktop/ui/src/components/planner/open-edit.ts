import { draftNamespace } from '@/lib/dataset';
import type { Block } from '@/lib/api';
import type { BlockFormValues } from './BlockFields';
import type { DraftBlockInput } from './calendarDraft';

// What was typed in the calendar's editor but not applied to the draft yet.
// Only touched fields are kept, so the rest follows the block as it is now.
export type OpenEdit = ({ blockId: string } | { initial: DraftBlockInput }) & {
  values?: Partial<BlockFormValues>;
};

const storageKey = (date: string) => `deepblock.planner-draft.edit.v1:${draftNamespace()}:${date}`;

export function keepEdit(date: string, edit: OpenEdit) {
  try { sessionStorage.setItem(storageKey(date), JSON.stringify(edit)); }
  catch { /* The open editor still works if session storage is denied. */ }
}

export function dropEdit(date: string) {
  try { sessionStorage.removeItem(storageKey(date)); }
  catch { /* Nothing was kept without session storage. */ }
}

export function findEdit(date: string, blocks: Block[]): OpenEdit | null {
  try {
    const edit = JSON.parse(sessionStorage.getItem(storageKey(date)) ?? 'null') as OpenEdit | null;
    if (!edit) return null;
    return 'initial' in edit || blocks.some(block => block.id === edit.blockId) ? edit : null;
  } catch { return null; }
}
