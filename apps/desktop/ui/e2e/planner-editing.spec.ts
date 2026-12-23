import { expect, test } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

const plan = 'http://127.0.0.1:8010/plan/';
type Saved = { id: string; label: string; start: string; status: string };

async function save(request: APIRequestContext, date: string, operations: object[]): Promise<Saved[]> {
  const response = await request.post(`${plan}replan?date=${date}`, { data: { operations } });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).revisions.at(-1).blocks;
}
const block = (label: string, start: string, more = {}) => ({ op: 'create', label, start, duration: 60, ...more });
const card = (page: Page, label: string) => page.getByTestId('calendar-event').filter({ hasText: label });
const editor = (page: Page) => page.getByTestId('planner-inline-editor');

test('typed changes survive Save, and a retired block leaves the calendar usable', async ({ page, request }) => {
  const date = '2061-03-01';
  await save(request, date, [block('Alpha', '09:00')]);
  await page.goto('/planner?date=' + date);
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Beta');
  await page.getByLabel('Start', { exact: true }).fill('11:00');
  await page.getByText('Apply to draft').click();

  await card(page, 'Beta').click();
  await editor(page).getByLabel('Label', { exact: true }).fill('Beta typed');
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('Apply or cancel the open block, then save.')).toBeVisible();
  await expect(editor(page).getByLabel('Label', { exact: true })).toBeFocused();
  await expect(editor(page).getByLabel('Label', { exact: true })).toHaveValue('Beta typed');

  await page.getByLabel('Draft actions').click();
  await page.getByTestId('planner-discard-draft').click();
  await expect(editor(page)).toHaveCount(0);
  await card(page, 'Alpha').click();
  await expect(editor(page).getByLabel('Label', { exact: true })).toHaveValue('Alpha');
  await editor(page).getByLabel('Label', { exact: true }).fill('Alpha typed');
  await page.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  await expect(card(page, 'Alpha typed')).toBeVisible();
});

test('a draft that outlives its day can be reviewed and discarded', async ({ page, request }) => {
  const date = '2061-04-01';
  await save(request, date, [block('Alpha', '09:00')]);
  await page.clock.setFixedTime(new Date('2061-03-31T12:00:00'));
  await page.goto('/planner?date=' + date);
  await card(page, 'Alpha').click();
  await editor(page).getByLabel('Label', { exact: true }).fill('Late edit');
  await page.getByText('Apply to draft').click();
  await expect(page.getByTestId('planner-commit-replan')).toBeEnabled();

  await page.clock.setFixedTime(new Date('2061-04-02T00:05:00'));
  await page.getByRole('tab', { name: 'List' }).click();
  const notice = page.getByRole('region', { name: 'Unsaved changes from this day' });
  await expect(notice).toBeVisible();
  await expect(page.getByTestId('planner-commit-replan')).toHaveCount(0);
  await expect(page.getByRole('tabpanel')).toContainText('Alpha');
  await expect(page.getByRole('tabpanel')).not.toContainText('Late edit');
  await notice.getByRole('button', { name: 'Review changes' }).click();
  await expect(page.getByRole('dialog')).toContainText('Late edit');
  await page.keyboard.press('Escape');
  await notice.getByRole('button', { name: 'Discard changes' }).click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.includes('planner-draft')))).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('recovery')))).toEqual([]);
});

for (const view of ['calendar', 'list'] as const) {
  test(`renaming a block from the ${view} keeps a status and time saved elsewhere meanwhile`, async ({ page, request }) => {
    const date = view === 'calendar' ? '2061-05-01' : '2061-05-02';
    const [alpha] = await save(request, date, [block('Alpha', '09:00')]);
    await page.goto('/planner?date=' + date);
    if (view === 'calendar') await card(page, 'Alpha').click();
    else {
      await page.getByRole('tab', { name: 'List' }).click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
    }
    await page.getByLabel('Label', { exact: true }).fill('Renamed');
    await save(request, date, [{ op: 'update', block_id: alpha.id, status: 'done', start: '10:00' }]);
    await expect(page.locator('.planner-day-summary')).toContainText('1 completed');
    await page.getByText('Apply to draft').click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    const saved = await (await request.get(plan + date)).json();
    expect(saved.revisions.at(-1).blocks).toMatchObject([{ label: 'Renamed', status: 'done', start: '10:00' }]);
  });
}

