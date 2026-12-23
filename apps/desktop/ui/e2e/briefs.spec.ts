import {test,expect} from './fixtures';
test('a resource plugin needs preview and approval before any matches appear',async({page,request})=>{
  const date='2059-02-02';
  const base='http://127.0.0.1:8010';
  expect((await request.post(base+'/plan/replan?date='+date,{data:{operations:[
    {op:'create',label:'Outline the manuscript',start:'15:00',duration:60},
  ]}})).ok()).toBe(true);
  await page.goto('/planner?date='+date);
  await page.getByText('Prepare a block',{exact:true}).click();
  const address='https://example.test/guide';
  const plugin={version:1,name:'Draft',rules:[{when:{contains:'Outline'},reminder:'Collect sources',resources:[address]}]};
  await page.getByLabel('Preparation rules file').setInputFiles({name:'rules.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plugin))});
  const link=page.getByRole('link',{name:address});
  await expect(link).toHaveCount(0);
  await page.getByText('Use these rules').click();
  await expect(link).toHaveAttribute('href',address);
  await page.reload();
  await page.getByText('Prepare a block',{exact:true}).click();
  await expect(link).toBeVisible();
  await page.getByText('Remove rules').click();
  await expect(link).toHaveCount(0);
});
