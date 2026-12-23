import { draftNamespace } from '@/lib/dataset';
import type { PlannerDraft } from './use-planner-draft';
import { replayOperations } from '@/components/planner/calendarDraft';

// Every checkpoint has a fresh key. Duplicating a tab or continuing a recovered
// draft never overwrites later work in another window.
const prefix = (date: string) => 'deepblock.recovery.v1:' + draftNamespace() + ':' + date + ':';

export function forgetCheckpoint(draft?: PlannerDraft) {
  if (draft?.recoveryKey?.startsWith(prefix(draft.date))) localStorage.removeItem(draft.recoveryKey);
}

export function checkpoint(draft: PlannerDraft) {
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
  const recoveryKey = prefix(draft.date) + Date.now() + '-' + id;
  // Do not store raw tracker evidence in browser recovery data. Replaying a
  // redacted base against an audited day requires an explicit conflict review.
  const snapshot = JSON.stringify({ ...draft, recoveryKey }, (key, value) => key === 'reality' ? null : value);
  localStorage.setItem(recoveryKey, snapshot);
  return { ...draft, recoveryKey };
}

export function findCheckpoint(date: string): PlannerDraft | null {
  const start = prefix(date);
  try {
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(start)).sort().reverse()) {
      try {
        const saved: PlannerDraft = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (saved?.date !== date || saved.recoveryKey !== key || !Array.isArray(saved.operations) ||
          !saved.operations.length || !Array.isArray(saved.baseRevision?.blocks) ||
          (saved.reason !== undefined && typeof saved.reason !== 'string') ||
          !saved.operations.every(op => ['create', 'update', 'delete'].includes(op.type))) continue;
        if (saved.submissions && !(Array.isArray(saved.submissions) && saved.submissions.every(sent =>
          typeof sent?.id === 'string' && Number.isInteger(sent.count)))) continue;
        const points = saved.undoPoints;
        if (points && (!Array.isArray(points) || !points.length || !points.every((offset, i) =>
          Number.isInteger(offset) && offset < saved.operations.length && (i === 0 ? !offset : offset > points[i - 1])))) continue;
        const replayed = replayOperations(saved.baseRevision.blocks, saved.operations);
        if (JSON.stringify(replayed) === JSON.stringify(saved.blocks)) return saved;
      } catch { /* Leave damaged entries untouched and try an earlier checkpoint. */ }
    }
  } catch { /* Storage may be disabled. A failed edit checkpoint warns the user. */ }
  return null;
}
