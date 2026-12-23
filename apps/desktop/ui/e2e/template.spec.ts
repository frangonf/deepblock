import { expect, test } from './fixtures';

test('reuse a day and duplicate a block in one draft without copying evidence', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2047-03-16';
  const source = '2047-03-15';
  const response = await request.post(api + '/plan/replan?date=' + source, {
    data: { operations: [
      { op: 'create', label: 'Read', start: '10:00', duration: 30, type: 'focus', status: 'done',
        focus_rating: 4, next_action: 'Find examples', metadata: { backlog_task_id: 'old' } },
      { op: 'create', label: 'Cancelled', start: '12:00', duration: 20, type: 'break', status: 'cancelled' },
    ] },
  });
  expect(response.ok()).toBe(true);
  const original = await response.json();
  await page.goto('/planner?date=' + date);
  await page.getByTestId('planner-view-list').click();
  await page.getByLabel('Plan actions', { exact: true }).click();
  await page.getByRole('button', { name: 'Use a day as a template' }).click();
  await expect(page.getByLabel('Copy from')).toHaveValue(source);
  await page.getByRole('button', { name: 'Apply to draft' }).click();
  const rows = page.getByTestId('planner-block');
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo edit' }).click();
  await expect(rows).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(rows).toHaveCount(1);
  await rows.getByText('More actions').click();
  await rows.getByRole('button', { name: 'Duplicate block' }).click();
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('10:30');
  await page.getByRole('button', { name: 'Apply to draft' }).click();
  await expect(rows).toHaveCount(2);
  const get = async (day: string) => (await request.get(api + '/plan/' + day)).json();
  expect((await get(date)).revisions.at(-1).blocks).toHaveLength(0);
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const blocks = (await get(date)).revisions.at(-1).blocks;
  expect(blocks).toHaveLength(2);
  for (const block of blocks) {
    expect(block).toMatchObject({ label: 'Read', status: 'proposed', focus_rating: null, next_action: 'Find examples' });
    expect(block.metadata).not.toHaveProperty('backlog_task_id');
  }
  expect(await get(source)).toEqual(original);
});
