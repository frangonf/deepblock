import { test, expect } from './fixtures';

test('keep, compare and switch alternatives locally without losing a working draft', async ({
  page,
  request,
}) => {
  const date = '2060-07-12';
  const api = 'http://127.0.0.1:8010/plan/';
  expect(
    (
      await request.post(api + 'replan?date=' + date, {
        data: {
          operations: [
            { op: 'create', label: 'Write', start: '09:00', duration: 60 },
            { op: 'create', label: 'Walk', start: '10:00', duration: 30 },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  const versions = async () => (await (await request.get(api + date)).json()).revisions;
  const first = await versions();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const pane = page.getByRole('dialog', { name: 'Alternatives' });
  const edit = async (length: string) => {
    await page.getByTestId('calendar-event').filter({ hasText: 'Write' }).click();
    await page.getByLabel('Duration (minutes)', { exact: true }).fill(length);
    await button('Apply to draft').click();
  };
  const keep = async (name: string) => {
    await pane.getByLabel('Alternative name').fill(name);
    await button('Keep a copy').click();
    await expect(pane).toContainText('Current draft kept');
  };
  await page.goto('/planner?date=' + date);
  await edit('90');
  await button('Alternatives').click();
  await keep('Long morning');
  await button('Return to saved plan').click();
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await edit('45');
  await button('Alternatives').click();
  await expect(button('Use as draft')).toBeDisabled();
  await pane.getByLabel('Alternative name').fill('Long morning');
  await expect(button('Keep a copy')).toBeDisabled();
  await expect(pane.getByRole('alert')).toContainText('different name');
  await keep('Short morning');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Alternatives').click();
  await pane.getByLabel('Alternative to preview').selectOption({ label: 'Long morning' });
  await pane.getByLabel('Compare with').selectOption({ label: 'Short morning' });
  await expect(pane).toContainText('45 min longer');
  await expect(pane).toContainText('10:30 – 11:00');
  expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await button('Use as draft').click();
  await expect(button('2 unsaved changes')).toBeVisible();
  await button('Undo edit').click();
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await button('Redo edit').click();
  await expect(button('2 unsaved changes')).toBeVisible();
  expect(await versions()).toEqual(first);
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const saved = await versions();
  expect(saved).toHaveLength(2);
  expect(saved[0]).toEqual(first[0]);
  expect(saved[1].blocks[0].duration).toBe(90);
  await button('Alternatives').click();
  await pane.getByLabel('Alternative to preview').selectOption({ label: 'Short morning' });
  await expect(pane).toContainText('earlier plan');
  await expect(button('Use as draft')).toBeDisabled();
  await button('Delete copy').click();
  await button('Cancel').click();
  await button('Delete copy').click();
  await button('Delete copy').click();
  await expect(pane.getByLabel('Alternative to preview')).toHaveValue('Long morning');
  await page.keyboard.press('Escape');
  await page.goto('/planner?date=2060-07-13');
  await expect(page.getByTestId('planner-calendar')).toBeVisible();
  await expect(button('Alternatives')).toHaveCount(0);
  expect(await versions()).toEqual(saved);
});
test('storage failure keeps the working draft and explains the problem in Spanish', async ({
  page,
  request,
}) => {
  const date = '2060-07-14';
  await page.addInitScript(() => {
    localStorage.setItem('deepblock.language', 'es');
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('deepblock.plan-alternatives.')) throw new DOMException('QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.goto('/planner?date=' + date);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Añadir bloque').click();
  await page.getByLabel('Nombre', { exact: true }).fill('Paseo');
  await button('Aplicar al borrador').click();
  await button('Alternativas').click();
  await page.getByLabel('Nombre de la alternativa').fill('Mañana');
  await button('Guardar copia').click();
  await expect(page.getByRole('alert')).toContainText('Tu borrador sigue igual');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(button('1 cambio sin guardar')).toBeVisible();
  expect(
    (await (await request.get('http://127.0.0.1:8010/plan/' + date)).json()).revisions[0].blocks,
  ).toHaveLength(0);
});
