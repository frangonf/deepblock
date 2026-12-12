import { test, expect } from './fixtures';

test('week, named template, commands and voluntary reflection stay separate from saved commitments', async ({ request, page }) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2051-05-09';
  const previous = '2051-05-08';
  const saved = await request.post(api + '/plan/replan?date=' + previous, { data: { operations: [
    { op: 'create', label: 'Weekly test', start: '11:00', duration: 40 },
    { op: 'create', label: 'Cancelled task', start: '12:00', duration: 30, status: 'cancelled' },
  ] } });
  expect(saved.ok()).toBe(true);
  await page.goto('/week?date=' + date);
  await expect(page.getByText('Weekly test')).toBeVisible();
  await expect(page.getByText('Cancelled task')).toHaveCount(0);
  await expect(page.locator('main h2 a')).toHaveCount(7);
  const command = async (term: string) => {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Control+k');
    const input = page.getByLabel('Find a command');
    await expect(input).toBeVisible();
    await input.fill(term);
    await input.press('Enter');
  };
  await command('Apply template');
  await page.getByLabel('Template name').fill('Routine');
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Commands' })).toBeVisible();
  await command('Apply template');
  await page.getByLabel('Saved templates').selectOption('Routine');
  await page.getByRole('button', { name: 'Apply to draft' }).click();
  await expect(page.getByTestId('planner-commit-replan')).toBeEnabled();
  expect((await (await request.get(api + '/plan/' + date)).json()).revisions[0].blocks).toHaveLength(0);
  await command('Start reflection');
  await page.getByRole('button', { name: 'What did I learn?' }).click();
  await expect(page.getByTestId('notes-editor')).toHaveValue('## What did I learn?\n');
  await expect.poll(async () => (await (await request.get(api + '/notes/' + date)).json()).content).toContain('What did I learn?');
  await command('Add block');
  await expect(page.getByLabel('Label', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await command('Capture backlog');
  await expect(page.getByTestId('backlog-input')).toBeFocused();
});
