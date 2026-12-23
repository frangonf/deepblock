import { test, expect } from './fixtures';
test('Spanish planning day from first idea through interruption, reload and review', async ({
  page,
  request,
}) => {
  const date = '2059-10-12';
  const api = 'http://127.0.0.1:8010/plan/' + date;
  const versions = async () => (await (await request.get(api)).json()).revisions;
  await page.addInitScript(() => localStorage.setItem('deepblock.language', 'es'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/planner?date=' + date);
  await expect(page.getByTestId('planner-calendar')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const [label, start, fixed] of [
    ['Redactar 9–10', '09:00', false],
    ['Llamada 10–11', '10:00', true],
  ] as const) {
    await button('Añadir bloque').click();
    await page.getByLabel('Nombre', { exact: true }).fill(label);
    await button('Usar ' + start + ' durante 60 min').click();
    if (fixed) await page.getByRole('checkbox', { name: 'Horario fijo' }).check();
    await button('Aplicar al borrador').click();
  }
  expect((await versions())[0].blocks).toHaveLength(0);
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('Todos los cambios guardados')).toBeVisible();
  const morning = await versions();
  expect(morning).toHaveLength(1);
  expect(morning[0].blocks[1].metadata.fixed_time).toBe(true);
  await page.getByText('Replanificar tras una interrupción').click();
  await button('Seleccionar bloques flexibles pendientes').click();
  await page.getByLabel('Minutos de retraso').fill('50');
  await button('Añadir cambios al borrador').click();
  await button('Deshacer edición').click();
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await button('Rehacer edición').click();
  await page.getByLabel('Acciones del borrador', { exact: true }).click();
  await page.getByLabel('Motivo (opcional)').fill('La mañana cambió');
  await page.reload();
  await button('1 cambio sin guardar').click();
  const dialog = page.getByRole('dialog', { name: 'Revisar cambios' });
  await expect(dialog).toContainText('La mañana cambió');
  await expect(dialog).toContainText('2 h más tarde');
  await expect(dialog).toContainText('11:00 – 12:00');
  await expect(dialog).not.toContainText('Llamada');
  await page.keyboard.press('Escape');
  expect(await versions()).toEqual(morning);
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('Todos los cambios guardados')).toBeVisible();
  const latest = await versions();
  expect(latest).toHaveLength(2);
  expect(latest[0]).toEqual(morning[0]);
  expect(latest[1].blocks.map((b: { start: string }) => b.start)).toEqual(['10:00', '11:00']);
  await page.setViewportSize({ width: 1280, height: 720 });
  await button('Mostrar historial').click();
  await button('Revisar cambios').click();
  await expect(dialog).toContainText('Versión A → Versión B');
  await expect(dialog).toContainText('La mañana cambió');
});
