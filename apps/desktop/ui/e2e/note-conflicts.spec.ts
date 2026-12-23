import { expect, test } from './fixtures';

test('a concurrent note edit survives reload and requires an explicit resolution', async ({ page, request }) => {
  const date = '2044-07-14';
  const url = 'http://127.0.0.1:8010/notes/' + date;
  const remoteWrite = async (content: string) => {
    expect((await request.put(url, { data: { content } })).ok()).toBe(true);
  };
  await remoteWrite('Starting text');
  await page.goto('/notes?date=' + date);
  const editor = page.getByTestId('notes-editor');
  await expect(editor).toHaveValue('Starting text');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/notes/' + date, async route => {
    if (route.request().method() === 'PUT') await gate;
    await route.continue();
  });
  const firstSave = page.waitForRequest(r => r.method() === 'PUT');
  await editor.fill('Local text');
  await firstSave;
  const rejected = page.waitForResponse(r => r.request().method() === 'PUT');
  try { await remoteWrite('Remote text'); } finally { release(); }
  expect((await rejected).status()).toBe(409);
  await expect(page.getByText('Autosave paused')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await expect(editor).toHaveValue('Local text');
  await expect(page.getByRole('alert')).toContainText('Remote text');
  expect((await (await request.get(url)).json()).content).toBe('Remote text');
  await editor.fill('Combined text');
  await page.getByRole('button', { name: 'Replace saved text with my draft' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  expect((await (await request.get(url)).json()).content).toBe('Combined text');
});

test('typing inside a note keeps the cursor in place', async ({ page, request }) => {
  const date = '2044-07-15';
  const url = 'http://127.0.0.1:8010/notes/' + date;
  expect((await request.put(url, { data: { content: 'start finish' } })).ok()).toBe(true);
  await page.goto('/notes?date=' + date);
  const editor = page.getByTestId('notes-editor');
  await expect(editor).toHaveValue('start finish');
  await editor.press('ControlOrMeta+Home');
  for (let i = 0; i < 6; i++) await editor.press('ArrowRight');
  await page.keyboard.type('one two ', { delay: 20 });
  await expect(editor).toHaveValue('start one two finish');
  // The autosave reply must leave the cursor alone too.
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.keyboard.type('three four ');
  await expect(editor).toHaveValue('start one two three four finish');
  await expect.poll(async () => (await (await request.get(url)).json()).content).toBe('start one two three four finish');
});
