import { expect, test } from './fixtures';

test('a renamed future block links to its original task and completion stays explicit', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2046-06-11';
  const label = 'Unscheduled ' + Date.now();
  const created = await request.post(api + '/backlog', { data: { label } });
  const task = (await created.json()).find((item: { label: string }) => item.label === label);
  const row = page.getByTestId('backlog-' + task.id);
  try {
    await page.goto('/backlog?date=' + date);
    await row.getByRole('link', { name: 'Schedule for this day' }).click();
    const name = page.getByLabel('Label', { exact: true });
    await expect(name).toHaveValue(label);
    await name.fill('Renamed work');
    await page.getByRole('button', { name: 'Apply to draft' }).click();
    await page.getByTestId('planner-view-list').click();
    await page.getByRole('button', { name: 'Mark done' }).click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    await page.getByRole('link', { name: 'Open backlog task' }).click();
    await expect(row).toHaveAttribute('data-linked', 'true');
    await row.getByRole('link', { name: /Scheduled at .*Renamed work/ }).click();
    const block = page.getByTestId('planner-block');
    await expect(block).toHaveAttribute('data-linked', 'true');
    await block.getByRole('link').click();
    await row.getByRole('button', { name: 'Complete linked task' }).click();
    await expect(row.getByRole('button', { name: 'Reopen' })).toBeVisible();
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
