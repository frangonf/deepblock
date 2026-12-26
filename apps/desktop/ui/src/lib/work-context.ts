import type { Block, Project } from './api';
import type { Occurrence } from './calendar';
import { timeline, type Sample } from './recording';
import { formatTime, parseTime, shiftDate } from './utils';

type SavedBlock = Pick<Block, 'id' | 'start' | 'duration' | 'status' | 'label' | 'metadata'>;
type Entry = {
  source: 'plan' | 'event' | 'signal' | 'gap';
  start: number | null;
  duration: number;
  label: string;
  block?: string;
  project?: string;
  evidence?: { first: number; last: number; workspace: number | null };
};

export function blockKey(block: SavedBlock) {
  return JSON.stringify([block.id, block.start, block.duration]);
}

// Plans and calendar events use local wall time. The observation clock uses
// epoch milliseconds. Keep both sources separate, even at identical times.
export function workContext(
  date: string, blocks: SavedBlock[], selection: string, events: Occurrence[],
  samples: Sample[], projects: Project[],
) {
  const active = blocks.filter(b => b.status !== 'cancelled');
  const chosen = active.find(b => blockKey(b) === selection);
  if (selection && !chosen) return null;
  const from = chosen ? parseTime(chosen.start) : 0;
  const until = chosen ? from + chosen.duration : 1440;
  const overlaps = (start: number, duration: number) => start < until && start + duration > from;
  const entries: Entry[] = [];
  const references = new Set<string>();
  const meetings = new Set<string>();
  const names = new Map(projects.map(p => [p.id, p.name]));
  function projectName(id: unknown) {
    if (typeof id !== 'string' || !names.has(id)) return;
    references.add('[[project:' + id + ']]');
    return names.get(id);
  }

  for (const block of active) {
    const start = parseTime(block.start);
    if (!overlaps(start, block.duration)) continue;
    references.add('[[block:' + date + '/' + block.id + ']]');
    entries.push({ source: 'plan', block: block.id, label: block.label, start,
      duration: block.duration, project: projectName(block.metadata.project_id) });
  }
  for (const event of events) {
    const { start, label, duration } = event;
    if (event.date !== date || (start !== null && !overlaps(start, duration))) continue;
    if (start !== null && label) meetings.add('## ' + formatTime(start) + ' ' + label.replace(/[\r\n]/g, ' '));
    entries.push({ source: 'event', start, duration, label });
  }

  const midnight = new Date(date + 'T00:00:00').getTime();
  const tomorrow = new Date(shiftDate(date, 1) + 'T00:00:00').getTime();
  // Do not guess which occurrence of a repeated hour a wall-clock block meant.
  const clockChanged = tomorrow - midnight !== 86400000;
  if (!clockChanged) {
    for (const row of timeline(samples)) {
      const first = Math.max(row.start.at, midnight + from * 60000);
      const last = Math.min(row.end.at, midnight + until * 60000);
      if (first >= last) continue;
      entries.push({
        source: row.app ? 'signal' : 'gap', start: (first - midnight) / 60000,
        duration: (last - first) / 60000, label: row.app ?? '',
        project: row.app && row.start.project === row.end.project ? projectName(row.start.project) : undefined,
        evidence: { first: row.start.id, last: row.end.id, workspace: row.app ? row.start.workspace : null },
      });
    }
  }
  entries.sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
  return { entries, references, meetings, clockChanged };
}

// Journal inserts exact wiki links for blocks and projects. Calendar headings
// only match by time and title, so keep that weaker link visibly distinct.
export function linkedLines(content: string, references: Set<string>, meetings: Set<string>) {
  const hits: { line: number; text: string; meeting: boolean }[] = [];
  for (const [index, raw] of content.split(/\r?\n/).entries()) {
    const text = raw.trim();
    const meeting = meetings.has(text);
    const link = text.match(/\[\[(?:block|project):[^[\]]+\]\]/g)?.find(value => references.has(value));
    if (!meeting && !link) continue;
    const start = link ? Math.max(0, text.indexOf(link) - 80) : 0;
    const snippet = (start ? '…' : '') + text.slice(start, start + 240) + (text.length > start + 240 ? '…' : '');
    hits.push({ line: index + 1, text: snippet, meeting });
  }
  return hits;
}
