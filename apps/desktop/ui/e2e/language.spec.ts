import { expect, test } from './fixtures';

test('changes language without losing edits and remembers it across reloads', async ({ page }) => {
  await page.goto('/settings');
  const duration = page.getByLabel('Default duration (minutes)');
  await expect(duration).toBeVisible();
  await duration.fill('75');
  await page.getByLabel('Language on this device').selectOption('es');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByLabel('Duración predeterminada (minutos)')).toHaveValue('75');
  await expect(page.getByRole('link', { name: 'Planificador', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Idioma en este dispositivo')).toHaveValue('es');
  await page.getByRole('link', { name: 'Planificador', exact: true }).click();
  await page.getByRole('button', { name: 'Añadir bloque' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('option', { name: 'concentración' })).toHaveAttribute('value', 'focus');
  await expect(dialog.getByRole('button', { name: 'Aplicar al borrador' })).toBeVisible();
});

test('Spanish pages fit the minimum desktop window', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('deepblock.language', 'es'));
  await page.setViewportSize({ width: 480, height: 480 });
  for (const route of ['planner', 'compare', 'reality', 'review', 'notes', 'backlog', 'settings', 'help']) {
    await page.goto(`/${route}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.locator('main > .grid')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), route).toBeLessThanOrEqual(1);
  }
});
