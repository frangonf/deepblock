import type { Block } from '@/lib/api';
import { formatTime, parseTime } from '@/lib/utils';
import { freeSlots } from '@/lib/revision-proposal';

type Limits = { min_duration: number; max_duration: number };

// Offer a trailing, explicit clock range. Numbers in labels stay literal until accepted.
export function readRange(text: string, limits?: Limits) {
  const match = /^(.+?)\s+(\d{1,2})(?::([0-5]\d))?\s*[-–—]\s*(\d{1,2})(?::([0-5]\d))?$/.exec(text.trim());
  if (!match) return;
  const start = Number(match[2]) * 60 + Number(match[3] ?? 0);
  const end = Number(match[4]) * 60 + Number(match[5] ?? 0);
  const duration = end - start;
  if (
    end > 1440 ||
    duration < Math.max(15, limits?.min_duration ?? 15) ||
    duration > Math.min(480, limits?.max_duration ?? 480)
  )
    return;
  return { label: match[1].trim(), start: formatTime(start), duration: String(duration) };
}

export function suggestStart(
  blocks: Block[],
  duration: number,
  now: number | null,
  config?: { start_hour: number; end_hour: number; rounding_interval: number },
) {
  const step = Math.max(1, config?.rounding_interval ?? 15);
  const start = (config?.start_hour ?? 0) * 60;
  const end = (config?.end_hour ?? 24) * 60;
  const preferred = now ?? (start <= 540 && 540 + duration <= end ? 540 : start);
  const gaps = freeSlots(blocks, start, end);
  for (const from of now === null ? [preferred, start] : [preferred]) {
    for (const slot of gaps) {
      const first = parseTime(slot.start);
      const candidate = Math.ceil(Math.max(first, from) / step) * step;
      if (candidate + duration <= first + slot.duration) return formatTime(candidate);
    }
  }
  return '';
}
