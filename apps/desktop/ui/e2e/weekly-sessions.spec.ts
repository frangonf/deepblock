import type { components } from '../src/lib/contract';
import { expect, test } from './fixtures';

test('reviewing a week skips a fixed meeting and saves only checked sessions even if the reply is lost', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const days = ['2088-04-05', '2088-04-06', '2088-04-07', '2088-04-08'];
  const read = async (date: string): Promise<components['schemas']['DayPlan']> =>
    (await request.get(api + '/plan/' + date)).json();
  const meeting = await request.post(api + '/plan/replan?date=' + days[0], {
    data: { operations: [{ op: 'create', label: 'Meeting', start: '09:00', duration: 60, status: 'confirmed' }] },
  });
  expect(meeting.ok()).toBe(true);
  const created = await request.post(api + '/backlog', { data: { label: 'Write a chapter' } });
  const task = (await created.json()).at(-1);
  try {
    expect((await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: task.status, details: { estimate: 180 } },
    })).ok()).toBe(true);
    const modes: string[] = [];
    await page.route('**/plan/sessions', async route => {
      const mode = route.request().postDataJSON().mode;
      modes.push(mode);
      if (mode === 'preview') return route.continue();
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort();
    });
    await page.goto('/week?date=' + days[0]);
    await page.getByLabel('Protect time after').fill('10:00');
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    await page.getByText('Preview sessions across days').click();
    const options = page.getByRole('checkbox');
    await expect(options).toHaveCount(3);
    await options.nth(1).uncheck();
    await expect(page.getByText('2h selected · 1h remaining')).toBeVisible();
    await page.getByRole('button', { name: 'Review selected sessions' }).click();
    const dialog = page.getByRole('dialog', { name: 'Review selected sessions' });
    const save = dialog.getByRole('button', { name: 'Save all sessions' });
    await expect(save).toBeEnabled();
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    expect(modes).toEqual(['preview']);
    for (const date of days.slice(1)) expect((await read(date)).revisions.at(-1)?.blocks).toHaveLength(0);

    await save.click();
    await expect(page.getByText('These changes did go through. Only the reply was lost.')).toBeVisible();
    expect(modes).toEqual(['preview', 'commit']);
    expect(await read(days[0])).toEqual(await meeting.json());
    expect((await read(days[2])).revisions.at(-1)?.blocks).toHaveLength(0);
    for (const date of [days[1], days[3]]) {
      const blocks = (await read(date)).revisions.at(-1)?.blocks;
      expect(blocks).toMatchObject([{ label: task.label, start: '09:00', duration: 60, metadata: { backlog_task_id: task.id } }]);
    }
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
