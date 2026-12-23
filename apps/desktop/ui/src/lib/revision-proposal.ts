type Commitment = { id:string; start:string; duration:number; label:string; status:string };
const minutes = (clock:string) => Number(clock.slice(0,2))*60 + Number(clock.slice(3));
const clock = (at:number) => String(Math.floor(at/60)).padStart(2,'0') + ':' + String(at%60).padStart(2,'0');

export function shiftProposal(blocks:Commitment[], movable:string[], delay:number) {
  if (!Number.isInteger(delay) || delay < 1 || delay > 1439 || !movable.length) return null;
  const live = blocks.filter(b=>b.status!=='cancelled').sort((a,b)=>a.start.localeCompare(b.start));
  const selected = live.filter(b=>movable.includes(b.id) && ['confirmed','proposed'].includes(b.status));
  if (selected.length!==movable.length) return null;
  const fixed = live.filter(b=>!movable.includes(b.id));
  const result: { id:string; label:string; before:string; start:string }[] = [];
  let cursor = 0;
  for (const b of selected) {
    let next = Math.max(cursor,minutes(b.start)+delay);
    for (const other of fixed) {
      const start = minutes(other.start);
      if (next < start+other.duration && next+b.duration > start) next = start+other.duration;
    }
    cursor = next+b.duration;
    if (cursor>1440) return null;
    result.push({id:b.id,label:b.label,before:b.start,start:clock(next)});
  }
  return result;
}

export function freeSlots(blocks:Commitment[], start:number, stop:number) {
  const slots = [];
  for (const b of blocks.filter(b=>b.status!=='cancelled').sort((a,b)=>a.start.localeCompare(b.start))) {
    const next = Math.min(stop,minutes(b.start));
    if (next>start) slots.push({start:clock(start),duration:next-start});
    start = Math.max(start,minutes(b.start)+b.duration);
  }
  if (start<stop) slots.push({start:clock(start),duration:stop-start});
  return slots;
}
