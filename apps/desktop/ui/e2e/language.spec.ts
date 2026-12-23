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
  for (const route of ['planner', 'week', 'compare', 'reality', 'review', 'notes', 'backlog', 'settings', 'help']) {
    await page.goto(`/${route}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(route === 'planner' ? page.getByTestId('planner-workspace') : page.locator('main > .grid')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), route).toBeLessThanOrEqual(1);
  }
});

test('Spanish planner saves the original label and shows localized server validation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('deepblock.language', 'es'));
  await page.goto('/planner?date=2044-06-11');
  await page.getByTestId('planner-view-list').click();
  await expect(page.getByText('Plan inicial', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Añadir bloque', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre', { exact: true }).fill('Morning work & revisión');
  await dialog.getByLabel('Inicio', { exact: true }).fill('09:00');
  await dialog.getByRole('button', { name: 'Aplicar al borrador' }).click();
  await page.getByRole('button', { name: 'Guardar plan revisado' }).click();
  await expect(page.getByText('Todos los cambios guardados')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Morning work & revisión', { exact: true }).first()).toBeVisible();
  await page.goto('/settings');
  await page.getByLabel('Hora de inicio (0–23)').fill('23');
  await page.getByLabel('Hora de fin (1–24)').fill('18');
  await page.getByRole('button', { name: 'Guardar ajustes' }).click();
  await expect(page.getByText(/La hora de inicio debe ser anterior a la hora de fin/)).toBeVisible();
});

test('keyboard commands restore focus and navigate a narrow Spanish week', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('deepblock.language', 'es'));
  await page.setViewportSize({ width: 480, height: 480 });
  await page.goto('/week?date=2052-06-02');
  const next = page.getByRole('button', { name: 'Semana siguiente' });
  await next.focus();
  await page.keyboard.press('Meta+k');
  const input = page.getByRole('textbox', { name: 'Buscar un comando' });
  await expect(input).toBeFocused();
  await input.fill('mañana');
  await input.press('ArrowDown');
  await expect(page.getByRole('button', { name: 'Planificar mañana' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(page).toHaveURL(/date=2052-06-09/);
});
