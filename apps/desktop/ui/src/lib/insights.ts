import type { Block } from './api';

type Entry = Pick<Block,'id'|'start'|'status'|'duration'|'type'|'actual_duration'|'metadata'>;
type Day = {revisions:{blocks:Entry[]}[]};

export function insights(days:Day[]) {
  const groups = new Map<string,{minutes:number;reports:number[]}>();
  const allocation = new Map<string,number>();
  let moved = 0;
  let dropped = 0;
  let planned = 0;
  let daysPlanned = 0;
  let longest = 0;
  for (const {revisions} of days) {
    const current = revisions.at(-1)?.blocks.filter(b=>b.status!=='cancelled') ?? [];
    if (current.length) daysPlanned++;
    const active = new Map(current.map(b=>[b.id,b]));
    for (const original of revisions[0]?.blocks ?? []) {
      if (original.status==='cancelled') continue;
      const latest=active.get(original.id);
      if (!latest) dropped++;
      else if (latest.start!==original.start) moved++;
    }
    for (const block of current) {
      planned+=block.duration;
      const project=typeof block.metadata.project_id==='string' ? block.metadata.project_id : '';
      allocation.set(project,(allocation.get(project)??0)+block.duration);
      if (block.type==='focus') longest=Math.max(longest,block.duration);
      const group=groups.get(block.type)??{minutes:0,reports:[] as number[]};
      group.minutes+=block.duration;
      if (block.actual_duration!=null && block.duration>0) group.reports.push(block.actual_duration/block.duration);
      groups.set(block.type,group);
    }
  }
  const categories=Array.from(groups,([type,{minutes,reports}])=>{
    reports.sort((a,b)=>a-b);
    const mid=Math.floor(reports.length/2);
    const factor=reports.length<3?null:reports.length%2?reports[mid]:(reports[mid-1]+reports[mid])/2;
    return {type,minutes,count:reports.length,factor};
  });
  return {categories,moved,dropped,planned,daysPlanned,longest,allocation:[...allocation]};
}
