import { expect, test } from './fixtures';
import { shiftDate } from '../src/lib/local-date';

test('mix weekly alternatives, recheck after a peer edit and recover the saved group after a lost reply', async ({ request, page }, info) => {
  const first = shiftDate('2099-03-23', info.retry * 7);
  const next = shiftDate(first, 1);
  const api = 'http://127.0.0.1:8010/plan';
  async function add(date: string, label: string, start = '09:00', fixed = false) {
    const response = await request.post(api + '/replan?date=' + date, {
      data: { operations: [{ op: 'create', start, label, duration: 60, metadata: { fixed_time: fixed } }] },
    });
    expect(response.ok()).toBe(true);
  }
  await add(first, 'Draft essay');
  await add(next, 'Research');
  await add(first, 'Interview', '15:00', true);
  const blocks = async (date: string) => (await (await request.get(api + '/' + date)).json()).revisions.at(-1).blocks;
  const open = async () => page.getByText('Compare weekly alternatives', { exact: true }).click();
  await page.goto('/week?date=' + first);
  await open();
  const panel = page.getByRole('region', { name: 'Compare weekly alternatives' });
  await expect(panel.getByLabel('A · Day for Interview')).toHaveCount(0);
  await panel.getByLabel('A · Day for Draft essay').selectOption(next);
  await expect(panel.getByText('Overlaps Research')).toBeVisible();
  const review = panel.getByRole('button', { name: /Review moves/ });
  await expect(review).toBeDisabled();
  await panel.getByLabel('B · Day for Research').selectOption(first);
  await panel.getByLabel('B · Start for Draft essay').fill('13:00');
  await panel.getByLabel('Use for Draft essay').selectOption('A');
  await page.reload();
  await open();
  await expect(panel.getByLabel('B · Start for Draft essay')).toHaveValue('13:00');
  await expect(panel.getByLabel('Use for Draft essay')).toHaveValue('A');
  await review.click();
  const save = panel.getByRole('button', { name: 'Apply these moves' });
  await expect(save).toBeEnabled();
  expect(await blocks(first)).toMatchObject([{ label: 'Draft essay' }, { label: 'Interview' }]);
  await add(shiftDate(first, 3), 'New obligation');
  await expect(save).toBeDisabled();
  await panel.getByRole('button', { name: 'Edit selection' }).click();
  await review.click();
  await page.route('**/plan/week', async route => {
    if (route.request().postDataJSON().mode !== 'commit') return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    await route.abort();
  });
  await save.click();
  await expect(panel.getByLabel('A · Day for Draft essay')).toHaveValue(next);
  await expect(panel.getByLabel('B · Day for Research')).toHaveValue(first);
  await expect(review).toBeDisabled();
  expect(await blocks(first)).toMatchObject([{ label: 'Research' }, { label: 'Interview' }]);
  expect(await blocks(next)).toMatchObject([{ label: 'Draft essay', start: '09:00' }]);
  expect(await (await request.get(api + '/transactions?date=' + first)).json()).toMatchObject([{ dates: [first, next] }]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
