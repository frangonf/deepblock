import { expect, it } from 'vitest';
import type { Project, IntentSnapshot } from './api';
import type { Sample } from './recording';
import { assess, groupSessions } from './reflection';

const start = new Date('2030-01-03T09:00:00').getTime();
const a: Project = { id: 'a', ownership: 'personal', name: 'A' };
const b: Project = { id: 'b', ownership: 'client', name: 'B' };
const rows: Sample[] = Array.from({ length: 5 }, (_, id) => ({
  id, sequence: id, elapsed: id * 15000, at: start + id * 15000, app: 'Editor',
  session: 'one', workspace: 2, project: a.id, mapped_at: start,
}));
const snapshot = (seconds: number, project: Project): IntentSnapshot => ({
  version: String(seconds), revision_id: 'A', recorded_at: new Date(start + seconds * 1000).toISOString(),
  date: '2030-01-03', blocks: [{ block_id: 'block', label: 'Read', start: '09:00', duration: 10, status: 'confirmed', project, goal: null, next_action: null }],
});
it('keeps earlier assessments and leaves a mid-sample edit unresolved', () => {
  const result = assess(rows, [snapshot(0, a), snapshot(35, b), snapshot(65, a)], [a,b]);
  expect(result.totals).toEqual({ same: 30000, different: 15000, unresolved: 15000 });
  expect(result.episodes.map(entry => [entry.first.id,entry.last.id,entry.version])).toEqual([[0,2,'0'],[3,4,'35']]);
});
it('recomputes corrections and leaves missing evidence and competing blocks unresolved', () => {
  const intent = snapshot(0,b);
  const corrected = rows.map(row => ({ ...row, project: b.id }));
  expect(assess(corrected,[intent],[a,b]).totals.same).toBe(60000);
  expect(assess(rows,[intent],[a,b]).totals.different).toBe(60000);
  expect(assess(rows,[intent],[b]).totals.unresolved).toBe(60000);
  expect(assess(rows,[],[a,b]).totals.unresolved).toBe(60000);
  expect(assess(rows,[{ ...intent, blocks: [...intent.blocks, ...intent.blocks] }],[a,b]).totals.unresolved).toBe(60000);
});

it('groups mapped research without crediting a switch interval or bridging a pause', () => {
  const data = rows.map((r,i) => i >= 2 ? {...r,app:'Browser'} : r);
  const review = (samples:Sample[]) => groupSessions(assess(samples,[snapshot(0,a)],[a,b]).episodes);
  expect(review(data).groups.map(group => [group.measured,group.gap])).toEqual([[45000,15000]]);
  expect(review(data.map((r,i) => i>=2 ? {...r,project:b.id} : r)).switches).toBe(1);
  expect(review(data.map((r,i) => i>=2 ? {...r,session:'new'} : r)).groups).toHaveLength(2);
});