test('Up and Down swap two blocks and leave the rest of the day in place', async ({ page, request }) => {
  const date = '2061-06-01';
  await save(request, date, [
    block('Alpha', '09:00'), block('Beta', '10:00', { duration: 30 }),
    block('Call', '15:00', { status: 'confirmed' }), block('Delta', '17:00'), block('Echo', '19:00', { duration: 120 }),
  ]);
  await page.goto('/planner?date=' + date);
  await page.getByRole('tab', { name: 'List' }).click();
  const move = async (label: string, name: string) => {
    const row = page.getByTestId('planner-block').filter({ has: page.getByRole('heading', { name: label }) });
    await row.getByText('More actions').click();
    await row.getByRole('button', { name, exact: true }).click();
  };
  await move('Beta', 'Up');
  await move('Delta', 'Down');
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const saved = await (await request.get(plan + date)).json();
  expect(saved.revisions.at(-1).blocks.map((item: Saved) => `${item.start} ${item.label}`))
    .toEqual(['09:00 Beta', '09:30 Alpha', '15:00 Call', '17:00 Echo', '20:00 Delta']);
});

test('a save error stays with the day that failed', async ({ page, request }) => {
  await save(request, '2061-07-01', [block('Alpha', '09:00')]);
  await save(request, '2061-07-02', [block('Beta', '09:00')]);
  const rename = async (label: string) => {
    await card(page, label).click();
    await editor(page).getByLabel('Label', { exact: true }).fill(label + ' 2');
    await page.getByText('Apply to draft').click();
  };
  await page.goto('/planner?date=2061-07-01');
  await rename('Alpha');
  await page.route('**/plan/replan**', route => route.fulfill({ status: 500, json: { detail: 'Disk full' } }));
  await page.getByTestId('planner-commit-replan').click();
  const error = page.locator('.planner-draft-controls').getByRole('alert');
  await expect(error).toContainText('Disk full');
  await page.keyboard.press('j');
  await rename('Beta');
  await expect(page.getByTestId('planner-commit-replan')).toBeEnabled();
  await expect(error).toHaveCount(0);
  await page.keyboard.press('k');
  await expect(error).toContainText('Disk full');
});

test('Escape cancels a drag without opening the editor', async ({ page, request }) => {
  const date = '2061-08-01';
  await save(request, date, [block('Alpha', '09:00')]);
  await page.goto('/planner?date=' + date);
  await card(page, 'Alpha').scrollIntoViewIfNeeded();
  const box = (await card(page, 'Alpha').boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 32, { steps: 3 });
  await expect(page.getByTestId('calendar-gesture-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByTestId('calendar-gesture-preview')).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await card(page, 'Alpha').click();
  await expect(editor(page)).toBeVisible();
});

test('an unapplied edit is there again after changing day, view, page or zoom', async ({ page, request }) => {
  const date = '2061-09-01';
  const [alpha] = await save(request, date, [block('Alpha', '09:00'), block('Beta', '11:00')]);
  await page.goto('/planner?date=' + date);
  await card(page, 'Alpha').click();
  const label = editor(page).getByLabel('Label', { exact: true });
  await label.fill('Alpha typed');
  const returned = async () => {
    await expect(label).toHaveValue('Alpha typed');
    await expect(editor(page)).toBeFocused();
  };

  await page.getByRole('button', { name: 'Zoom in' }).click();
  await returned();
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page).toHaveURL(/2061-09-02/);
  await expect(editor(page)).toHaveCount(0);
  await save(request, date, [{ op: 'update', block_id: alpha.id, status: 'done' }]);
  await page.goBack();
  await returned();
  await page.reload();
  await returned();
  await page.getByRole('link', { name: 'Notes' }).first().click();
  await expect(page).toHaveURL(/notes/);
  await expect(editor(page)).toHaveCount(0);
  await page.goBack();
  await returned();

  // Another change can be staged from the list. Save still points at the open edit.
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(editor(page)).toHaveCount(0);
  const beta = page.getByTestId('planner-block').filter({ has: page.getByRole('heading', { name: 'Beta' }) });
  await beta.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Beta 2');
  await page.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('Apply or cancel the open block, then save.')).toBeVisible();
  await returned();
  await editor(page).getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const saved = await (await request.get(plan + date)).json();
  expect(saved.revisions.at(-1).blocks).toMatchObject([{ label: 'Alpha typed', status: 'done' }, { label: 'Beta 2' }]);

  await card(page, 'Alpha typed').click();
  await label.fill('Dropped');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(card(page, 'Alpha typed')).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
});

