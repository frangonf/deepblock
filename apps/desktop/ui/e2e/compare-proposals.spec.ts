import { expect, test } from './fixtures';
import type { components } from '../src/lib/contract';

type DayPlan = components['schemas']['DayPlan'];
type BacklogItem = { id: string; label: string; status: string };

test('compare agent plans and approve an adjusted session without closing the other proposal', async ({ request, page }, info) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2098-09-' + (20 + info.retry);
  const added = await request.post(api + '/backlog', { data: { label: 'Comparison ' + date } });
  const base: BacklogItem = (await added.json()).at(-1);
  const endpoint = api + '/plan/proposals';
  const pending: string[] = [];
  try {
    const updated = await request.patch(api + '/backlog/' + base.id, {
      data: { base, status: base.status, details: { estimate: 90 } },
    });
    const task = (await updated.json()).find((item: BacklogItem) => item.id === base.id);
    async function propose(agent: string, start: string, duration: number) {
      const response = await request.post(endpoint, {
        data: {
          first: date, last: date, task, agent, submission_id: crypto.randomUUID(),
          sessions: [{ date, start, duration }],
        },
      });
      expect(response.ok()).toBe(true);
      const item: { id: string } = await response.json();
      pending.push(item.id);
      return item.id;
    }
    const early = await propose('morning.agent', '09:00', 90);
    const late = await propose('afternoon.agent', '16:00', 60);
    const meeting = await request.post(api + '/plan/replan?date=' + date, {
      data: { operations: [{ op: 'create', start: '09:00', duration: 30, label: 'Protect this meeting', status: 'confirmed' }] },
    });
    expect(meeting.ok()).toBe(true);
    const readDay = async (): Promise<DayPlan> => (await request.get(api + '/plan/' + date)).json();
    const before = await readDay();
    await page.goto('/proposals');
    const card = page.getByRole('article', { name: task.label }).filter({ hasText: 'morning.agent' });
    await card.getByRole('button', { name: 'Compare proposals' }).click();
    await page.getByLabel('Latest end').fill('16:00');
    const first = page.getByRole('article', { name: 'morning.agent' });
    await expect(first).toContainText('Overlaps Protect this meeting');
    await expect(page.getByRole('article', { name: 'afternoon.agent' })).toContainText('Outside your hours');
    await first.getByRole('button', { name: 'Try adjusted times' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Start time', { exact: true })).toHaveValue('09:30');
    await dialog.getByRole('button', { name: 'Check times' }).click();
    await expect(dialog.getByText(/09:30 – 11:00/)).toBeVisible();
    expect(await readDay()).toEqual(before);
    await dialog.getByRole('button', { name: 'Approve and save' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await (await request.get(endpoint + '/' + early)).json()).status).toBe('approved');
    expect((await (await request.get(endpoint + '/' + late)).json()).status).toBe('pending');
    expect((await readDay()).revisions.at(-1)?.blocks).toMatchObject([
      { start: '09:00', label: 'Protect this meeting' },
      { start: '09:30', label: task.label, duration: 90 },
    ]);
  } finally {
    for (const id of pending) {
      if ((await (await request.get(endpoint + '/' + id)).json()).status === 'pending') {
        await request.post(endpoint + '/' + id + '/reject', { data: {} });
      }
    }
    await request.delete(api + '/backlog/' + base.id);
  }
});
