import { test, expect } from './fixtures';

// Browser offline emulation also disconnects loopback. Simulate the OS signal
// independently and require actual acknowledgements from the Rust server.
test('offline signals never queue local revisions or Markdown saves for reconnect', async ({ page, request }) => {
  const date = '2064-08-03';
  const base = 'http://127.0.0.1:8010';
  const seed = await request.post(base + '/plan/replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Read offline', start: '09:00', duration: 30 }] },
  });
  expect(seed.ok()).toBe(true);
  const writes: string[] = [];
  page.on('request', r => {
    if (['PUT', 'POST'].includes(r.method()) && /\/api\/(plan\/replan|notes\/)/.test(r.url())) writes.push(r.method());
  });
  await page.goto('/planner?date=' + date);
  const event = page.getByRole('button', { name: /^Read offline 09:00 / });
  await event.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.keyboard.press('Alt+ArrowDown');
  const saved = page.waitForResponse(r => r.url().includes('/plan/replan') && r.ok());
  await page.keyboard.press('Control+s');
  const ack = await (await saved).json();
  expect(ack.revisions).toHaveLength(1);
  const plan = await (await request.get(base + '/plan/' + date)).json();
  expect(plan.revisions).toHaveLength(2);
  expect(plan.revisions[1]).toEqual(ack.revisions[0]);
  expect(plan.revisions[1].blocks[0].start).toBe('09:15');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.goto('/notes?date=' + date);
  const editor = page.getByTestId('notes-editor');
  await expect(editor).toBeEditable();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  const note = page.waitForResponse(r => r.request().method() === 'PUT' && r.ok());
  await editor.fill('Written without internet.');
  await note;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(editor).toHaveValue('Written without internet.');
  expect((await (await request.get(base + '/notes/' + date)).json()).content).toBe('Written without internet.');
  expect(writes).toEqual(['POST', 'PUT']);
});
