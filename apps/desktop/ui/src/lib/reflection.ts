import type { IntentSnapshot, Project } from './api';
import { intervals, type Sample } from './recording';
import { parseTime } from './utils';

export function intentAt(history: IntentSnapshot[], at: number) {
  // History is in insertion order. Break ties in favor of the later insertion.
  let effective: IntentSnapshot | undefined;
  let latest = -Infinity;
  for (const snapshot of history) {
    const time = Date.parse(snapshot.recorded_at);
    if (time <= at && time >= latest) {
      effective = snapshot;
      latest = time;
    }
  }
  if (!effective) return;
  const local = new Date(at);
  const minute = local.getHours() * 60 + local.getMinutes();
  const active = effective.blocks.filter(block => {
    const start = parseTime(block.start);
    return block.status !== 'cancelled' && start <= minute && minute < start + block.duration;
  });
  if (active.length === 1 && active[0].project) return { snapshot: effective, block: active[0], project: active[0].project };
}

export function assess(rows: Sample[], history: IntentSnapshot[], catalog: Project[]) {
  const projects = new Map(catalog.map(project => [project.id, project]));
  const totals = { same: 0, different: 0, unresolved: 0 };
  const episodes: Array<{
    first: Sample; last: Sample; project: Project; intended: Project; label: string;
    revision: string; version: string; block: string; relation: 'same' | 'different';
  }> = [];
  for (const { start, end, duration, app } of intervals(rows)) {
    const project = start.project && projects.get(start.project);
    const before = intentAt(history, start.at);
    const after = intentAt(history, end.at - 1);
    if (!app || !project || end.project !== project.id || !before || !after ||
        before.snapshot.version !== after.snapshot.version || before.block.block_id !== after.block.block_id) {
      totals.unresolved += duration;
      continue;
    }
    const relation = project.id === before.project.id ? 'same' : 'different';
    totals[relation] += duration;
    const previous = episodes.at(-1);
    if (previous && previous.last.id === start.id && previous.version === before.snapshot.version &&
        previous.block === before.block.block_id && previous.project.id === project.id) {
      previous.last = end;
    } else {
      episodes.push({ first: start, last: end, project, intended: before.project, label: before.block.label,
        revision: before.snapshot.revision_id, version: before.snapshot.version, block: before.block.block_id, relation });
    }
  }
  return { totals, episodes };
}

type Episode = ReturnType<typeof assess>['episodes'][number];
export type Interpretation = 'project' | 'research' | 'unrelated' | 'unsure';

// A surface change may separate two pieces of the same activity. Preserve the
// gap and all underlying evidence, even where we group the pieces for display.
export function groupSessions(episodes: Episode[]) {
  const groups: { first: Episode; last: Episode; evidence: Episode[]; measured: number; gap:number }[] = [];
  let switches = 0;
  for (const piece of episodes) {
    const previous = groups.at(-1);
    const measured = piece.last.at - piece.first.at;
    const gap = previous && piece.first.at - previous.last.last.at;
    if (previous && gap !== undefined && gap >= 0 && gap <= 20000 &&
        previous.last.last.session === piece.first.session && previous.last.last.sequence + 1 === piece.first.sequence &&
        previous.last.version === piece.version && previous.last.block === piece.block) {
      if (previous.last.project.id === piece.project.id) {
        previous.last = piece;
        previous.measured += measured;
        previous.gap += gap;
        previous.evidence.push(piece);
        continue;
      }
      switches++;
    }
    groups.push({ first:piece, last:piece, evidence:[piece], measured, gap:0 });
  }
  return { groups, switches };
}
