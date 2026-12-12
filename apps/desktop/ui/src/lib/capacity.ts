import { parseTime } from './utils';
import type { Occurrence } from './calendar';

type Slot = { start: number; duration: number };
export function availability(blocks: {start:string; duration:number}[], events: Occurrence[], from: number, until: number) {
  const busy = [
    ...blocks.map(b => ({ start: parseTime(b.start), duration: b.duration })),
    ...events.map(e => e.start === null ? {start:0,duration:1440} : {start:e.start,duration:e.duration}),
  ].sort((a,b) => a.start-b.start);
  const gaps: Slot[] = [];
  let cursor = from;
  let end = 0;
  let conflict = false;
  for (const slot of busy) {
    if (slot.start < end) conflict = true;
    end = Math.max(end, slot.start + slot.duration);
    const stop = Math.min(slot.start, until);
    if (stop > cursor) gaps.push({ start: cursor, duration: stop - cursor });
    cursor = Math.max(cursor, end);
  }
  if (cursor < until) gaps.push({start:cursor,duration:until-cursor});
  return { conflict, gaps, minutes:gaps.reduce((sum,g) => sum + g.duration,0) };
}
