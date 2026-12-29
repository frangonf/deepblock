import type { components } from '../src/lib/contract';
import { expect, test } from './fixtures';

test('recover only confirmed unscheduled effort and preserve work in other weeks', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const read = async (date: string): Promise<components['schemas']['DayPlan']> =>
    (await request.get(api + '/plan/' + date)).json();
  const task = (await (await request.post(api + '/backlog', { data: { label: 'Recover a chapter' } })).json()).at(-1);
  const completed = '2090-03-06', missed = '2090-03-07', today = '2090-03-08', later = '2090-04-04';
  try {
    expect((await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: task.status, details: { estimate: 360 } },
    })).ok()).toBe(true);
    for (const date of [completed, missed, today, later]) {
      const fields = date === today ? { label: 'Team meeting', status: 'confirmed' } : {
        label: task.label, metadata: { backlog_task_id: task.id },
        ...(date === completed ? { actual_duration: 60 } : {}),
      };
      expect((await request.post(api + '/plan/replan?date=' + date, {
        data: { operations: [{ op: 'create', start: '09:00', duration: 120, ...fields }] },
      })).ok()).toBe(true);
    }
    const original = await Promise.all([completed, missed, later].map(read));
    const meeting = (await read(today)).revisions.at(-1)?.blocks[0];
    await page.clock.setFixedTime(new Date(today + 'T10:00:00'));
    await page.goto('/week?date=' + today);
    await page.getByText('Calendar context', { exact: true }).click();
    await page.getByLabel('Calendar file', { exact: true }).setInputFiles({
      name: 'review.ics', mimeType: 'text/calendar',
      buffer: Buffer.from(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:recovery',
        'SUMMARY:Budget meeting', 'DTSTART:20900308T110000', 'DURATION:PT1H', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')),
    });
    await expect(page.getByText(/Budget meeting/)).toBeVisible();
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    const progress = page.getByRole('region', { name: 'Task progress across all dates' });
    const minutes = progress.getByLabel('Remaining effort in minutes');
    await expect(minutes).toHaveValue('300');
    await expect(progress.getByText('1', { exact: true })).toBeVisible();
    await expect(progress.getByText('2h', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review selected sessions' })).toHaveCount(0);
    await minutes.fill('240');
    await progress.getByRole('button', { name: 'Confirm remaining effort' }).click();
    await expect(progress.getByRole('status')).toHaveText('Still to schedule · 2h');
    const choices = page.getByRole('region', { name: 'Recover unscheduled work' });
    await expect(choices.getByRole('checkbox')).toHaveCount(1);
    await expect(choices.getByRole('link')).toHaveAttribute('href', /start=12%3A00&duration=120/);
    await choices.getByRole('button', { name: 'Balance sessions' }).click();
    await expect(choices.getByRole('checkbox')).toHaveCount(3);
    await choices.getByRole('button', { name: 'Review selected sessions' }).click();
    const dialog = page.getByRole('dialog', { name: 'Review selected sessions' });
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await dialog.getByRole('button', { name: 'Save all sessions' }).click();
    await expect(progress.getByText('4h', { exact: true })).toBeVisible();
    await expect(choices).toHaveCount(0);
    expect(await Promise.all([completed, missed, later].map(read))).toEqual(original);
    expect((await read(today)).revisions.at(-1)?.blocks).toMatchObject([
      meeting, { start: '12:00', duration: 40, metadata: { backlog_task_id: task.id } },
    ]);
    for (const date of ['2090-03-09', '2090-03-10']) {
      expect((await read(date)).revisions.at(-1)?.blocks).toMatchObject([
        { start: '09:00', duration: 40, metadata: { backlog_task_id: task.id } },
      ]);
    }
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});

test('a linked session starting leaves the open review and the confirmed effort in place', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const today = '2090-05-10';
  const task = (await (await request.post(api + '/backlog', { data: { label: 'Edit a chapter' } })).json()).at(-1);
  try {
    expect((await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: task.status, details: { estimate: 240 } },
    })).ok()).toBe(true);
    const linked = { op: 'create', label: task.label, duration: 60, metadata: { backlog_task_id: task.id } };
    expect((await request.post(api + '/plan/replan?date=' + today, {
      data: { operations: [{ ...linked, start: '08:00', actual_duration: 60 }, { ...linked, start: '10:00' }] },
    })).ok()).toBe(true);
    await page.clock.setFixedTime(new Date(today + 'T09:59:00'));
    await page.goto('/week?date=' + today);
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    const progress = page.getByRole('region', { name: 'Task progress across all dates' });
    await progress.getByLabel('Remaining effort in minutes').fill('120');
    await progress.getByRole('button', { name: 'Confirm remaining effort' }).click();
    await page.getByRole('button', { name: 'Review selected sessions' }).click();
    const dialog = page.getByRole('dialog', { name: 'Review selected sessions' });
    const save = dialog.getByRole('button', { name: 'Save all sessions' });
    await expect(save).toBeEnabled();

    await page.clock.setFixedTime(new Date(today + 'T10:00:00'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('Scheduled now')).toHaveCount(1);
    await expect(dialog).toBeVisible();
    await expect(page.getByText('Still to schedule · 1h')).toHaveCount(1);
    await save.click();
    await expect(dialog).toHaveCount(0);
    const plan: components['schemas']['DayPlan'] = await (await request.get(api + '/plan/' + today)).json();
    expect(plan.revisions.at(-1)?.blocks.map(block => [block.start, block.duration])).toEqual([
      ['08:00', 60], ['10:00', 60], ['11:00', 60],
    ]);
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
