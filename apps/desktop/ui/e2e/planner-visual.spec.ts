import { test, expect } from './fixtures';
import { planScene, openScene } from './planner-scenes';

test.use({
  viewport: { width: 1280, height: 800 },
  timezoneId: 'UTC',
  locale: 'en-GB',
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
});
test.skip(process.platform !== 'linux', 'Linux Chromium is the reference renderer for planner pixels.');

const image = { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.002, threshold: 0.2 } as const;
test.beforeEach(async ({ page }) => {
  // The host serif fallback and server creation times vary by machine.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--db-font-heading', 'Inter');
    });
  });
});

test('first plan on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openScene(page, '2062-02-02', 'en', 'light');
  await expect(page.getByTestId('calendar-event')).toHaveCount(0);
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  const guide = page.getByRole('complementary', { name: 'Choose one intention' });
  const start = guide.getByRole('button', { name: 'Plan a first step' });
  await expect(start).toBeVisible();
  await expect(guide.getByRole('button', { name: 'Hide guide' })).toBeVisible();
  await expect(guide.locator('strong')).toHaveText('Choose one intention');
  await expect(guide.locator('p')).toHaveText(
    'Leave room for the unexpected. Edit your draft, then save a revision. You can change your mind later. Recording is optional.',
  );
  await expect(start).toHaveJSProperty('offsetHeight', 44);
  // Chromium on hosted Linux differs by 423 of 59,136 pixels for this small region.
  // Limit the allowance to the guide. A 4px shift of the action must still fail.
  await expect(guide).toHaveScreenshot('empty.png', { ...image, maxDiffPixelRatio: 0.008 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('dense schedule, fixed conflict and alternative', async ({ page, request }) => {
  const date = '2062-02-03';
  await planScene(request, date);
  await openScene(page, date, 'en', 'dark');
  const outline = page.getByTestId('calendar-event').filter({ hasText: 'Outline' });
  await expect(page.locator('.planner-time-label--hour').first()).toHaveText('00:00');
  const column = page.getByTestId('planner-calendar-column');
  await column.evaluate((node) => {
    node.scrollTop = node.scrollHeight / 3 - 16;
  });
  await expect(outline).toBeInViewport();
  await expect(page.getByTestId('planner-workspace')).toHaveScreenshot('dense.png', image);
  await outline.click();
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('90');
  await page.getByText('Apply to draft').click();
  await expect(page.getByRole('alert')).toContainText('Call is fixed');
  await expect(page.getByTestId('planner-inline-editor')).toHaveScreenshot('conflict.png', image);
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('45');
  await page.getByText('Apply to draft').click();
  await page.getByRole('button', { name: 'Alternatives' }).click();
  await page.getByLabel('Alternative name').fill('Short morning');
  await page.getByRole('button', { name: 'Keep a copy' }).click();
  await expect(page.getByText('15 min shorter')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveScreenshot('alternative.png', image);
});

test('Spanish timeline and guarded restore at phone width', async ({ page, request }) => {
  const date = '2062-02-04';
  await planScene(request, date, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await openScene(page, date, 'es', 'light');
  await page.getByRole('button', { name: 'Mostrar historial' }).click();
  await page.getByRole('button', { name: 'Revisar cambios' }).click();
  const pane = page.getByRole('dialog');
  await expect(pane).toContainText('Versión A → Versión B');
  await expect(pane).toHaveScreenshot('timeline-es.png', {
    ...image,
    mask: [pane.locator('time')],
    maskColor: '#fffdf9',
  });
  await pane.getByRole('slider').press('Home');
  await pane.getByRole('button', { name: 'Previsualizar restauración' }).click();
  await expect(pane.getByRole('button', { name: 'Guardar como nueva versión' })).toBeEnabled();
  await expect(pane).toHaveScreenshot('restore-es.png', image);
});
