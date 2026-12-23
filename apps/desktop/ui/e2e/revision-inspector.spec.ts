import { test, expect } from './fixtures';

test('inspect the ripple against the saved plan before and after the first revision', async ({
  page,
  request,
}) => {
  const date = '2058-05-01';
  const url = 'http://127.0.0.1:8010/plan/';
  expect(
    (
      await request.post(url + 'replan?date=' + date, {
        data: {
          operations: [
            { op: 'create', label: 'Write', start: '09:00', duration: 60 },
            { op: 'create', label: 'Walk', start: '10:00', duration: 30 },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  await page.goto('/planner?date=' + date);
  await page.getByTestId('calendar-event').filter({ hasText: 'Write' }).click();
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('90');
  await page.getByText('Apply to draft').click();
  await page.getByText('Show history').click();
  await expect(page.getByTestId('calendar-resource-header')).toHaveCount(2);
  await page.getByRole('button', { name: '2 unsaved changes' }).click();
  const pane = page.getByRole('dialog', { name: 'Review changes' });
  await expect(pane).toContainText('Revision A → Unsaved draft');
  await expect(pane.getByRole('listitem').filter({ hasText: 'Walk' })).toContainText('→ 10:30 – 11:00');
  await page.keyboard.press('Escape');
  expect((await (await request.get(url + date)).json()).revisions).toHaveLength(1);
  await page.getByLabel('Draft actions', { exact: true }).click();
  await page.getByLabel('Reason (optional)').fill('Longer introduction');
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  await page.getByRole('button', { name: 'Review changes' }).click();
  await expect(pane).toContainText('Revision A → Revision B');
  await expect(pane).toContainText('Longer introduction');
});
