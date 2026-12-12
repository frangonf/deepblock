import { expect, it } from 'vitest';
import { timeline, type Sample } from './recording';

const sample = (id: number, patch: Partial<Sample> = {}): Sample => ({
  id, at: id * 15000, elapsed: id * 15000, sequence: id, app: 'Editor', workspace: 0, project: null, mapped_at: null, session: 'one', ...patch,
});
it('coalesces stable foreground samples without duplicating time', () => {
  const rows = timeline([sample(1),sample(2),sample(3),sample(4,{ app: null })]);
  expect(rows.map(row => [row.app,row.duration])).toEqual([['Editor',30000],[null,15000]]);
});
it('leaves gaps, switches, exclusions, clock jumps and resumed sessions unknown', () => {
  for (const patch of [{ elapsed: 35000 },{ at: 90000 },{ app: 'Other' },{ app: null },{ workspace: 1 },{ sequence: 5 },{ session: 'two' }]) {
    expect(timeline([sample(1),sample(2,patch)])[0].app).toBeNull();
  }
  expect(timeline([sample(1)])).toEqual([]);
});
