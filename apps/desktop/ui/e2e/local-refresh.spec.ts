import { test, expect } from './fixtures';

test('a change from another client updates one month day without a global reload', async ({page,request})=>{
  const date = '2064-07-12';
  const base = 'http://127.0.0.1:8010';
  await page.goto('/week?date=' + date);
  await page.getByRole('button',{name:'Month',exact:true}).click();
  await expect(page.locator('main h2 a')).toHaveCount(31);
  await page.waitForLoadState('networkidle');
  const reads:string[] = [];
  page.on('request',req=>{
    if (req.method() === 'GET' && /\/api\/(plan\/|backlog|config)/.test(req.url())) reads.push(new URL(req.url()).pathname);
  });
  const result = await request.post(base + '/plan/replan?date=' + date, {
    data:{operations:[{op:'create',label:'Edited elsewhere',start:'09:30',duration:30}]},
  });
  expect(result.ok()).toBe(true);
  await expect(page.getByText('Edited elsewhere',{exact:false}).first()).toBeVisible();
  expect(reads).toEqual(['/api/plan/calendar']);
});
