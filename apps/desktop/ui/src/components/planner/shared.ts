import { translate } from '@/i18n';
import type { Block, BlockType, RevisionCopyMode } from '@/lib/api';
import type { BlockStatus } from '@/lib/api';
import { formatTime, parseTime } from '@/lib/utils';

export const typeOptions: BlockType[] = ['focus', 'shallow', 'urgent', 'break'];
export const statusOptions: BlockStatus[] = ['proposed', 'confirmed', 'cancelled', 'done'];
export const copyModeOptions: RevisionCopyMode[] = ['all', 'from_now', 'empty'];
export function copyModeLabels(): Record<RevisionCopyMode, string> {
  return {
    all: translate('planner.allBlocks'),
    from_now: translate('planner.blocksFromNowOn'),
    empty: translate('planner.noBlocks'),
  };
}

export function labelTone(type: BlockType) {
  return `block-type block-type--${type}`;
}

export function dropZoneTone(active: boolean) {
  return active
    ? 'border-accent/70 bg-accent/15'
    : 'border-transparent bg-transparent hover:border-line hover:bg-raised';
}

export function startTimeForDrop(blocks: Block[], draggedBlockId: string, dropIndex: number) {
  const index = blocks.findIndex(block => block.id === draggedBlockId);
  if (index < 0) return null;
  const dragged = blocks[index];
  // The drop zones refer to the displayed rows, including the dragged row.
  if (dropIndex === index || dropIndex === index + 1) return dragged.start;
  if (dropIndex < blocks.length) return blocks[dropIndex].start;

  const last = blocks[blocks.length - 1];
  const start = parseTime(last.start) + last.duration;
  return start + dragged.duration <= 1440 ? formatTime(start) : null;
}

