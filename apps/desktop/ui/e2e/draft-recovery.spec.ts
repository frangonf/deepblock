import type { Page, Route } from '@playwright/test';
import type { components } from '../src/lib/contract';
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

test('a matching move by another client keeps the draft reason without proposing to remove lunch', async ({ context, page, request }) => {
  test.setTimeout(90_000);
  const date = '2064-08-23';
  const base = 'http://127.0.0.1:8010/plan/';
  const url = '/planner?date=' + date;
  const reason = 'Protect writing time';
  const read = async (): Promise<components['schemas']['DayPlan']> => (await request.get(base + date)).json();
  const save = async (data: components['schemas']['ReplanRequest']) => {
    expect((await request.post(base + 'replan?date=' + date, { data })).ok()).toBe(true);
  };
  await save({ submission_id: 'seed', operations: [{ op: 'create', label: 'Write', start: '09:00', duration: 30 }] });
  await page.goto(url);
  await page.getByRole('button', { name: /^Write 09:00/ }).press('Alt+ArrowDown');
  await page.getByLabel('Draft actions', { exact: true }).click();
  await page.getByLabel('Reason (optional)').fill(reason);

  // Closing a tab can release a paused request. Freeze before aborting so the tab cannot reconcile it.
  let intercept!: (route: Route) => void;
  const blocked = new Promise<Route>(resolve => { intercept = resolve; });
  await page.route('**/plan/replan?**', intercept, { times: 1 });
  await page.getByTestId('planner-commit-replan').click();
  const route = await blocked;
  const attempt: components['schemas']['ReplanRequest'] = route.request().postDataJSON();
  const renderer = await context.newCDPSession(page);
  await renderer.send('Page.setWebLifecycleState', { state: 'frozen' });
  await route.abort();
  await page.close();
  expect((await read()).revisions).toHaveLength(1);
  expect(attempt.submission_id).toBeTruthy();
  expect(attempt.reason).toBe(reason);

  await save({ ...attempt, submission_id: 'peer-move', reason: 'Finish a call' });
  await save({ submission_id: 'peer-lunch', operations: [{ op: 'create', label: 'Lunch', start: '12:00', duration: 30 }] });
  const before = await read();
  const ids = before.change_log.map(entry => entry.details.submission_id);
  expect(ids).toEqual(['seed', 'peer-move', 'peer-lunch']);
  expect(ids).not.toContain(attempt.submission_id);

  const next = await context.newPage();
  await next.goto(url);
  await expect(next.getByRole('button', { name: /^Write 09:15/ })).toBeVisible();
  await expect(next.getByRole('button', { name: /^Lunch 12:00/ })).toBeVisible();
  await next.getByRole('button', { name: 'Recover draft' }).click();
  const conflict = next.getByTestId('planner-draft-conflict');
  await expect(conflict).toContainText('These edits are already in the saved plan.');
  await expect(conflict).toContainText('Copy your reason');
  await expect(conflict.getByRole('button', { name: 'Apply edits to latest plan' })).toHaveCount(0);
  await expect(next.getByTestId('planner-commit-replan')).toBeDisabled();
  await expect(next.getByText('Your last save did go through.')).toHaveCount(0);
  await next.getByRole('button', { name: 'Review draft' }).click();
  const review = next.getByRole('dialog', { name: 'Review changes' });
  await expect(review).toContainText('Draft reason · ' + reason);
  await expect(review).toContainText('No changes.');
  await expect(review.getByText('Removed', { exact: true })).toHaveCount(0);
  await review.getByRole('button', { name: 'View schedule' }).click();
  await expect(review.getByText('Lunch', { exact: true })).toBeVisible();
  expect(await read()).toEqual(before);

  await next.reload();
  await expect(conflict).toContainText('These edits are already in the saved plan.');
  await next.getByLabel('Draft actions', { exact: true }).click();
  await expect(next.getByLabel('Reason (optional)')).toHaveValue(reason);
  await next.getByTestId('planner-discard-draft').click();
  await expect(next.getByText('All changes saved')).toBeVisible();
  await expect(next.getByRole('button', { name: /^Lunch 12:00/ })).toBeVisible();
  expect(await read()).toEqual(before);
});
