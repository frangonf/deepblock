import { translate } from '@/i18n';
import type { Block, BlockStatus, BlockType } from '@/lib/api';
import { formatTime, parseTime } from '@/lib/utils';

export const DRAFT_BLOCK_PREFIX = 'draft-';

export type DraftBlockInput = {
  label: string;
  start: string;
  duration: number;
  type: BlockType;
  status?: BlockStatus;
  focus_rating?: number | null;
  next_action?: string | null;
  content_path?: string | null;
  backlog_task_id?: string;
  project_id?: string;
  fixed_time?: boolean;
};

export type DraftOperation =
  | { type: 'create'; block: Block }
  | { type: 'update'; blockId: string; payload: Record<string, unknown> }
  | { type: 'delete'; blockId: string };

export function cloneBlock(block: Block): Block {
  return structuredClone(block);
}

export function cloneBlocks(blocks: Block[]): Block[] {
  return blocks.map(cloneBlock);
}

export function createDraftId() {
  // randomUUID is secure-context-only; getRandomValues also works on HTTP LAN.
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
}

export function createDraftBlock(input: DraftBlockInput): Block {
  return {
    id: `${DRAFT_BLOCK_PREFIX}${createDraftId()}`,
    label: input.label,
    start: input.start,
    duration: input.duration,
    type: input.type,
    status: input.status ?? 'proposed',
    created_at: new Date().toISOString(),
    metadata: {
      ...(input.fixed_time !== undefined ? {fixed_time: input.fixed_time} : {}),
      ...(input.backlog_task_id ? { backlog_task_id: input.backlog_task_id } : {}),
      ...(input.project_id ? { project_id: input.project_id } : {}),
    },
    content_path: input.content_path ?? null,
    focus_rating: input.focus_rating ?? null,
    actual_duration: null,
    next_action: input.next_action ?? null,
    artifacts: [],
    reality: null,
  };
}

