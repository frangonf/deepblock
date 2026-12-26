import { test, expect } from './fixtures';

test('reviewing a move reverses both dates and preserves a later change after a lost reply', async ({ request, page }, info) => {
  const api = 'http://127.0.0.1:8010/plan';
  const from = '2095-05-' + (11 + info.retry * 2);
  const to = '2095-05-' + (12 + info.retry * 2);
  async function add(date: string, label: string, start: string) {
    const response = await request.post(api + '/replan?date=' + date, {
      data: { operations: [{ op: 'create', start, label, duration: 30 }] },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).revisions.at(-1).blocks[0];
  }
  const block = await add(from, 'Morning research', '09:00');
  const proposal = { source: from, block, dates: [to], kind: 'move', start: '11:00' };
  const reviewed = await request.post(api + '/schedule', { data: { proposal, mode: 'preview' } });
  const { fingerprint } = await reviewed.json();
  expect((await request.post(api + '/schedule', { data: { proposal, fingerprint, mode: 'commit' } })).ok()).toBe(true);
  await add(to, 'Later work', '15:00');
  const blocks = async (date: string) => (await (await request.get(api + '/' + date)).json()).revisions.at(-1).blocks;
  await page.route('**/plan/transactions/*/undo', async route => {
    if (route.request().postDataJSON().mode === 'preview') return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort();
  });
  await page.goto('/review?date=' + to);
  await page.getByText('Multi-day changes', { exact: true }).click();
  await page.getByRole('button', { name: 'Preview group undo' }).click();
  const result = page.getByRole('article').filter({ hasText: fingerprint });
  await expect(result).toContainText('Restore');
  await expect(result).toContainText('Remove');
  await expect(result).not.toContainText('Later work');
  expect(await blocks(from)).toHaveLength(0);
  await result.getByRole('button', { name: 'Undo all shown changes' }).click();
  await expect(result.getByText('Group undone')).toBeVisible();
  expect(await blocks(from)).toEqual([block]);
  expect(await blocks(to)).toMatchObject([{ label: 'Later work' }]);
});
