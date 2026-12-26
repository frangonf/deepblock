import { test, expect } from './fixtures';

test('calendar context opens a form without committing', async ({ page, request }) => {
  await page.goto('/week?date=2057-04-04');
  await page.getByText('Calendar context', { exact: true }).click();
  await page.getByLabel('Calendar file').setInputFiles({
    name: 'local.ics', mimeType: 'text/calendar',
    buffer: Buffer.from(['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:event','SUMMARY:Coffee','DTSTART:20570404T141000','DTEND:20570404T143000','END:VEVENT','END:VCALENDAR'].join('\r\n')),
  });
  await expect(page.getByText(/Coffee/)).toBeVisible();
  await page.getByRole('link', { name: 'Copy to planner' }).click();
  await expect(page.getByLabel('Label', { exact: true })).toHaveValue('Coffee');
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('14:10');
  await page.keyboard.press('Escape');
  const response = await request.get('http://127.0.0.1:8010/plan/2057-04-04');
  expect((await response.json()).revisions[0].blocks).toHaveLength(0);
});

function calendar(...events: string[][]) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0',
    ...events.flatMap(fields => ['BEGIN:VEVENT', ...fields, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
}

const weekly = ['UID:series', 'SUMMARY:Coffee', 'DTSTART:20620605T093000', 'DURATION:PT30M', 'RRULE:FREQ=WEEKLY'];
const moved = ['UID:series', 'SUMMARY:Coffee', 'RECURRENCE-ID:20620605T093000', 'DTSTART:20620606T110000', 'DURATION:PT30M'];

test('compare an updated calendar without rewriting copied blocks or meeting notes', async ({ page, request }) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2062-06-05';
  const plan = api + '/plan/' + date;
  const note = api + '/notes/' + date;
  expect((await request.post(api + '/plan/replan?date=' + date, {
    data: { operations: [{ op: 'create', label: 'Coffee with my edits', start: '09:30', duration: 35 }] },
  })).ok()).toBe(true);
  expect((await request.put(note, { data: { content: '# Coffee\nKeep my notes' } })).ok()).toBe(true);
  const original = await (await request.get(plan)).json();
  const markdown = await (await request.get(note)).json();
  const file = (text: string) => ({ name: 'work.ics', mimeType: 'text/calendar', buffer: Buffer.from(text) });
  const compare = async (text: string) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Compare updated file' }).click();
    await (await chooser).setFiles(file(text));
  };

  await page.goto('/week?date=' + date);
  await page.getByText('Calendar context', { exact: true }).click();
  const picker = page.getByLabel('Calendar file', { exact: true });
  await picker.setInputFiles(file(calendar(weekly, ['UID:other', 'SUMMARY:Coffee', 'DTSTART:20620605T130000'],
    ['UID:gone', 'SUMMARY:Review', 'DTSTART:20620605T170000'])));
  const changes = page.getByRole('region', { name: 'Calendar changes' });
  await expect(page.getByRole('link', { name: 'Copy to planner' })).toHaveCount(3);
  const day = page.locator('main h2 a[aria-current="date"]').locator('../..');
  await expect(day.getByText(/ open$/)).toBeVisible();
  await compare(calendar(['UID:other', 'STATUS:CANCELLED']).replace('VERSION:2.0', 'VERSION:2.0\r\nMETHOD:CANCEL'));
  await expect(page.getByText(/Load a full calendar export/)).toBeVisible();
  await expect(day.getByText(/ open$/)).toHaveCount(0);
  await expect(changes).toHaveCount(0);
  // A full refresh must still compare against all three original events.
  const fresh = calendar(weekly, moved, ['UID:other', 'STATUS:CANCELLED']);
  await compare(fresh);
  await expect(changes).toContainText('3 changes in this period');
  await expect(day.getByText(/ open$/)).toBeVisible();
  const move = changes.getByRole('listitem').filter({ hasText: 'Moved' });
  await expect(move).toContainText('2062-06-05 · 09:30');
  await expect(move).toContainText('2062-06-06 · 11:00');
  await expect(move.getByRole('link', { name: 'Review day' })).toHaveAttribute('href', '/planner?date=' + date);
  await expect(changes.getByRole('listitem').filter({ hasText: 'Cancelled by the calendar' })).toContainText('13:00');
  await expect(changes.getByRole('listitem').filter({ hasText: 'No longer listed' })).toContainText('Review');
  await expect(page.getByRole('link', { name: 'Copy to planner' })).toHaveCount(1);
  await compare(fresh);
  await expect(changes).toContainText('No changes found in this period.');
  await page.getByText('Replace calendar', { exact: true }).click();
  await picker.setInputFiles(file(calendar(weekly)));
  await expect(page.getByRole('link', { name: 'Copy to planner' })).toHaveAttribute('href', /date=2062-06-05/);
  await expect(changes).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove calendar' }).click();
  await expect(page.getByRole('link', { name: 'Copy to planner' })).toHaveCount(0);
  expect(await (await request.get(plan)).json()).toEqual(original);
  expect(await (await request.get(note)).json()).toEqual(markdown);
});

test('feed refresh is explicit and compares against the last successful load after a failure', async ({ page }) => {
  let calls = 0;
  await page.route('https://calendar.example.test/team', route => {
    calls++;
    return route.fulfill({
      status: calls === 2 ? 503 : 200,
      contentType: 'text/calendar', headers: { 'access-control-allow-origin': '*' },
      body: calls === 1 ? calendar(weekly) : calendar(weekly, moved),
    });
  });
  await page.goto('/week?date=2062-06-05');
  await page.getByText('Calendar context', { exact: true }).click();
  await page.getByLabel('HTTPS or WebCal feed address').fill('webcal://calendar.example.test/team');
  await page.getByRole('button', { name: 'Fetch once' }).click();
  const refresh = page.getByRole('button', { name: 'Refresh and compare' });
  await expect(refresh).toBeVisible();
  expect(calls).toBe(1);
  await refresh.click();
  await expect(page.getByText(/Could not load the feed/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Copy to planner' })).toHaveCount(0);
  await refresh.click();
  await expect(page.getByRole('region', { name: 'Calendar changes' })).toContainText('Moved');
  expect(calls).toBe(3);
});