// Rust strings compare Unicode code points, not locale-dependent collation
// or JavaScript's UTF-16 ordering (which differs for supplementary characters).
function compareLabels(left: string, right: string) {
  const a = Array.from(left);
  const b = Array.from(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const difference = a[index].codePointAt(0)! - b[index].codePointAt(0)!;
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

export function normalizeDraftBlocks(blocks: Block[]) {
  return [...blocks].sort((left, right) => {
    const startDifference = parseTime(left.start) - parseTime(right.start);
    if (startDifference !== 0) {
      return startDifference;
    }
    return compareLabels(left.label, right.label);
  });
}

function coerceNullableString(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return String(value);
}

function coerceNullableNumber(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
}

// Scheduling policy belongs to the interactive planner. Reject unsafe edits before
// recording their operations so the server always replays the original algorithm.
// Keep isFixed in step with Block::is_fixed on the server.
export function isFixed(block: Pick<Block, 'metadata' | 'status'>) {
  if (block.status === 'cancelled') return false;
  return typeof block.metadata.fixed_time === 'boolean' ? block.metadata.fixed_time : block.status === 'confirmed';
}

export function collisions(blocks: Block[], start: number, duration: number, except?: string) {
  return blocks.filter(block => block.id !== except && block.status !== 'cancelled' &&
    parseTime(block.start) < start + duration && start < parseTime(block.start) + block.duration);
}

function fixedTimeError(block: Block) {
  return new Error(translate('guard.blocked', {label:block.label, start:block.start}));
}

function displaceOverlappingBlocks(blocks: Block[], movedBlockId: string) {
  const normalized = normalizeDraftBlocks(blocks);
  const movedIndex = normalized.findIndex((block) => block.id === movedBlockId);

  if (movedIndex < 0) {
    return normalized;
  }

  const movedBlock = normalized[movedIndex];
  if (movedBlock.status === 'cancelled') return normalized;
  const movedStart = parseTime(movedBlock.start);
  let currentEnd = movedStart + movedBlock.duration;

  for (const block of normalized) {
    if (block.id === movedBlockId || block.status === 'cancelled') {
      continue;
    }

    const blockStart = parseTime(block.start);
    const blockEnd = blockStart + block.duration;

    if (blockStart < currentEnd && blockEnd > movedStart) {
      if (currentEnd + block.duration > 1440) {
        throw new Error(translate('planner.displacementOverflow', { label: block.label }));
      }
      if (isFixed(block)) throw fixedTimeError(block);
      block.start = formatTime(currentEnd);
      currentEnd += block.duration;
    }
  }

  return normalizeDraftBlocks(normalized);
}

function validateSchedule(block: Block) {
  const start = parseTime(block.start);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(block.start) || !Number.isInteger(block.duration) || block.duration < 1 || block.duration > 480 || start < 0 || start >= 1440) {
    throw new Error(translate('planner.useAValidStartTimeAnd'));
  }
  if (start + block.duration > 1440) throw new Error(translate('planner.blockWouldEndAfter2400', { label: block.label }));
}

export function applyDraftCreate(blocks: Block[], block: Block) {
  return insertIntoDraft(cloneBlocks(blocks), block);
}

function insertIntoDraft(blocks: Block[], block: Block) {
  validateSchedule(block);
  if (block.status !== 'cancelled') {
    const fixed = collisions(blocks, parseTime(block.start), block.duration).find(other=>isFixed(other) || isFixed(block));
    if (fixed) throw fixedTimeError(isFixed(fixed) ? fixed : block);
  }
  return normalizeDraftBlocks([...blocks, cloneBlock(block)]);
}

export function applyDraftDelete(blocks: Block[], blockId: string) {
  return blocks.filter((block) => block.id !== blockId).map(cloneBlock);
}

export function applyDraftUpdate(blocks: Block[], blockId: string, payload: Record<string, unknown>) {
  return updateInDraft(cloneBlocks(blocks), blockId, payload);
}

// Only mutate a private working copy. A replay may contain many operations,
// so clone the saved blocks once for the whole batch and isolate additions too.
export function replayOperations(base: Block[], operations: DraftOperation[]) {
  let blocks = cloneBlocks(base);
  for (const operation of operations) {
    if (operation.type === 'create') {
      blocks = insertIntoDraft(blocks, operation.block);
      continue;
    }
    const index = blocks.findIndex(block => block.id === operation.blockId);
    if (index < 0) throw new Error(translate('use-planner-draft.removedBlock'));
    if (operation.type === 'delete') blocks.splice(index, 1);
    else blocks = updateInDraft(blocks, operation.blockId, operation.payload);
  }
  return blocks;
}

function updateInDraft(nextBlocks: Block[], blockId: string, payload: Record<string, unknown>) {
  const target = nextBlocks.find((block) => block.id === blockId);

  if (!target) {
    return nextBlocks;
  }

  const wasFixed = isFixed(target);
  const previousStart = target.start;
  const previousDuration = target.duration;

  if (typeof payload.fixed_time === 'boolean') target.metadata.fixed_time = payload.fixed_time;
  if (payload.label !== undefined) target.label = String(payload.label);
  if (payload.start !== undefined) target.start = String(payload.start);
  if (payload.duration !== undefined) target.duration = Number(payload.duration);
  if (payload.type !== undefined) target.type = payload.type as BlockType;
  if (payload.status !== undefined) target.status = payload.status as BlockStatus;

  const focusRating = coerceNullableNumber(payload.focus_rating);
  if (focusRating !== undefined) {
    target.focus_rating = focusRating;
  }

  const nextAction = coerceNullableString(payload.next_action);
  if (nextAction !== undefined) {
    target.next_action = nextAction;
  }

  const contentPath = coerceNullableString(payload.content_path);
  if (contentPath !== undefined) {
    target.content_path = contentPath;
  }

  for (const key of ['project_id', 'goal_id']) {
    if (payload[key] !== undefined) {
      if (payload[key] === null) delete target.metadata[key];
      else target.metadata[key] = String(payload[key]);
    }
  }
  validateSchedule(target);
  if (target.start !== previousStart || target.duration !== previousDuration) {
    if (wasFixed && isFixed(target)) throw fixedTimeError({...target,start:previousStart});
    return displaceOverlappingBlocks(nextBlocks, blockId);
  }

  return normalizeDraftBlocks(nextBlocks);
}
