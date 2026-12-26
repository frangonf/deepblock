import { expect, it } from 'vitest';
import type { Sample } from './recording';
import { blockKey, linkedLines, workContext } from './work-context';

const date = '2092-01-08';
const block = {
  id: 'm', label: 'Outline', start: '09:00', duration: 30,
  metadata: { project_id: 'p' }, status: 'proposed' as const,
};
const slot = blockKey(block);
const project = { id: 'p', name: 'Documentation', ownership: 'personal' as const };
const meeting = { date, label: 'Design review', start: 540, duration: 15 };
const start = new Date(date + 'T09:00:00').getTime();
function sample(i: number, app: string | null, patch: Partial<Sample> = {}): Sample {
  return {
    id: i + 1, elapsed: i * 15000, at: start + i * 15000, sequence: i, session: 'one',
    app, workspace: 0, mapped_at: null, project: 'p', ...patch,
  };
}

it('keeps foreground aliases, saved plans and meetings distinct, including switches and gaps', () => {
  const sources = ['git', 'tmux', 'nvim'].flatMap(source => Array(2).fill('kitty · ' + source + ' · pane · docs'));
  const samples = sources.map((app, i) => sample(i, app));
  const result = workContext(date, [block], slot, [meeting], samples, [project])!;
  expect(result.entries.map(row => row.source)).toEqual(['plan', 'event', 'signal', 'gap', 'signal', 'gap', 'signal']);
  const stable = result.entries.filter(row => row.source === 'signal');
  expect(stable.map(row => row.label)).toEqual([sources[0], sources[2], sources[4]]);
  expect(stable[0]).toMatchObject({ duration: .25, evidence: { first: 1, last: 2, workspace: 0 }, project: project.name });
  expect(result.entries.filter(row => row.source === 'gap').every(row => !row.project && !row.label)).toBe(true);
});

it('limits evidence to the selected block without extrapolating or linking an unknown project', () => {
  const samples = [sample(0, 'Terminal', { at: start - 5000 }), sample(1, 'Terminal', { at: start + 10000 }),
    sample(2, 'Terminal', { at: start + 3600000, session: 'other' })];
  const result = workContext(date, [block], slot, [], samples, [])!;
  expect(result.entries.map(row => row.source)).toEqual(['plan', 'signal', 'gap']);
  expect(result.entries[1].start).toBe(540);
  expect(result.entries[1].duration).toBeCloseTo(10 / 60);
  expect(result.entries[2].duration).toBeCloseTo(30 - 10 / 60);
  expect(result.references).toEqual(new Set(['[[block:' + date + '/m]]']));
  expect(workContext(date, [], '', [], [sample(0, 'Editor')], [])?.entries).toEqual([]);
});

it('keeps all-day and overlapping events and excludes cancelled, adjacent or stale blocks', () => {
  const others = [{ ...block, id: 'late', start: '09:30' }, { ...block, id: 'cancel', status: 'cancelled' as const }];
  const events = [
    { ...meeting, start: 525 }, { ...meeting, start: 570 }, { ...meeting, start: 530 },
    { ...meeting, date: '2092-01-09' }, { ...meeting, start: null, duration: 1440, label: 'All day' },
  ];
  const result = workContext(date, [block, ...others], slot, events, [], [])!;
  expect(result.entries.map(row => row.start)).toEqual([null, 530, 540]);
  expect(result.meetings).toEqual(new Set(['## 08:50 Design review']));
  expect(workContext(date, [{ ...block, duration: 45 }], slot, [], [], [])).toBeNull();
  expect(workContext(date, others, slot, [], [], [])).toBeNull();
});

it('links only the exact dated block, project and timed meeting heading without disclosing nearby text', () => {
  const { references, meetings } = workContext(date, [block], slot, [meeting], [], [project])!;
  const source = [
    'Unrelated', '## 09:00 Design review', 'Meeting details', '## 10:00 Design review',
    '## Outline [[block:2092-01-08/m]]', '[[block:2092-01-09/m]]', '[[project:p2]]', 'Look up [[project:p]]', 'Draft',
  ];
  const hits = linkedLines(source.join('\r\n'), references, meetings);
  expect(hits.map(hit => [hit.line, hit.meeting])).toEqual([[2, true], [5, false], [8, false]]);
  expect(hits.map(hit => hit.text)).toEqual([source[1], source[4], source[7]]);
});

it('never revives links from erased observations or stale mappings', () => {
  const rows = [sample(0, 'Editor'), sample(1, 'Editor')];
  expect(workContext(date, [], '', [], rows, [project])?.references.has('[[project:p]]')).toBe(true);
  for (const result of [workContext(date, [], '', [], [], [project]), workContext(date, [], '', [], rows, []),
    workContext(date, [], '', [], [rows[0], sample(1, null)], [project])]) {
    expect(result?.references.size).toBe(0);
  }
});

it('centers a bounded excerpt on the reference in a very long line', () => {
  const marker = '[[project:p]]';
  const [hit] = linkedLines('private' + 'x'.repeat(500) + marker + 'x'.repeat(500), new Set([marker]), new Set());
  expect(hit.text).toContain(marker);
  expect(hit.text).not.toContain('private');
  expect(hit.text.length).toBeLessThanOrEqual(242);
});
