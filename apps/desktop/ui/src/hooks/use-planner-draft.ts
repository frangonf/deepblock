import { hasOpenEdit } from '@/components/planner/open-edit';
import { checkpoint, findCheckpoint, forgetCheckpoint } from './draft-recovery';
import { translate } from '@/i18n';
import { draftNamespace, setFormDirty } from '@/lib/dataset';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Block, DayPlan, Revision } from '@/lib/api';
import {
  applyDraftCreate, applyDraftDelete, applyDraftUpdate, cloneBlocks, createDraftBlock, createDraftId, replayOperations,
  type DraftBlockInput, type DraftOperation,
} from '@/components/planner/calendarDraft';

const storageKey = () => `deepblock.planner-draft.v2:${draftNamespace()}`;
const completedEvent = 'deepblock:planner-draft-completed';
export type PlannerDraft = { recoveryKey?: string; date: string; baseRevision: Revision; blocks: Block[]; operations: DraftOperation[]; undoPoints?: number[]; reason?: string;
  // Attempts to save this draft, and how many of its operations each one sent.
  submissions?: { id: string; count: number }[] };
export type RebasePreview =
  | { kind: 'matching' | 'changes'; blocks: Block[] }
  | { kind: 'blocked'; message: string };

const noLog: DayPlan['change_log'] = [];

// What the saved plan still lacks. A save can land even though its reply was
// lost. Its log entries follow the order of the operations it sent.
function unsavedPart(draft: PlannerDraft, log: DayPlan['change_log']): Pick<PlannerDraft, 'operations' | 'undoPoints'> {
  for (const { id, count } of draft.submissions ?? []) {
    const entries = log.filter(entry => entry.details?.submission_id === id);
    if (!entries.length) continue;
    const ids = new Map(draft.operations.slice(0, count).flatMap((operation, index) =>
      operation.type === 'create' && entries[index] ? [[operation.block.id, entries[index].block_id] as const] : []));
    return {
      operations: draft.operations.slice(count).map(operation => operation.type === 'create' ? operation
        : { ...operation, blockId: ids.get(operation.blockId) ?? operation.blockId }),
      undoPoints: draft.undoPoints?.filter(offset => offset >= count).map(offset => offset - count),
    };
  }
  return draft;
}

export function hasPendingPlan(date: string): boolean {
  return !!(findCheckpoint(date) || hasOpenEdit(date) || loadDrafts()[date]?.operations.length);
}

function loadDrafts(): Record<string, PlannerDraft> {
  try {
    const raw = sessionStorage.getItem(storageKey());
    if (!raw) return {};
    const drafts = JSON.parse(raw) as Record<string, PlannerDraft>;
    return Object.values(drafts).every((draft) => typeof draft?.date === 'string' && Array.isArray(draft.blocks)
      && Array.isArray(draft.operations) && Array.isArray(draft.baseRevision?.blocks)) ? drafts : {};
  } catch { return {}; }
}

function newDraft(date: string, revision: Revision): PlannerDraft {
  return { date, baseRevision: { ...revision, blocks: cloneBlocks(revision.blocks) }, blocks: cloneBlocks(revision.blocks), operations: [] };
}

const sentWithin = (submissions: PlannerDraft['submissions'], end: number) =>
  submissions?.map(({ id, count }) => ({ id, count: Math.min(count, end) }));

