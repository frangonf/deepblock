import { expect, test } from './fixtures';

test('Focus follows the local clock, stages completion and refreshes the day at midnight', async ({ page }) => {
  const block = {
    id: 'one', label: 'Outline', start: '09:00', duration: 30, type: 'focus',
    status: 'proposed', created_at: '2045-05-04T08:00:00', metadata: {},
    content_path: null, focus_rating: null, actual_duration: null, next_action: null,
    artifacts: [], reality: null,
  };
  const day = '2045-05-04';
  let date = day;
  await page.clock.install({ time: new Date(day + 'T09:14:00') });
  await page.route('**/api/mode', route => route.fulfill({ json: { mode: 'focus' } }));
  await page.route('**/api/plan/today*', route => route.fulfill({ json: {
    date, revisions: [{ id: 'A', reason: 'Initial plan', created_at: date + 'T08:00:00',
      blocks: date === day ? [block, { ...block, id: 'two', label: 'Walk', start: '09:30' }] : [],
    }], note_path: null,
  } }));
  await page.goto('/planner');
  const summary = page.getByRole('region', { name: 'Current and next blocks' });
  await expect(summary).toContainText('Outline');
  await expect(summary).toContainText('Walk');
  await expect(summary.getByRole('link')).toHaveAttribute('href', '/notes?date=' + day);
  await summary.getByRole('button', { name: 'Mark done' }).click();
  await expect(summary).toContainText('Open time');
  await expect(page.getByTestId('planner-commit-replan')).toBeEnabled();
  await page.getByRole('button', { name: 'Undo edit' }).click();
  await expect(summary).toContainText('Outline');
  await page.clock.fastForward('00:16:00');
  await expect(summary).not.toContainText('Outline');
  await expect(summary).toContainText('Walk');
  date = '2045-05-05';
  await page.clock.fastForward('14:30:00');
  await expect(page.getByTestId('selected-date')).toHaveValue(date);
  await expect(summary).toContainText('Open time');
  await expect(summary.getByRole('link')).toHaveAttribute('href', '/notes?date=' + date);
});
