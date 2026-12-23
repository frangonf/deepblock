import {test,expect} from './fixtures';

test('capture returns to the planner and retries a lost reply once with the same ID',async({page,request})=>{
  const date='2065-01-08';
  const base='http://127.0.0.1:8010';
  await page.goto('/planner?date='+date);
  const focus=page.getByRole('button',{name:'Add block',exact:true});
  await focus.focus();
  await page.keyboard.press('Control+Shift+Space');
  const dialog=page.getByRole('dialog',{name:'Quick capture'});
  const input=dialog.getByRole('textbox');
  await expect(input).toBeFocused();
  await input.fill('Keep this interruption');
  let lost=true;
  await page.route('**/api/capture',async route=>{
    if (!lost) return route.continue();
    lost=false;
    await route.fetch();
    await route.abort();
  });
  await input.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('Keep this interruption');
  await dialog.getByRole('button',{name:'Add to backlog'}).click();
  await expect(dialog).toBeHidden();
  await expect(focus).toBeFocused();
  const tasks=await (await request.get(base+'/backlog')).json();
  const matches=tasks.filter((item:{label:string})=>item.label==='Keep this interruption');
  expect(matches).toHaveLength(1);
  await request.delete(base+'/backlog/'+matches[0].id);
  expect((await (await request.get(base+'/plan/'+date)).json()).revisions[0].blocks).toEqual([]);
});
