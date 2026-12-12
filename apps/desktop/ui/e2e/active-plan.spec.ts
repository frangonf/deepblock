import { test, expect } from './fixtures';

test('planner reads and writes the active revision until history is requested', async ({ request, page }) => {
  const date = '2064-05-17';
  const base = 'http://127.0.0.1:8010/plan/';
  const save = base + 'replan?date=' + date;
  for (const [label, start] of [['Original', '09:00'], ['Second', '10:00']]) {
    expect((await request.post(save, {
      data: { operations: [{ op: 'create', label, start, duration: 30 }] },
    })).ok()).toBe(true);
  }
  const reads: string[] = [];
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.pathname === '/api/plan/' + date) reads.push(url.search);
  });
  await page.goto('/planner?date=' + date);
  await expect(page.getByTestId('calendar-event')).toHaveCount(2);
  expect(reads).toContain('?active=true');
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Third');
  await page.getByRole('button', { name: 'Apply to draft' }).click();
  const response = page.waitForResponse(r => r.url().includes('/plan/replan') && r.ok());
  await page.getByTestId('planner-commit-replan').click();
  const result = await (await response).json();
  expect(result.revisions.map((r: { id: string }) => r.id)).toEqual(['C']);
  await expect(page.getByText('All changes saved')).toBeVisible();
  expect(reads).not.toContain('');
  await page.getByRole('button', { name: 'Show history' }).click();
  await expect(page.getByTestId('calendar-resource-header')).toHaveCount(3);
  expect(reads).toContain('');
  const full = await (await request.get(base + date)).json();
  expect(full.revisions.map((r: { id: string }) => r.id)).toEqual(['A', 'B', 'C']);
  expect(full.revisions.at(-1)).toEqual(result.revisions[0]);
});
