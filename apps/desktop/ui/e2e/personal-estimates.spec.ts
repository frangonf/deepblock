import { test, expect } from './fixtures';
import { shiftDate, todayString } from '../src/lib/local-date';

test('a voluntary interruption report unlocks an optional allowance without rewriting the task', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const base = await (await request.get(api + '/context')).json();
  const project = { id: crypto.randomUUID(), ownership: 'personal', name: 'Practice analysis' };
  const context = await request.put(api + '/context', {
    data: { base, catalog: { ...base, projects: [...base.projects, project] } },
  });
  expect(context.ok()).toBe(true);
  const label = 'Timing sample ' + project.id;
  const today = todayString();
  for (const n of [-27, -26, -25]) {
    const date = shiftDate(today, n);
    const response = await request.post(api + '/plan/replan?date=' + date, { data: { operations: [
      { op: 'create', label, start: '03:00', duration: 30, project_id: project.id },
    ] } });
    expect(response.ok()).toBe(true);
    const block = (await response.json()).revisions.at(-1).blocks.find((b: { label: string }) => b.label === label);
    if (n === -25) {
      await page.goto('/review?date=' + date);
      await page.getByRole('button', { name: 'Record outcome for ' + label }).click();
      await page.getByLabel('Actual minutes', { exact: true }).fill('45');
      await page.getByLabel('Interruption minutes', { exact: true }).fill('15');
      await page.getByLabel('Completion', { exact: true }).selectOption('true');
      await page.getByRole('button', { name: 'Save outcome' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.getByText(/Interruptions · 15 min/)).toBeVisible();
    } else {
      const report = await request.patch(api + '/blocks/' + block.id + '/outcome?date=' + date, {
        data: { actual_duration: 45, interruption_minutes: 15, completed: true },
      });
      expect(report.ok()).toBe(true);
    }
  }
  const task = (await (await request.post(api + '/backlog', { data: { label: 'New practice' } })).json()).at(-1);
  try {
    const saved = await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: task.status, details: { project_id: project.id, estimate: 40 } },
    });
    expect(saved.ok()).toBe(true);
    const date = '2068-05-09';
    await page.goto('/week?date=' + date);
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    const slot = page.getByRole('link', { name: /Propose 09:00/ }).first();
    await page.getByRole('button', { name: 'Compare project history' }).click();
    await expect(slot).toHaveAttribute('href', /duration=40/);
    const allowance = page.getByRole('listitem', { name: /interruption/ });
    await allowance.getByRole('button', { name: /Preview/ }).click();
    await expect(slot).toHaveAttribute('href', /duration=80/);
    await page.getByRole('button', { name: 'Close comparison' }).click();
    await expect(slot).toHaveAttribute('href', /duration=40/);
    const tasks = await (await request.get(api + '/backlog')).json();
    expect(tasks.find((t: { id: string }) => t.id === task.id).details.estimate).toBe(40);
    expect((await (await request.get(api + '/plan/' + date)).json()).revisions[0].blocks).toEqual([]);
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
