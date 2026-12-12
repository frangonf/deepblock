import { test,expect } from './fixtures';

test('a late afternoon preview protects the gym until explicitly saved',async ({page,request})=>{
  const date='2059-02-01';
  const base='http://127.0.0.1:8010';
  expect((await request.post(base+'/plan/replan?date='+date,{data:{operations:[
    {op:'create',label:'Draft report',start:'15:00',duration:60},
    {op:'create',label:'Gym',start:'16:00',duration:60},
  ]}})).ok()).toBe(true);
  await page.goto('/planner?date='+date);
  await page.getByText('Replan after an interruption').click();
  await page.getByRole('checkbox',{name:/Draft report/}).check();
  await page.getByLabel('Delay in minutes').fill('50');
  await expect(page.getByText(/→ 17:00/)).toBeVisible();
  await page.getByRole('button',{name:'Add shifts to draft'}).click();
  const saved = async () => (await (await request.get(base+'/plan/'+date)).json()).revisions.at(-1).blocks;
  expect((await saved())[0].start).toBe('15:00');
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const blocks = await saved();
  expect(blocks.find((b:{label:string})=>b.label==='Gym').start).toBe('16:00');
  expect(blocks.find((b:{label:string})=>b.label==='Draft report').start).toBe('17:00');
});
