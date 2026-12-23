import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './fixtures';
import { openScene, planScene } from './planner-scenes';

async function audit(page: Page, screen: string) {
  // The calendar fades in and buttons fade to their enabled color. Measure
  // the colors people read, not a frame on the way there.
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
  });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const violations = results.violations.map((rule) => ({
    rule: rule.id,
    count: rule.nodes.length,
    examples: rule.nodes.slice(0, 2).map((node) => [node.target, node.failureSummary]),
  }));
  expect.soft(violations, screen).toEqual([]);
}

test('keyboard planning and fixed-time message meet automated accessibility checks', async ({
  page,
  request,
}) => {
  const date = '2062-02-05';
  await planScene(request, date);
  await openScene(page, date, 'en', 'dark');
  const target = page.getByRole('button', { name: 'Outline 08:00 – 09:00 · 1h focus proposed', exact: true });
  await expect(page.locator('.planner-time-label--hour').first()).toHaveText('00:00');
  await page.getByTestId('planner-calendar-column').evaluate((node) => {
    node.scrollTop = node.scrollHeight / 3 - 16;
  });
  await expect(target).toBeInViewport();
  await audit(page, 'Calendar');
  await target.focus();
  await target.press('Enter');
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('90');
  await page.getByText('Apply to draft').click();
  await expect(page.getByRole('alert')).toContainText('Call is fixed');
  await audit(page, 'Conflict editor');
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('30');
  await page.getByText('Apply to draft').click();
  const options = page.getByRole('button', { name: 'Alternatives' });
  await options.press('Enter');
  await page.getByLabel('Alternative name').fill('Short');
  await page.getByRole('button', { name: 'Keep a copy' }).press('Enter');
  await expect(page.getByText('30 min shorter')).toBeVisible();
  await audit(page, 'Alternatives');
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();
});
test('Spanish mobile timeline and restore preview meet automated accessibility checks', async ({
  page,
  request,
}) => {
  const date = '2062-02-06';
  await planScene(request, date, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await openScene(page, date, 'es', 'light');
  await page.getByRole('button', { name: 'Mostrar historial' }).click();
  const trigger = page.getByRole('button', { name: 'Revisar cambios' });
  await trigger.press('Enter');
  const pane = page.getByRole('dialog', { name: 'Revisar cambios' });
  await expect(pane).toContainText('Versión A → Versión B');
  await audit(page, 'Timeline');
  await pane.getByRole('slider').press('Home');
  await pane.getByRole('button', { name: 'Elegir bloques para restaurar' }).press('Enter');
  const work = pane.getByRole('checkbox', { name: 'Usar versión anterior de Deep work' });
  await work.press('Space');
  await expect(work).toBeChecked();
  await expect(pane).toContainText('El plan actual está arriba y la versión anterior abajo.');
  await audit(page, 'Select blocks');
  await pane.getByRole('button', { name: 'Ver selección (1)' }).press('Enter');
  await expect(pane.getByRole('button', { name: 'Guardar como nueva versión' })).toBeEnabled();
  await audit(page, 'Restore preview');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