test('a block being added is there again after changing day', async ({ page, request }) => {
  const date = '2061-10-01';
  await save(request, date, [block('Alpha', '09:00')]);
  await page.goto('/planner?date=' + date);
  await card(page, 'Alpha').scrollIntoViewIfNeeded();
  const box = (await card(page, 'Alpha').boundingBox())!;
  await page.mouse.click(box.x + 40, box.y + box.height + 40);
  const label = editor(page).getByLabel('Label', { exact: true });
  await label.fill('New idea');
  await editor(page).getByLabel('Duration (minutes)').fill('45');
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(editor(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(label).toHaveValue('New idea');
  await expect(editor(page).getByLabel('Duration (minutes)')).toHaveValue('45');
  await editor(page).getByText('Apply to draft').click();
  await expect(card(page, 'New idea')).toBeVisible();
});

test('the pop-up editor stays with its day', async ({ page, request }) => {
  const [first, second] = ['2061-11-01', '2061-11-02'];
  const [alpha] = await save(request, first, [block('Alpha', '09:00')]);
  await save(request, second, [block('Beta', '09:00')]);
  await page.goto('/planner?date=' + second);
  await page.getByRole('tab', { name: 'List' }).click();
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(new RegExp(first));
  const dialog = page.getByRole('dialog');
  const label = dialog.getByLabel('Label', { exact: true });

  // Editing a block.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await label.fill('Alpha typed');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(second));
  await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await save(request, first, [{ op: 'update', block_id: alpha.id, status: 'done' }]);
  await page.goForward();
  await expect(label).toHaveValue('Alpha typed');
  await dialog.getByText('Apply to draft').click();
  await expect(dialog).toHaveCount(0);

  // Adding one.
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await label.fill('New idea');
  await dialog.getByLabel('Start', { exact: true }).fill('14:00');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await page.goForward();
  await expect(label).toHaveValue('New idea');
  await page.reload();
  await expect(label).toHaveValue('New idea');
  await dialog.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const days = await Promise.all([first, second].map(async date => (await (await request.get(plan + date)).json()).revisions.at(-1).blocks));
  expect(days).toMatchObject([
    [{ label: 'Alpha typed', status: 'done' }, { label: 'New idea', start: '14:00' }], [{ label: 'Beta' }],
  ]);

  // Cancelling lets go of the text.
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await label.fill('Dropped');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(page.getByTestId('calendar-event')).toHaveCount(2);
  await expect(dialog).toHaveCount(0);
});

test('a planned task keeps its link when its pop-up returns', async ({ page, request }) => {
  const [first, second] = ['2061-11-10', '2061-11-11'];
  const created = await request.post('http://127.0.0.1:8010/backlog', { data: { label: 'Linked task' } });
  expect(created.ok(), await created.text()).toBe(true);
  const task = (await created.json()).findLast((item: { label: string }) => item.label === 'Linked task');
  await page.goto(`/planner?date=${second}`);
  await page.goto(`/planner?date=${first}&scheduleTask=${task.id}`);
  const label = page.getByRole('dialog').getByLabel('Label', { exact: true });
  await expect(label).toHaveValue('Linked task');
  await label.fill('Linked task, part 1');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(second));
  await page.goto(`/planner?date=${first}`);
  await expect(label).toHaveValue('Linked task, part 1');
  await page.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const saved = await (await request.get(plan + first)).json();
  expect(saved.revisions.at(-1).blocks).toMatchObject([{ label: 'Linked task, part 1', metadata: { backlog_task_id: task.id } }]);
});

test('the pop-up keeps its text when the block was deleted elsewhere', async ({ page, request }) => {
  const date = '2061-11-20';
  const [alpha] = await save(request, date, [block('Alpha', '09:00'), block('Beta', '11:00')]);
  await page.goto('/planner?date=' + date);
  await page.getByRole('tab', { name: 'List' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Label', { exact: true }).fill('Alpha typed');
  await save(request, date, [{ op: 'delete', block_id: alpha.id }]);
  await expect(page.locator('.planner-day-summary')).toContainText('1 block');
  await dialog.getByText('Apply to draft').click();
  await expect(dialog.getByRole('alert')).toContainText('no longer in the plan');
  await expect(dialog.getByLabel('Label', { exact: true })).toHaveValue('Alpha typed');
});

// Move the browser's clock. The server keeps the real date, so name the day it means.
async function setNow(page: Page, now: string) {
  await page.unroute('**/plan/today*');
  await page.route('**/plan/today*', route => route.continue({ url: route.request().url().replace('/today', `/${now.slice(0, 10)}`) }));
  await page.clock.setFixedTime(new Date(now));
  // The planner follows the clock once a minute, or as soon as the tab is visible again.
  if (page.url().startsWith('http')) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

for (const from of ['calendar', 'pop-up'] as const) {
  test(`text left in the ${from} when its day ends can move to today`, async ({ page, request }) => {
    const [ended, today] = from === 'calendar' ? ['2061-12-01', '2061-12-02'] : ['2061-12-11', '2061-12-12'];
    await save(request, ended, [block('Alpha', '09:00')]);
    await setNow(page, `${ended}T23:50:00`);
    await page.goto('/planner?date=' + ended);
    if (from === 'calendar') await card(page, 'Alpha').click();
    else {
      await page.getByRole('tab', { name: 'List' }).click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
    }
    const label = page.getByLabel('Label', { exact: true });
    await page.getByText('Block details').click();
    await page.getByLabel('Next action', { exact: true }).fill('Call Sam');
    await label.fill('Alpha typed');

    await setNow(page, `${today}T10:05:00`);
    const notice = page.getByRole('region', { name: 'Text you had not applied' });
    await expect(notice).toContainText('Alpha typed');
    await expect(notice).toContainText('Call Sam');
    await expect(label).toHaveCount(0);
    await notice.getByRole('button', { name: 'Add to today' }).click();
    await expect(page).toHaveURL(new RegExp(today));
    await expect(label).toHaveValue('Alpha typed');
    await expect(page.getByLabel('Start', { exact: true })).toHaveValue('10:15');
    await expect(notice).toHaveCount(0);
    await page.getByText('Apply to draft').click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    const [past, now] = await Promise.all([ended, today].map(async date => (await (await request.get(plan + date)).json()).revisions.at(-1).blocks));
    expect(past).toMatchObject([{ label: 'Alpha' }]);
    expect(now).toMatchObject([{ label: 'Alpha typed', start: '10:15', next_action: 'Call Sam' }]);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.includes('planner-draft')))).toEqual([]);
  });
}

test('text left when a day ends waits until it is discarded', async ({ page, request }) => {
  await save(request, '2061-12-21', [block('Alpha', '09:00')]);
  await setNow(page, '2061-12-21T23:50:00');
  // Without a date in the address the planner itself moves on to the new day.
  await page.goto('/planner');
  await card(page, 'Alpha').click();
  await editor(page).getByLabel('Label', { exact: true }).fill('Alpha typed');
  await setNow(page, '2061-12-22T00:01:00');
  const notice = page.getByRole('region', { name: 'Text you had not applied' });
  await expect(notice).toContainText('21 December 2061 ended');
  await expect(editor(page)).toHaveCount(0);
  await page.reload();
  await notice.getByRole('button', { name: 'Discard text' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add block', exact: true })).toBeEnabled();
  await expect(notice).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`notifications leave the save controls free at ${width}px`, async ({ page, request }) => {
    const date = width === 390 ? '2062-01-02' : '2062-01-01';
    const [alpha] = await save(request, date, [block('Alpha', '09:00')]);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/planner?date=' + date);
    await card(page, 'Alpha').click();
    await editor(page).getByLabel('Label', { exact: true }).fill('Mine');
    await page.getByText('Apply to draft').click();
    // Another window saves first, and this one only hears about it from its own save.
    await page.route('**/plan/replan**', async route => {
      await save(request, date, [{ op: 'update', block_id: alpha.id, status: 'done' }]);
      await route.continue();
    }, { times: 1 });
    await page.getByTestId('planner-commit-replan').click();
    const apply = page.getByRole('button', { name: 'Apply edits to latest plan' });
    const notification = page.locator('[data-sonner-toast]').first();
    await expect(apply).toBeVisible();
    await expect(notification).toBeVisible();
    // Resting the pointer on a notification keeps it open.
    await notification.hover();
    await expect.poll(async () => {
      const [toast, controls] = await Promise.all([notification.boundingBox(), page.locator('.planner-draft-controls').boundingBox()]);
      return toast!.y + toast!.height <= controls!.y;
    }).toBe(true);
    await apply.click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    const saved = await (await request.get(plan + date)).json();
    expect(saved.revisions.at(-1).blocks).toMatchObject([{ label: 'Mine', status: 'done' }]);
  });
}
