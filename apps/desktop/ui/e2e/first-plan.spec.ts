import { expect, test } from './fixtures';

test('trying the guide is optional and leaves the saved day alone', async ({ page, request }) => {
  const date = '2049-06-07';
  const url = 'http://127.0.0.1:8010/plan/' + date;
  await page.goto('/planner?date=' + date);
  await page.getByRole('button', { name: 'Plan a first step' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByTestId('planner-view-calendar')).toBeVisible();
  await expect(page.getByText('Choose one intention')).toHaveCount(0);
  expect((await (await request.get(url)).json()).revisions.at(-1).blocks).toEqual([]);
});
