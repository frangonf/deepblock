import { expect, test } from './fixtures';

const api = 'http://127.0.0.1:8010';

test('saving defaults preserves concurrent changes to another field', async ({ page, request }) => {
  const previous = await (await request.get(api + '/config')).json();
  const duration = previous.default_duration === 45 ? 60 : 45;
  const rounding = previous.rounding_interval === 30 ? 15 : 30;
  try {
    await page.goto('/settings');
    await expect(page.getByLabel('Default duration (minutes)')).toHaveValue(String(previous.default_duration));
    await page.getByLabel('Default duration (minutes)').fill(String(duration));
    expect((await request.patch(api + '/config', { data: { rounding_interval: rounding } })).ok()).toBe(true);
    const saved = page.waitForResponse(r => r.url().endsWith('/config') && r.request().method() === 'PATCH');
    await page.getByTestId('save-settings').click();
    expect((await saved).request().postDataJSON()).toEqual({ default_duration: duration });
    expect(await (await request.get(api + '/config')).json()).toMatchObject({
      default_duration: duration, rounding_interval: rounding,
    });
  } finally {
    await request.patch(api + '/config', { data: {
      default_duration: previous.default_duration, rounding_interval: previous.rounding_interval,
    } });
  }
});

test('a late backlog acknowledgement keeps the next task', async ({ page }) => {
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/backlog', async route => {
    if (route.request().method() === 'POST') await delayed;
    await route.continue();
  });
  await page.goto('/backlog');
  const input = page.getByTestId('backlog-input');
  await input.fill('First idea');
  await input.press('Enter');
  try {
    await expect(page.getByRole('button', { name: 'Add task' })).toBeDisabled();
    await input.fill('Second idea');
  } finally { release(); }
  await expect(page.getByText('First idea', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add task' })).toBeEnabled();
  await expect(input).toHaveValue('Second idea');
});

test('Reality distinguishes a failed read from an empty audit and retries', async ({ page }) => {
  const path = '**/api/plan/2024-06-01';
  await page.route(path, route => route.fulfill({ status: 503, body: 'Offline' }));
  await page.goto('/reality?date=2024-06-01');
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible({ timeout: 18000 });
  await expect(page.getByText('No activity audit was saved for this day.')).toHaveCount(0);
  await page.unroute(path);
  await retry.click();
  await expect(page.getByText('No activity audit was saved for this day.')).toBeVisible();
});
