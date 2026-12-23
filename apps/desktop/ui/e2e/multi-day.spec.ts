import type { APIRequestContext, Page } from '@playwright/test';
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
  await expect(dialog.getByText('No free slot', { exact: true })).toBeVisible();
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

async function openRepeat(page: Page, request: APIRequestContext, date: string) {
  const seed = await request.post(base + 'replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Sketch', start: '09:00', duration: 30 }] },
  });
  expect(seed.ok()).toBe(true);
  await page.goto('/planner?date=' + date);
  await expect(page.getByRole('button', { name: /^Sketch 09:00/ })).toBeVisible();
  await page.getByLabel('Plan actions', { exact: true }).click();
  await page.getByRole('button', { name: 'Move or repeat a block' }).click();
  return page.getByRole('dialog', { name: 'Move or repeat a block' });
}

// The server saves, then the reply and the next `more` requests are lost.
async function loseReply(page: Page, more = 0) {
  let lost = -1;
  await page.route('**/plan/schedule', async route => {
    if (lost < 0) {
      if (route.request().postDataJSON().mode !== 'commit') return route.continue();
      expect((await route.fetch()).ok()).toBe(true);
    } else if (lost >= more) return route.continue();
    lost += 1;
    await route.abort();
  });
}

const landed = 'These changes did go through. Only the reply was lost.';

for (const kind of ['move', 'repeat']) {
  test(`a ${kind} that lost its reply is recognised`, async ({ request, page }) => {
    const source = kind === 'move' ? '2064-10-01' : '2064-10-11';
    const next = kind === 'move' ? '2064-10-02' : '2064-10-12';
    const dialog = await openRepeat(page, request, source);
    await dialog.getByRole('combobox', { name: 'Action', exact: true }).selectOption(kind);
    await dialog.getByRole('button', { name: 'Preview dates' }).click();
    await loseReply(page);
    await dialog.getByRole('button', { name: 'Save all changes' }).click();
    await expect(page.getByText(landed)).toBeVisible();
    await expect(dialog).toBeHidden();
    const plan = await (await request.get(base + next)).json();
    expect(plan.revisions.at(-1).blocks).toHaveLength(1);
  });
}

test('trying a repeat again shows the saved copies and adds only new dates', async ({ request, page }) => {
  const dialog = await openRepeat(page, request, '2064-11-01');
  await dialog.getByRole('combobox', { name: 'Action', exact: true }).selectOption('repeat');
  await dialog.getByRole('combobox', { name: 'Repeat every' }).selectOption('1');
  await dialog.getByLabel('New occurrences (1–52)').fill('2');
  await dialog.getByRole('button', { name: 'Preview dates' }).click();
  await loseReply(page, 1);
  const save = dialog.getByRole('button', { name: 'Save all changes' });
  await save.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Edit dates' }).click();
  await dialog.getByRole('button', { name: 'Preview dates' }).click();
  await expect(dialog.getByText('Already added at 09:00')).toHaveCount(2);
  await expect(dialog.getByText('Every date already has this block.')).toBeVisible();
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: 'Edit dates' }).click();
  await dialog.getByLabel('New occurrences (1–52)').fill('3');
  await dialog.getByRole('button', { name: 'Preview dates' }).click();
  await expect(dialog.getByText('Already added at 09:00')).toHaveCount(2);
  await save.click();
  await expect(dialog).toBeHidden();
  for (const day of ['02', '03', '04']) {
    const plan = await (await request.get(base + '2064-11-' + day)).json();
    expect(plan.revisions).toHaveLength(1);
    expect(plan.revisions[0].blocks).toHaveLength(1);
  }
});
