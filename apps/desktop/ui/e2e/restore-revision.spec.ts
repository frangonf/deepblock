import { test, expect } from './fixtures';

for (const stale of [false, true]) {
  test(
    stale
      ? 'a newer saved plan invalidates the restore preview'
      : 'restore previews the exact changes and appends a saved version',
    async ({ page, request }) => {
      const date = stale ? '2060-06-02' : '2060-06-01';
      const api = 'http://127.0.0.1:8010/plan/';
      const save = async (operations: unknown[]) => {
        const response = await request.post(api + 'replan?date=' + date, { data: { operations } });
        expect(response.ok()).toBe(true);
        return (await response.json()).revisions;
      };
      const revisions = async () => (await (await request.get(api + date)).json()).revisions;
      const a = await save([{ op: 'create', label: 'Write', start: '09:00', duration: 60 }]);
      const block_id = a[0].blocks[0].id;
      const ab = await save([
        { op: 'update', block_id, start: '11:00' },
        { op: 'create', label: 'Extra', start: '14:30', duration: 30 },
      ]);
      await page.goto('/planner?date=' + date);
      await page.getByText('Show history').click();
      await page.getByRole('button', { name: 'Review changes' }).click();
      const dialog = page.getByRole('dialog', { name: 'Review changes' });
      const button = (name: string) => dialog.getByRole('button', { name, exact: true });
      await dialog.getByRole('slider').press('Home');
      await button('Preview restore').click();
      await expect(dialog).toContainText('Revision B → Revision C');
      await expect(dialog).toContainText('11:00 – 12:00→ 09:00 – 10:00');
      await expect(dialog.getByRole('listitem').filter({ hasText: 'Extra' })).toContainText('Removed');
      await button('Back to history').click();
      expect(await revisions()).toEqual(ab);
      await button('Preview restore').click();
      const commit = button('Save as new revision');
      await expect(commit).toBeEnabled();
      if (stale) {
        const remote = await save([{ op: 'update', block_id, start: '11:15' }]);
        await expect(commit).toBeDisabled();
        await expect(dialog.getByRole('alert')).toContainText('plan changed');
        expect(await revisions()).toEqual(remote);
        return;
      }
      await commit.click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId('calendar-event').filter({ hasText: 'Write' })).toBeVisible();
      const abc = await revisions();
      expect(abc).toHaveLength(3);
      expect(abc.slice(0, 2)).toEqual(ab);
      expect(abc[2].blocks).toEqual(a[0].blocks);
      expect(abc[2].reason).toBe('Restored from revision A');
      await page.getByTestId('calendar-event').filter({ hasText: 'Write' }).click();
      await page.getByLabel('Duration (minutes)', { exact: true }).fill('50');
      await page.getByText('Apply to draft').click();
      await page.getByRole('button', { name: '1 unsaved change' }).click();
      await dialog.getByRole('slider').press('Home');
      await expect(dialog).toContainText('Save or discard your draft');
      await expect(button('Preview restore')).toHaveCount(0);
    },
  );
}

test('choose a prior interval, explain the difference and keep unselected additions', async ({ request, page }) => {
  const date = '2060-06-08';
  const modes: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/plan/restore-revision') && request.method() === 'POST') modes.push(request.postDataJSON().mode);
  });
  const base = 'http://127.0.0.1:8010/plan/';
  async function save(operations: unknown[]) {
    const response = await request.post(base + 'replan?date=' + date, { data: { operations } });
    expect(response.ok()).toBe(true);
    return (await response.json()).revisions;
  }
  const first = await save([{ op: 'create', label: 'Read', start: '08:00', duration: 45 }]);
  const id = first[0].blocks[0].id;
  const before = await save([
    { op: 'update', block_id: id, start: '10:00' },
    { op: 'create', label: 'Call', start: '11:00', duration: 15 },
  ]);
  await page.goto('/planner?date=' + date);
  await page.getByText('Show history').click();
  await page.getByRole('button', { name: 'Review changes' }).click();
  const pane = page.getByRole('dialog');
  const button = (name: string) => pane.getByRole('button', { name, exact: true });
  await pane.getByRole('slider').press('Home');
  await button('Choose blocks to restore').click();
  await expect(pane.getByRole('heading', { name: 'Review changes' })).toBeFocused();
  await expect(pane).toContainText('Saved now · Revision B');
  await expect(pane).toContainText('1 block · 45 min scheduled');
  await expect(button('Preview selection (0)')).toBeDisabled();
  await button('Read').click();
  await expect(pane).toContainText('2h earlier');
  await expect(pane).toContainText('Both use a 24-hour scale');
  const read = pane.getByRole('checkbox', { name: 'Use earlier version of Read' });
  await read.check();
  await expect(pane.getByRole('checkbox', { name: 'Remove Call from this day' })).not.toBeChecked();
  await button('Preview selection (1)').click();
  await expect(pane.getByRole('listitem')).toHaveCount(1);
  await expect(pane).toContainText('Restored selected changes from revision A');
  await button('Edit selection').click();
  await expect(read).toBeChecked();
  await button('Preview selection (1)').click();
  await button('Save as new revision').click();
  await expect(pane).toBeHidden();
  const after = (await (await request.get(base + date)).json()).revisions;
  expect(modes).toEqual(['preview_selected', 'preview_selected', 'commit_selected']);
  expect(after.slice(0, 2)).toEqual(before);
  expect(after[2].blocks).toEqual([first[0].blocks[0], before[1].blocks[1]]);
});
