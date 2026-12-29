import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ProjectEstimate } from '@/lib/api';
import { EstimateChoices } from './EstimateChoices';

const sample: ProjectEstimate = {
  start: '2026-03-01', end: '2026-03-28', eligible: 12, reported: 10,
  days: 5, median_ratio: 1, suggested_minutes: null,
  finished: { reported: 4, days: 3, median_ratio: 1.5, suggested_minutes: 60 },
  with_interruptions: { reported: 3, days: 2, median_ratio: 2, suggested_minutes: 80 },
};

it('lets the user try an interruption-aware estimate and return to their original', () => {
  const onSelect = vi.fn();
  const props = { sample, project: true, original: 40, onSelect };
  const { rerender } = render(<EstimateChoices {...props} />);
  expect(screen.getByText(/10 of 12 project blocks/)).toBeVisible();
  expect(onSelect).not.toHaveBeenCalled();
  const option = within(screen.getByRole('listitem', { name: /interruption/ }));
  fireEvent.click(option.getByRole('button', { name: 'Preview 1h 20m' }));
  expect(onSelect).toHaveBeenLastCalledWith(sample.with_interruptions);
  rerender(<EstimateChoices {...props} selected={sample.with_interruptions} />);
  fireEvent.click(option.getByRole('button', { name: 'Use original 40 min' }));
  expect(onSelect).toHaveBeenLastCalledWith(undefined);
});

it('does not imply an interruption allowance when that sample is too sparse', () => {
  const partial = { ...sample, with_interruptions: { reported: 3, days: 1, median_ratio: null, suggested_minutes: null } };
  render(<EstimateChoices sample={partial} project={false} original={40} onSelect={vi.fn()} />);
  expect(screen.getByText(/10 of 12 blocks without a project/)).toBeVisible();
  const option = within(screen.getByRole('listitem', { name: /interruption/ }));
  expect(option.queryByRole('button')).toBeNull();
  expect(option.getByText(/Needs 3 reports/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Preview 1h' })).toBeVisible();
});
