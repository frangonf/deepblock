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
