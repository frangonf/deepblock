import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createDraftBlock } from './calendarDraft';
import { RevisionChanges } from './RevisionChanges';

const original = {
  ...createDraftBlock({ label: 'Read', start: '10:00', duration: 30, type: 'focus' }),
  id: 'book',
};
const other = { ...original, id: 'different' };
const timing = (start: string, duration: number) => ({ ...original, start, duration });

it('matches identities across copies, ignores identical rows and orders changes by destination time', () => {
  const { rerender } = render(
    <RevisionChanges before={[original]} after={[structuredClone(original)]} timeFormat="24h" />,
  );
  expect(screen.getByText('No changes.')).toBeVisible();
  expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  rerender(
    <RevisionChanges
      before={[other, original]}
      after={[{ ...other, id: 'new', start: '23:30' }, timing('08:15', 45)]}
      timeFormat="24h"
    />,
  );
  const rows = screen.getAllByRole('listitem');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent('1h 45m earlier · 15 min longer');
  expect(rows[0]).toHaveTextContent('10:00 – 10:30→ 08:15 – 09:00');
  expect(rows[1]).toHaveTextContent('Removed10:00 – 10:30');
  expect(rows[2]).toHaveTextContent('Added23:30 – 24:00');
  const trace = within(rows[0]).getByRole('button', { name: 'Read' });
  fireEvent.click(trace);
  expect(trace).toHaveAttribute('aria-pressed', 'true');
  expect(within(rows[1]).getByRole('button')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(trace);
  expect(trace).toHaveAttribute('aria-pressed', 'false');
});

it('distinguishes time changes from descriptive fields and handles only one changed endpoint', () => {
  const { rerender } = render(
    <RevisionChanges before={[original]} after={[timing('10:15', 30)]} timeFormat="24h" />,
  );
  const row = screen.getByRole('listitem');
  expect(row).toHaveTextContent('15 min later');
  expect(row.querySelectorAll('p')).toHaveLength(0);
  rerender(<RevisionChanges before={[original]} after={[timing('10:00', 15)]} timeFormat="24h" />);
  expect(row).toHaveTextContent('15 min shorter');
  expect(row.querySelectorAll('p')).toHaveLength(0);
});

it('renders each changed annotation once, including a cleared value', () => {
  const before = { ...original, focus_rating: 5 };
  const after = {
    ...original,
    label: 'Revise',
    type: 'break' as const,
    status: 'done' as const,
    content_path: 'work.md',
    next_action: 'Review',
    actual_duration: 25,
    metadata: { project_id: 'docs' },
    artifacts: ['note.md'],
    reality: { focus_score: 50, total_active_seconds: 90, top_app: 'Editor', category_breakdown: {} },
  };
  render(<RevisionChanges before={[before]} after={[after]} timeFormat="24h" />);
  const row = screen.getByRole('listitem');
  expect(row).toHaveTextContent('ReviseModified');
  expect(Array.from(row.querySelectorAll('p'), (p) => p.textContent)).toEqual([
    'Label: Read → Revise',
    'Type: focus → break',
    'Status: proposed → done',
    'Artifact path: not recorded → work.md',
    'Next action: not recorded → Review',
    'Focus rating: 5/5 → not recorded',
    'Actual duration: not recorded → 25 min',
    'Metadata: none → project: docs',
    'Artifacts: none → note.md',
    expect.stringContaining('Reality: not recorded → focus score: 50'),
  ]);
});

it('labels additions and removals explicitly and protects feedback-only differences', () => {
  const prior = { ...original, label: 'New work', id: 'later' };
  const returning = { ...original, label: 'Old work', id: 'earlier' };
  render(<RevisionChanges before={[prior, original]} after={[returning, { ...original, actual_duration: 0 }]}
    selection={{ ids: ['earlier'], toggle: () => {}, disabled: false }} timeFormat="24h" />);
  expect(screen.getByText(/^Current plan above, earlier revision below/)).toBeVisible();
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(screen.getByRole('checkbox', { name: 'Remove New work from this day' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Bring back Old work' })).toBeChecked();
  expect(screen.getByText('Only protected feedback differs.')).toBeVisible();
});
