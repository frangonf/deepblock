import type { components } from '../src/lib/contract';
import { expect, test, type APIRequestContext } from './fixtures';

type DayPlan = components['schemas']['DayPlan'];
type BacklogItem = { id: string; label: string; status: string };
type PlanProposal = {
  id: string;
  status: string;
  proposal: { task: BacklogItem; first: string; last: string };
  block_ids: Record<string, string>;
};

const api = 'http://127.0.0.1:8010';
const endpoint = api + '/plan/proposals';
const read = async (request: APIRequestContext, date: string): Promise<DayPlan> =>
  (await request.get(api + '/plan/' + date)).json();

async function propose(request: APIRequestContext, day: number) {
  const first = '2098-10-' + String(day).padStart(2, '0');
  const last = '2098-10-' + String(day + 1).padStart(2, '0');
  const id = crypto.randomUUID();
  const added = await request.post(api + '/backlog', { data: { label: 'Outline ' + first } });
  const base: BacklogItem = (await added.json()).at(-1);
  const updated = await request.patch(api + '/backlog/' + base.id, {
    data: { base, status: base.status, details: { estimate: 120 } },
  });
  const task = (await updated.json()).find((other: BacklogItem) => other.id === base.id);
  const response = await request.post(endpoint, {
    data: {
      first, last, task, agent: 'planning.cli', submission_id: id,
      sessions: [first, last].map(date => ({ date, start: '09:00', duration: 60 })),
    },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as PlanProposal;
}

test('live proposal count, review around a meeting and save only selected times after a lost reply', async ({ request, page }, info) => {
  const count = (await (await request.get(endpoint + '/count')).json()).pending;
  const connected = page.waitForEvent('websocket', socket => socket.url().includes('/ws/events'));
  await page.goto('/backlog');
  await connected;
  const inbox = page.getByRole('link', { name: /Proposals/ });
  await expect(inbox).toBeVisible();
  const { id, proposal: { first, last, task } } = await propose(request, 1 + 2 * info.retry);
  try {
    await expect(inbox).toHaveAccessibleName(new RegExp((count + 1) + ' awaiting review'));
    expect((await read(request, first)).revisions[0].blocks).toHaveLength(0);
    const meeting = await request.post(api + '/plan/replan?date=' + first, {
      data: { operations: [{ op: 'create', label: 'Team check-in', status: 'confirmed', start: '09:00', duration: 30 }] },
    });
    expect(meeting.ok()).toBe(true);
    await inbox.click();
    const card = page.getByRole('article', { name: task.label });
    await expect(card).toContainText('planning.cli');
    await card.getByRole('button', { name: 'Review proposal' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Overlaps Team check-in at 09:00')).toBeVisible();
    await dialog.getByRole('checkbox').nth(1).uncheck();
    await dialog.getByLabel('Start time', { exact: true }).fill('09:30');
    await dialog.getByRole('button', { name: 'Check times' }).click();
    await expect(dialog.getByText(/09:30 – 10:30/)).toBeVisible();
    await expect(dialog.getByText(/Omitted/)).toBeVisible();
    expect((await read(request, first)).revisions.at(-1)?.blocks).toHaveLength(1);
    await page.route('**/plan/proposals/' + id + '/approve', async route => {
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort();
    });
    await dialog.getByRole('button', { name: 'Approve and save' }).click();
    await expect(page.getByText('The saved decision matches your request.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const saved: PlanProposal = await (await request.get(endpoint + '/' + id)).json();
    expect(saved.status).toBe('approved');
    expect((await read(request, first)).revisions.at(-1)?.blocks).toMatchObject([
      { label: 'Team check-in', start: '09:00', status: 'confirmed' },
      { id: saved.block_ids[first], label: task.label, start: '09:30', metadata: { backlog_task_id: task.id } },
    ]);
    expect((await read(request, last)).revisions[0].blocks).toHaveLength(0);
    await page.getByText(/Recent decisions and expired proposals/).click();
    await expect(card).toContainText('Approved');
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});

test('Spanish mobile reviewer rejects a proposal without changing either day', async ({ page, request }, info) => {
  const { id, proposal: { first, last, task } } = await propose(request, 11 + 2 * info.retry);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem('deepblock.language', 'es'));
    await page.goto('/proposals');
    const card = page.getByRole('article', { name: task.label });
    await card.getByRole('button', { name: 'Rechazar' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Rechazar propuesta', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await (await request.get(endpoint + '/' + id)).json()).status).toBe('rejected');
    for (const date of [first, last]) expect((await read(request, date)).revisions[0].blocks).toHaveLength(0);
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
