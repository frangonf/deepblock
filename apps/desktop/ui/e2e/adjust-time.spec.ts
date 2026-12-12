import { test, expect } from './fixtures';
test('keyboard moves and resizes keep focus and respect protected time', async ({ page, request }) => {
  const date = '2059-04-04';
  const api = 'http://127.0.0.1:8010/plan/';
  expect(
    (
      await request.post(api + 'replan?date=' + date, {
        data: {
          operations: [
            { op: 'create', label: 'Study', start: '09:00', duration: 30 },
            { op: 'create', label: 'Class', start: '10:00', duration: 60, status: 'confirmed' },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  await page.goto('/planner?date=' + date);
  const event = page.getByRole('button', { name: /^Study \d{2}:\d{2} / });
  await event.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(event).toHaveAccessibleName(/09:15 – 09:45/);
  await expect(event).toBeFocused();
  await page.keyboard.press('Shift+Alt+ArrowDown');
  await expect(event).toHaveAccessibleName(/09:15 – 10:00/);
  await expect(event).toBeFocused();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.getByText('Class is fixed', { exact: false }).first()).toBeAttached();
  await expect(event).toHaveAccessibleName(/09:15 – 10:00/);
  await page.keyboard.press('Control+z');
  await expect(event).toHaveAccessibleName(/09:15 – 09:45/);
  expect((await (await request.get(api + date)).json()).revisions).toHaveLength(1);
});

test.describe('touch planner', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('time steppers change fields before staging and keep the action reachable', async ({ page }) => {
    await page.goto('/planner?date=2059-04-05');
    await page.getByRole('button', { name: 'Add block', exact: true }).tap();
    await page.getByLabel('Label', { exact: true }).fill('Swim');
    await page.getByText(/Adjust time/).tap();
    await page.getByRole('button', { name: 'Later', exact: true }).tap();
    await page.getByRole('button', { name: 'Shorter', exact: true }).tap();
    await expect(page.getByLabel('Start', { exact: true })).toHaveValue('09:15');
    await expect(page.getByLabel('Duration (minutes)', { exact: true })).toHaveValue('45');
    await page.getByText('Apply to draft').tap();
    await expect(page.getByRole('button', { name: /^Swim \d{2}:\d{2} / })).toHaveAccessibleName(/09:15 – 10:00/);
  });
});
