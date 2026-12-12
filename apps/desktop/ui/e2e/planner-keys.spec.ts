import { test, expect } from './fixtures';

test('jump, navigate, adjust and inspect a draft without losing the selected block', async ({ request, page }) => {
  const date = '2064-05-21';
  const base = 'http://127.0.0.1:8010/plan/';
  const seed = await request.post(base + 'replan?date=' + date, { data: {
    operations: ['Start', 'Reading', 'Review'].map((label, index) => ({
      op: 'create', label, start: ['09:00', '11:00', '17:00'][index], duration: 30,
    })),
  } });
  expect(seed.ok()).toBe(true);
  await page.goto('/planner?date=' + date);
  const current = page.getByTestId('planner-calendar');
  const first = current.getByRole('button', { name: /^Start 09:00/ });
  const last = current.getByRole('button', { name: /^Review 17:00/ });
  await first.focus();
  await page.keyboard.press('/');
  const search = page.getByRole('combobox', { name: /Filter by label/ });
  await expect(search).toBeFocused();
  await search.fill('Re');
  await expect(page.getByRole('option')).toHaveCount(2);
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(last).toBeFocused();
  await last.press('Home');
  await expect(first).toBeFocused();
  await first.press('ArrowDown');
  const reading = current.getByRole('button', { name: /^Reading / });
  await expect(reading).toBeFocused();
  await reading.press('Alt+ArrowDown');
  await expect(reading).toHaveAccessibleName(/^Reading 11:15/);
  await page.keyboard.press('/');
  await search.fill('11:15');
  await search.press('Enter');
  await expect(reading).toBeFocused();
  await reading.press('End');
  await expect(last).toBeFocused();
  await last.press('ArrowUp');
  await expect(reading).toBeFocused();
  await page.keyboard.press('r');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.press('h');
  await expect(page.getByRole('region', { name: 'Plan revisions' })).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.getByRole('region', { name: 'Plan revisions' })).toBeHidden();
  expect(await (await request.get(base + date)).json()).toEqual(await seed.json());
});

test('dense history follows vertical scrolling and keeps the editor reachable', async ({ page, request }) => {
  const date = '2064-05-22';
  const save = 'http://127.0.0.1:8010/plan/replan?date=' + date;
  const seed = await request.post(save, { data: { operations: Array.from({ length: 96 }, (_, i) => ({
    op: 'create', label: 'Task ' + i,
    start: String(Math.floor(i / 4)).padStart(2, '0') + ':' + String((i % 4) * 15).padStart(2, '0'), duration: 15,
  })) } });
  const block = (await seed.json()).revisions[0].blocks[0];
  expect((await request.post(save, { data: { operations: [{ op: 'update', block_id: block.id, label: 'Updated' }] } })).ok()).toBe(true);
  await page.goto('/planner?date=' + date);
  await page.getByRole('button', { name: 'Show history' }).click();
  const old = page.getByRole('region', { name: 'Revision A', exact: true });
  const cards = old.getByTestId('calendar-event');
  await expect(cards.filter({ hasText: 'Task 0' })).toHaveCount(1);
  expect(await cards.count()).toBeLessThan(96);
  const active = page.getByTestId('planner-calendar');
  await expect(active.getByTestId('calendar-event')).toHaveCount(96);
  await active.getByTestId('planner-calendar-column').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(cards.filter({ hasText: 'Task 95' })).toBeInViewport();
  await expect(cards.filter({ hasText: 'Task 0' })).toHaveCount(0);
  await old.getByTestId('planner-calendar-column').evaluate(el => { el.scrollTop = 0; });
  await expect(cards.filter({ hasText: 'Task 0' })).toBeInViewport();
});
