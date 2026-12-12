import { test, expect } from './fixtures';

const base = 'http://127.0.0.1:8010/plan/';

test('skip an occupied repeat, then move the original into a flexible opening', async ({ request, page }) => {
  const source = '2064-09-10';
  const date = '2064-09-11';
  const seed = await request.post(base + 'replan?date=' + source, {
    data: { operations: [{ op: 'create', label: 'Sketch', start: '09:00', duration: 30 }] },
  });
  const calendar = await request.post(base + 'replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Visit', start: '09:00', duration: 45, metadata: { fixed_time: true } }] },
  });
  expect(seed.ok() && calendar.ok()).toBe(true);
  await page.goto('/planner?date=' + source);
  const open = async () => {
    await page.getByLabel('Plan actions', { exact: true }).click();
    await page.getByRole('button', { name: 'Move or repeat a block' }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Move or repeat a block' });
  await expect(page.getByRole('button', { name: /^Sketch 09:00/ })).toBeVisible();
  await open();
  await dialog.getByRole('combobox', { name: 'Action', exact: true }).selectOption('repeat');
  await dialog.getByRole('combobox', { name: 'Repeat every' }).selectOption('1');
  await dialog.getByRole('button', { name: 'Preview dates' }).click();
  const save = dialog.getByRole('button', { name: 'Save all changes' });
  await expect(dialog.getByText('No free slot or already scheduled')).toBeVisible();
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: 'Skip ' + date }).click();
  await expect(save).toBeEnabled();
  expect(await (await request.get(base + date)).json()).toEqual(await calendar.json());
  await save.click();
  await expect(dialog).toBeHidden();
  for (const repeated of ['2064-09-12', '2064-09-13']) {
    const plan = await (await request.get(base + repeated)).json();
    expect(plan.revisions[0].blocks[0].label).toBe('Sketch');
  }
  await open();
  await dialog.getByLabel('Find the first free slot').check();
  await dialog.getByLabel('Latest start').fill('10:00');
  await dialog.getByRole('button', { name: 'Preview dates' }).click();
  await expect(dialog.getByText('09:45 – 10:15')).toBeVisible();
  expect(await (await request.get(base + source)).json()).toEqual(await seed.json());
  await save.click();
  await expect(dialog).toBeHidden();
  const from = await (await request.get(base + source)).json();
  const to = await (await request.get(base + date)).json();
  expect(from.revisions[1].blocks).toHaveLength(0);
  expect(to.revisions[1].blocks[1]).toMatchObject({ label: 'Sketch', start: '09:45', id: from.revisions[0].blocks[0].id });
});
