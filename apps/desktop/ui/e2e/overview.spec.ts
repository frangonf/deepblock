import { expect, test } from './fixtures';

test('a quiet day overview edits the same draft and leaves gaps alone', async ({ page, request }) => {
  const date = '2051-08-03';
  const api = 'http://127.0.0.1:8010/plan/';
  const operations = ['09:00', '16:00'].map((start) => ({
    op: 'create',
    start,
    label: 'Plan ' + start,
    duration: 60,
  }));
  expect((await request.post(api + 'replan?date=' + date, { data: { operations } })).ok()).toBe(true);
  await page.goto('/planner?date=' + date);
  const expand = page.getByRole('button', { name: 'Distraction-free planner' });
  await expand.click();
  await expect(page.getByRole('navigation')).toBeHidden();
  await page.getByRole('tab', { name: 'Fit day' }).click();
  await expect(page.getByText('6h open')).toBeVisible();
  await page.getByRole('button', { name: /Plan 16:00/ }).click();
  await page.getByLabel('Label', { exact: true }).fill('Swim');
  await page.getByText('Apply to draft').click();
  await expand.click();
  await page.getByTestId('planner-view-calendar').click();
  await expect(page.getByTestId('calendar-event').filter({ hasText: 'Swim' })).toHaveCount(1);
  expect((await (await request.get(api + date)).json()).revisions).toHaveLength(1);
});
