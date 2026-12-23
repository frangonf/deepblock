import { expect, type APIRequestContext, type Page } from './fixtures';

export async function planScene(request: APIRequestContext, date: string, revise = false) {
  const save = async (operations: unknown[], reason: string) => {
    const response = await request.post('http://127.0.0.1:8010/plan/replan?date=' + date, {
      data: { operations, reason },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  // A retry can reuse the same isolated server and already seeded day.
  const response = await request.get('http://127.0.0.1:8010/plan/' + date);
  expect(response.ok()).toBe(true);
  const existing = await response.json();
  const initial = existing.revisions[0].blocks.length
    ? existing
    : await save(
        [
          { op: 'create', label: 'Outline', start: '08:00', duration: 60, type: 'focus' },
          { op: 'create', label: 'Call', start: '09:00', duration: 30, status: 'confirmed' },
          { op: 'create', label: 'Coffee', start: '09:30', duration: 15, type: 'break' },
          { op: 'create', label: 'Inbox', start: '09:45', duration: 15 },
          { op: 'create', label: 'Deep work', start: '10:00', duration: 90, type: 'focus' },
          { op: 'create', label: 'Walk', start: '11:30', duration: 30, type: 'break' },
        ],
        revise ? 'Plan inicial' : 'Morning plan',
      );
  if (revise && initial.revisions.length === 1) {
    await save(
      [{ op: 'update', block_id: initial.revisions[0].blocks[4].id, duration: 120 }],
      'Más tiempo para escribir',
    );
  }
}

export async function openScene(page: Page, date: string, language: 'en' | 'es', mode: 'light' | 'dark') {
  await page.clock.setFixedTime(new Date('2062-02-01T08:30:00Z'));
  await page.addInitScript((lang) => localStorage.setItem('deepblock.language', lang), language);
  await page.goto('/planner?date=' + date);
  await expect(page.getByTestId('planner-calendar')).toBeVisible();
  await page.evaluate(async (theme) => {
    document.documentElement.dataset.mode = theme;
    document.documentElement.dataset.palette = 'rust';
    await document.fonts.ready;
  }, mode);
}
