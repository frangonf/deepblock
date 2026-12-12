import { test, expect } from './fixtures';

test('scrub the whole day, trace a move, and pin the original without saving', async ({ page, request }) => {
  const date = '2058-06-11';
  const api = 'http://127.0.0.1:8010/plan/';
  const save = async (reason: string, operations: unknown[]) => {
    const response = await request.post(api + 'replan?date=' + date, { data: { reason, operations } });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const morning = await save('Morning plan', [
    { op: 'create', label: 'Outline', start: '09:00', duration: 60 },
  ]);
  const block_id = morning.revisions[0].blocks[0].id;
  await save('Late start', [{ op: 'update', block_id, start: '09:30' }]);
  const latest = await save('Change of plans', [
    { op: 'delete', block_id },
    { op: 'create', label: 'Read', start: '23:30', duration: 30 },
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/planner?date=' + date);
  await page.getByText('Show history').click();
  await page.getByRole('button', { name: 'Review changes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Review changes' });
  const slider = dialog.getByRole('slider', { name: 'Revision timeline' });
  await expect(slider).toHaveAttribute('aria-valuetext', 'Revision C');
  await expect(dialog).toContainText('23:30 – 24:00');
  await expect(dialog).toContainText('Removed');
  await expect(dialog).toContainText('Added');
  await slider.press('Home');
  await expect(dialog).toContainText('Morning plan');
  await expect(dialog).toContainText('09:00 – 10:00');
  await slider.press('ArrowRight');
  await expect(dialog).toContainText('Late start');
  await expect(dialog.locator('time')).toHaveAttribute('datetime', latest.revisions[1].created_at);
  await expect(dialog.locator('svg path').first()).toBeVisible();
  const trace = dialog.getByRole('button', { name: 'Outline' });
  await trace.click();
  await expect(trace).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('Base revision').selectOption('A');
  await slider.press('End');
  await expect(dialog).toContainText('Revision A → Revision C');
  await dialog.getByRole('button', { name: 'View schedule' }).click();
  await expect(dialog).not.toContainText('Outline');
  await expect(dialog).toContainText('Read');
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  expect(await (await request.get(api + date)).json()).toEqual(latest);
});
