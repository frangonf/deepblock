import { test, expect } from './fixtures';

test('review compares a saved block, calendar and linked note lines on request without writing', async ({ request, page }, info) => {
  const api = 'http://127.0.0.1:8010';
  const date = '2092-01-' + (12 + info.retry);
  const planUrl = api + '/plan/' + date;
  const noteUrl = api + '/notes/' + date;
  const created = await request.post(api + '/plan/replan?date=' + date, { data: { operations: [
    { op: 'create', start: '09:00', duration: 60, label: 'Write outline' },
    { op: 'create', start: '11:00', duration: 30, label: 'Pick up book' },
  ] } });
  expect(created.ok()).toBe(true);
  const plan = await (await request.get(planUrl)).json();
  const id = plan.revisions.at(-1).blocks[0].id;
  const content = '## Draft [[block:' + date + '/' + id + ']]\nPrivate reflection\n## 09:15 Meeting\n## 11:00 Other';
  const note = await request.put(noteUrl, { data: { content, base_version: (await (await request.get(noteUrl)).json()).version } });
  expect(note.ok()).toBe(true);
  const before = await (await request.get(planUrl)).json();
  let noteReads = 0;
  page.on('request', req => {
    if (new URL(req.url()).pathname.endsWith('/notes/' + date)) noteReads++;
  });
  await page.goto('/review?date=' + date);
  await page.getByText('Review work context', { exact: true }).click();
  const review = page.getByRole('region', { name: 'Review work context' });
  await review.getByRole('combobox').selectOption({ label: '09:00 · Write outline' });
  await expect(review.getByRole('link', { name: 'Pick up book' })).toHaveCount(0);
  await review.getByLabel('Calendar file', { exact: true }).setInputFiles({
    name: 'local.ics', mimeType: 'text/calendar',
    buffer: Buffer.from(['BEGIN:VCALENDAR', 'VERSION:2.0',
      'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Meeting', 'DTSTART:' + date.replaceAll('-', '') + 'T091500', 'DURATION:PT30M', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:b', 'SUMMARY:Other', 'DTSTART:' + date.replaceAll('-', '') + 'T110000', 'DURATION:PT30M', 'END:VEVENT',
      'END:VCALENDAR'].join('\r\n')),
  });
  await expect(review.getByText('Meeting', { exact: true })).toBeVisible();
  await expect(review.getByText('Other', { exact: true })).toHaveCount(0);
  expect(noteReads).toBe(0);
  await review.getByRole('checkbox', { name: 'Find references in the saved daily note' }).check();
  await expect(review.getByText(/## Draft/)).toBeVisible();
  await expect(review.getByText('Possible meeting reference', { exact: false })).toBeVisible();
  await expect(review).not.toContainText('Private reflection');
  await expect(review).not.toContainText('11:00 Other');
  await review.getByRole('combobox').selectOption({ label: 'Whole day' });
  await expect(review.getByRole('checkbox')).not.toBeChecked();
  await expect(review.getByText(/## Draft/)).toHaveCount(0);
  expect(await (await request.get(planUrl)).json()).toEqual(before);
  expect((await (await request.get(noteUrl)).json()).content).toBe(content);
});
