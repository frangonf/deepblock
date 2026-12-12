import { test, expect } from './fixtures';
test('only an explicit feed read changes available time', async ({page}) => {
  let calls = 0;
  await page.route('https://calendar.example.test/view', route => {
    calls++;
    return route.fulfill({ contentType:'text/calendar', headers:{ 'access-control-allow-origin':'*' },
      body:['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:review','SUMMARY:Discuss','DTSTART:20570204T090000','DTEND:20570204T100000','END:VEVENT','END:VCALENDAR'].join('\r\n') });
  });
  await page.goto('/week?date=2057-02-04');
  await page.getByRole('button',{name:'Month',exact:true}).click();
  await expect(page.locator('main h2 a')).toHaveCount(28);
  await page.getByText('Calendar context',{exact:true}).click();
  await page.getByLabel('HTTPS or WebCal feed address').fill('webcal://calendar.example.test/view');
  expect(calls).toBe(0);
  await page.getByText('Fetch once').click();
  await expect(page.getByText(/Discuss/)).toBeVisible();
  expect(calls).toBe(1);
});
