import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

test('a new window recovers a closed draft, saves once and clears recovery', async ({ context, page, request }) => {
  const date = '2064-08-19';
  const base = 'http://127.0.0.1:8010/plan/';
  const seed = await request.post(base + 'replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Unfinished', start: '09:00', duration: 30 }] },
  });
  expect(seed.ok()).toBe(true);
  const url = '/planner?date=' + date;
  await page.goto(url);
  await page.getByRole('button', { name: /^Unfinished 09:00/ }).press('Alt+ArrowDown');
  await expect(page.getByRole('button', { name: /^Unfinished 09:15/ })).toBeVisible();
  await page.close();
  const next = await context.newPage();
  await next.goto(url);
  await next.getByRole('button', { name: 'Recover draft' }).click();
  await expect(next.getByRole('button', { name: /^Unfinished 09:15/ })).toBeVisible();
  expect(await (await request.get(base + date)).json()).toEqual(await seed.json());
  await next.getByTestId('planner-commit-replan').click();
  await expect(next.getByTestId('planner-commit-replan')).toBeDisabled();
  await expect.poll(async () => next.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('deepblock.recovery.')))).toEqual([]);
  const plan = await (await request.get(base + date)).json();
  expect(plan.revisions).toHaveLength(2);
  expect(plan.revisions[1].blocks[0].start).toBe('09:15');
});

async function loseReply(page: Page) {
  await page.route('**/plan/replan?**', async route => {
    const saved = await route.fetch();
    expect(saved.ok()).toBe(true);
    await route.abort();
  }, { times: 1 });
}

test('a save that lost its reply is recognised and never repeated', async ({ page, request }) => {
  const date = '2064-08-21';
  await page.goto('/planner?date=' + date);
  await loseReply(page);
  for (const label of ['Interrupted', 'Later']) {
    await page.getByRole('button', { name: 'Add block', exact: true }).click();
    await page.getByLabel('Label', { exact: true }).fill(label);
    await page.getByText('Apply to draft').click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    if (label === 'Interrupted') await expect(page.getByText('Your last save did go through.')).toBeVisible();
  }
  await expect(page.getByTestId('planner-draft-conflict')).toHaveCount(0);
  const plan = await (await request.get('http://127.0.0.1:8010/plan/' + date)).json();
  expect(plan.revisions.at(-1).blocks.map((block: { label: string }) => block.label)).toEqual(['Interrupted', 'Later']);
  expect(plan.revisions).toHaveLength(2);
});

test('a lost acknowledgement is recognised after the window closes', async ({ context, page, request }) => {
  const date = '2064-08-20';
  const base = 'http://127.0.0.1:8010/plan/';
  const seed = await request.post(base + 'replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Interrupted', start: '09:00', duration: 30 }] },
  });
  expect(seed.ok()).toBe(true);
  await page.goto('/planner?date=' + date);
  await page.getByRole('button', { name: /^Interrupted 09:00/ }).press('Alt+ArrowDown');
  // Hold the reply so that this window closes before it can check the plan.
  const saved = new Promise<void>(resolve => page.route('**/plan/replan?**', async route => {
    expect((await route.fetch()).ok()).toBe(true);
    resolve();
  }));
  await page.getByTestId('planner-commit-replan').click();
  await saved;
  await page.close();
  const next = await context.newPage();
  await next.goto('/planner?date=' + date);
  await next.getByRole('button', { name: 'Recover draft' }).click();
  await expect(next.getByText('Your last save did go through.')).toBeVisible();
  await expect(next.getByText('All changes saved')).toBeVisible();
  await expect(next.getByRole('button', { name: /^Interrupted 09:15/ })).toBeVisible();
  expect(await next.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('deepblock.recovery.')))).toEqual([]);
  expect((await (await request.get(base + date)).json()).revisions).toHaveLength(2);
});