export function usePlannerDraft(date: string, revision: Revision | null, committing: boolean, log = noLog) {
  const [drafts, setDrafts] = useState<Record<string, PlannerDraft>>(loadDrafts);
  const latestDrafts = useRef(drafts);
  const [recoveryError, setRecoveryError] = useState(false);
  const [version, refreshRecovery] = useState(0);
  useEffect(() => {
    const refresh = () => refreshRecovery(n => n + 1);
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  // One original operation log per day suffices for repeated undo and redo.
  const [redoLogs, setRedoLogs] = useState<Record<string, PlannerDraft>>({});
  const clearRedo = useCallback((day: string) => {
    setRedoLogs(previous => {
      if (!previous[day]) return previous;
      const next = { ...previous };
      delete next[day];
      return next;
    });
  }, []);
  // Validate before queueing a render so the UI can catch rejected gestures.
  // Also keep consecutive edits within one event in order.
  const updateDrafts = useCallback((update: (previous: Record<string, PlannerDraft>) => Record<string, PlannerDraft>) => {
    const previous = latestDrafts.current;
    const next = update(previous);
    if (previous === next) return false;
    let persisted = true;
    try {
      for (const day of new Set([...Object.keys(previous), ...Object.keys(next)])) {
        if (previous[day] === next[day]) continue;
        // Write the replacement first. If quota is exhausted the last good
        // checkpoint and the new in-memory draft both survive.
        if (next[day]) next[day] = checkpoint(next[day]);
        forgetCheckpoint(previous[day]);
      }
      setRecoveryError(false);
    } catch { persisted = false; setRecoveryError(true); }
    latestDrafts.current = next;
    setDrafts(next);
    return persisted;
  }, []);
  const current = drafts[date] ?? null;
  const dirty = Boolean(current?.operations.length);
  const unsaved = useMemo(() => current && unsavedPart(current, log), [current, log]);
  const landed = dirty && !unsaved?.operations.length;
  const recovery = useMemo(() => {
    void version;
    return dirty ? null : findCheckpoint(date);
  }, [date, dirty, version]);
  const recover = useCallback(() => {
    if (!recovery || !revision || committing || latestDrafts.current[date]) return;
    if (findCheckpoint(date)?.recoveryKey !== recovery.recoveryKey) {
      refreshRecovery(n => n + 1);
      return;
    }
    clearRedo(date);
    if (updateDrafts(previous => ({ ...previous, [date]: recovery }))) {
      try { forgetCheckpoint(recovery); } catch { setRecoveryError(true); }
    }
  }, [clearRedo, committing, date, recovery, revision, updateDrafts]);
  const dismissRecovery = () => {
    try { forgetCheckpoint(recovery ?? undefined); } catch { setRecoveryError(true); }
    refreshRecovery(n => n + 1);
  };
  const base = current?.baseRevision;
  const original = redoLogs[date];
  const comparing = dirty || Boolean(original);
  const revisionJson = useMemo(() => comparing ? JSON.stringify(revision) : null, [comparing, revision]);
  const conflict = useMemo(() => dirty && JSON.stringify(base) !== revisionJson, [dirty, base, revisionJson]);
  // Review and Apply must use the same remaining edits, including any remapped
  // block IDs from a partially acknowledged draft. A match is not a receipt.
  const rebasePreview = useMemo<RebasePreview | null>(() => {
    if (!conflict || !revision || !unsaved?.operations.length) return null;
    try {
      const blocks = replayOperations(revision.blocks, unsaved.operations);
      const matching = JSON.stringify(blocks) === JSON.stringify(revision.blocks);
      return { kind: matching ? 'matching' : 'changes', blocks };
    } catch (error) {
      return { kind: 'blocked', message: error instanceof Error ? error.message : translate('planner.rebaseFailed') };
    }
  }, [conflict, revision, unsaved]);
  const draftBlocks = current?.blocks;
  const blocks = useMemo(() => draftBlocks ?? cloneBlocks(revision?.blocks ?? []), [draftBlocks, revision]);
  const changeCount = useMemo(() => {
    if (!base || !draftBlocks) return 0;
    const remaining = new Map(base.blocks.map(block => [block.id, block]));
    let changed = 0;
    for (const block of draftBlocks) {
      const prior = remaining.get(block.id);
      if (!prior || JSON.stringify(prior) !== JSON.stringify(block)) changed++;
      remaining.delete(block.id);
    }
    return changed + remaining.size;
  }, [base, draftBlocks]);
  const hasUnsavedDrafts = Object.values(drafts).some((draft) => draft.operations.length > 0);

  useEffect(() => { setFormDirty('planner', hasUnsavedDrafts); return () => setFormDirty('planner', false); }, [hasUnsavedDrafts]);
  useEffect(() => {
    try {
      if (hasUnsavedDrafts) sessionStorage.setItem(storageKey(), JSON.stringify(drafts));
      else sessionStorage.removeItem(storageKey());
    } catch { /* Editing still works if the runtime denies session storage. */ }
  }, [drafts, hasUnsavedDrafts]);

  useEffect(() => {
    const completed = (event: Event) => {
      const completedDate = (event as CustomEvent<string>).detail;
      clearRedo(completedDate);
      updateDrafts((previous) => {
        const remaining = { ...previous };
        delete remaining[completedDate];
        return remaining;
      });
    };
    window.addEventListener(completedEvent, completed);
    return () => window.removeEventListener(completedEvent, completed);
  }, [updateDrafts, clearRedo]);

  useEffect(() => {
    if (!hasUnsavedDrafts) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedDrafts]);

  const change = useCallback((update: (draft: PlannerDraft) => PlannerDraft, undoing = false) => {
    if (!revision || committing) return;
    updateDrafts((previous) => {
      const before = previous[date] ?? newDraft(date, revision);
      const next = update(before);
      if (!undoing && next.operations.length > before.operations.length) clearRedo(date);
      if (JSON.stringify(next.blocks) === JSON.stringify(next.baseRevision.blocks)) {
        const remaining = { ...previous };
        delete remaining[date];
        return remaining;
      }
      const offset = before.operations.length;
      if (next.operations.length > offset) {
        // Drafts retained by earlier builds used one action per operation.
        const undoPoints = before.undoPoints ?? before.operations.map((_, index) => index);
        return { ...previous, [date]: { ...next, undoPoints: [...undoPoints, offset] } };
      }
      return { ...previous, [date]: next };
    });
  }, [committing, date, revision, updateDrafts, clearRedo]);

  const create = useCallback((input: DraftBlockInput) => {
    const block = createDraftBlock(input);
    change((draft) => ({ ...draft, blocks: applyDraftCreate(draft.blocks, block), operations: [...draft.operations, { type: 'create', block }] }));
    return block;
  }, [change]);

  const addTemplate = useCallback((inputs: DraftBlockInput[]) => {
    const additions = inputs.map(createDraftBlock);
    change(draft => {
      const operations = additions.map(block => ({ type: 'create' as const, block }));
      const blocks = replayOperations(draft.blocks, operations);
      return { ...draft, blocks, operations: [...draft.operations, ...operations] };
    });
  }, [change]);

  const updateMany = useCallback((updates: Array<{ blockId: string; payload: Record<string, unknown> }>) => {
    change((draft) => {
      for (const { blockId, payload } of updates) {
        const before = draft.blocks.find((block) => block.id === blockId);
        if (!before) throw new Error(translate('use-planner-draft.blockGone'));
        // Rebase only intentional form changes, not unrelated remote feedback.
        const changes = Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
          JSON.stringify(key === 'project_id' || key === 'goal_id' || key === 'fixed_time' ? before.metadata[key] ?? null : before[key as keyof Block]) !== JSON.stringify(value)));
        if (Object.keys(changes).length === 0) continue;
        draft = { ...draft, blocks: applyDraftUpdate(draft.blocks, blockId, changes), operations: [...draft.operations, { type: 'update', blockId, payload: changes }] };
      }
      return draft;
    });
  }, [change]);
  const update = useCallback((blockId: string, payload: Record<string, unknown>) => updateMany([{ blockId, payload }]), [updateMany]);

  const remove = useCallback((blockId: string) => {
    change((draft) => ({ ...draft, blocks: applyDraftDelete(draft.blocks, blockId), operations: [...draft.operations, { type: 'delete', blockId }] }));
  }, [change]);

  const rebase = useCallback(() => {
    if (!revision || !current || !unsaved || committing || !rebasePreview) return;
    if (rebasePreview.kind === 'blocked') throw new Error(rebasePreview.message);
    // A matching edit can still have a unique draft reason. Only discard it explicitly.
    if (rebasePreview.kind === 'matching') return;
    clearRedo(date);
    updateDrafts(previous => ({
      ...previous,
      [date]: {
        ...current, ...unsaved, submissions: undefined, blocks: rebasePreview.blocks,
        baseRevision: { ...revision, blocks: cloneBlocks(revision.blocks) },
      },
    }));
  }, [committing, current, date, revision, unsaved, rebasePreview, updateDrafts, clearRedo]);

  // Record the attempt before sending it, so it survives a lost reply or a closed tab.
  const submit = useCallback(() => {
    const id = createDraftId();
    updateDrafts((previous) => {
      const draft = previous[date];
      return draft ? { ...previous, [date]: { ...draft, submissions: [...draft.submissions ?? [], { id, count: draft.operations.length }] } } : previous;
    });
    return id;
  }, [date, updateDrafts]);

  const undo = useCallback(() => {
    if (!latestDrafts.current[date]?.operations.length) return;
    change((draft) => {
      setRedoLogs(previous => previous[date] ? previous : { ...previous, [date]: draft });
      const offset = draft.undoPoints?.at(-1) ?? draft.operations.length - 1;
      const operations = draft.operations.slice(0, offset);
      return { ...draft, operations, undoPoints: draft.undoPoints?.slice(0, -1), submissions: sentWithin(draft.submissions, offset), blocks: replayOperations(draft.baseRevision.blocks, operations) };
    }, true);
  }, [change, date]);

  const canRedo = useMemo(() => !!original && !conflict && JSON.stringify(original.baseRevision) === revisionJson,
    [original, conflict, revisionJson]);
  const redo = useCallback(() => {
    if (!canRedo) return;
    change(draft => {
      const points = original.undoPoints ?? original.operations.map((_, index) => index);
      const end = points.find(offset => offset > draft.operations.length) ?? original.operations.length;
      const operations = original.operations.slice(0, end);
      if (end === original.operations.length) clearRedo(date);
      return {
        ...draft, reason: draft.reason ?? original.reason, operations,
        undoPoints: points.filter(offset => offset < end),
        submissions: [...sentWithin(original.submissions, end) ?? [],
          ...draft.submissions?.filter(({ id }) => !original.submissions?.some(sent => sent.id === id)) ?? []],
        blocks: replayOperations(draft.blocks, operations.slice(draft.operations.length)),
      };
    }, true);
  }, [canRedo, change, clearRedo, date, original]);

  const setReason = useCallback((reason: string) => {
    if (committing) return;
    updateDrafts((previous) => previous[date] ? { ...previous, [date]: { ...previous[date], reason } } : previous);
  }, [committing, date, updateDrafts]);

  const complete = useCallback(() => {
    // Mutation callbacks can finish after this hook unmounts. Clear the
    // persisted day immediately, and notify any newly mounted planner.
    try { forgetCheckpoint(latestDrafts.current[date]); } catch { setRecoveryError(true); }
    try {
      const remaining = loadDrafts();
      delete remaining[date];
      if (Object.keys(remaining).length) sessionStorage.setItem(storageKey(), JSON.stringify(remaining));
      else sessionStorage.removeItem(storageKey());
    } catch { /* In-memory completion remains available without storage. */ }
    window.dispatchEvent(new CustomEvent(completedEvent, { detail: date }));
  }, [date]);
  const openAlternative = useCallback((saved: PlannerDraft) => {
    if (committing || !revision || date !== saved.date ||
      JSON.stringify(saved.baseRevision) !== JSON.stringify(revision)) {
      throw new Error(translate('alternatives.stale'));
    }
    const blocks = replayOperations(revision.blocks, saved.operations);
    if (JSON.stringify(blocks) !== JSON.stringify(saved.blocks)) {
      throw new Error(translate('alternatives.invalid'));
    }
    const next = { ...latestDrafts.current, [date]: { ...structuredClone(saved), blocks } };
    // Persist before switching. A storage failure must leave the working draft intact.
    try { sessionStorage.setItem(storageKey(), JSON.stringify(next)); }
    catch { throw new Error(translate('alternatives.storage')); }
    clearRedo(date);
    updateDrafts(() => next);
  }, [committing, date, revision, clearRedo, updateDrafts]);

  const discard = useCallback(() => { if (!committing) complete(); }, [committing, complete]);
  // Checkpoint identity is storage metadata. Named alternatives compare
  // the actual draft, independent of how often it has been checkpointed.
  const working = useMemo(() => {
    if (!current) return null;
    const value = { ...current };
    delete value.recoveryKey;
    delete value.submissions;
    return value;
  }, [current]);
  return { draftDates: Object.keys(drafts), recovery, recoveryError, recover, dismissRecovery, current: working, openAlternative, blocks, changeCount, reason: current?.reason ?? '', setReason, operations: current?.operations ?? [], baseRevision: current?.baseRevision ?? null, dirty, conflict, rebasePreview, create, update, updateMany, remove, rebase, submit, landed, undo, canRedo, redo, addTemplate, discard, complete };
}
