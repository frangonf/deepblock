import { expect, test } from './fixtures';
import { shiftDate } from '../src/lib/local-date';

test('forecast finds the first overloaded deadline and leaves the task and plan unchanged', async ({ request, page }, info) => {
  const api = 'http://127.0.0.1:8010';
  const date = shiftDate('2096-06-04', info.retry * 7);
  const added = await request.post(api + '/backlog', { data: { label: 'Prepare scenario' } });
  const task = (await added.json()).at(-1);
  try {
    const saved = await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: task.status, details: { deadline: date, estimate: 240 } },
    });
    expect(saved.ok()).toBe(true);
    const plan = await request.post(api + '/plan/replan?date=' + date, {
      data: { operations: [{ op: 'create', label: 'Conference', start: '09:00', duration: 300, status: 'confirmed' }] },
    });
    expect(plan.ok()).toBe(true);
    await page.goto('/week?date=' + date);
    await page.getByText('Will my commitments fit?', { exact: true }).click();
    const panel = page.getByRole('region', { name: 'Will my commitments fit?' });
    await expect(panel.getByRole('status')).toContainText('First shortfall');
    await expect(panel.getByRole('status')).toContainText('1h');
    await panel.getByLabel('Keep free each day').fill('30');
    await expect(panel.getByRole('status')).toContainText('1h 30');
    await panel.getByLabel('Minutes left for Prepare scenario').fill('120');
    await expect(panel.getByRole('status')).toContainText('Estimated work fits');
    await panel.getByRole('button', { name: 'Plan task' }).click();
    await expect(page.getByRole('combobox', { name: /Choose or drag a task/ })).toHaveValue(task.id);
    expect(await (await request.get(api + '/backlog')).json()).toEqual(await saved.json());
    expect(await (await request.get(api + '/plan/' + date)).json()).toEqual(await plan.json());
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
