import { test, expect } from './fixtures';
import { shiftDate, todayString } from '../src/lib/local-date';

test('a project estimate changes only the proposed duration and can be reverted', async ({page,request})=>{
  const api='http://127.0.0.1:8010';
  const base=await (await request.get(api+'/context')).json();
  const project={id:crypto.randomUUID(),ownership:'personal',name:'Estimate evidence'};
  const context=await request.put(api+'/context',{data:{base,catalog:{...base,projects:[...base.projects,project]}}});
  expect(context.ok()).toBe(true);
  for (const n of [-20,-19,-18]){
    const response=await request.post(api+'/plan/replan?date='+shiftDate(todayString(),n),{data:{operations:[
      {op:'create',label:'Past report',start:'10:00',duration:30,project_id:project.id,actual_duration:45},
    ]}});
    expect(response.ok()).toBe(true);
  }
  const task=(await (await request.post(api+'/backlog',{data:{label:'Plan from evidence'}})).json()).at(-1);
  try {
    const saved=await request.patch(api+'/backlog/'+task.id,{data:{
      base:task,status:task.status,details:{project_id:project.id,estimate:40},
    }});
    expect(saved.ok()).toBe(true);
    const date='2068-02-13';
    await page.goto('/week?date='+date);
    await page.getByRole('combobox',{name:/Choose or drag a task/}).selectOption(task.id);
    const proposal=page.getByRole('link',{name:/Propose 09:00/}).first();
    await expect(proposal).toHaveAttribute('href',/duration=40/);
    await page.getByRole('button',{name:'Compare project history'}).click();
    await expect(page.getByText(/3 of 3 project blocks/)).toBeVisible();
    await expect(proposal).toHaveAttribute('href',/duration=40/);
    await page.getByRole('button',{name:/Preview 1/}).click();
    await expect(proposal).toHaveAttribute('href',/duration=60/);
    await page.getByRole('button',{name:/Use original/}).click();
    await expect(proposal).toHaveAttribute('href',/duration=40/);
    const tasks=await (await request.get(api+'/backlog')).json();
    expect(tasks.find((t:{id:string})=>t.id===task.id).details.estimate).toBe(40);
    expect((await (await request.get(api+'/plan/'+date)).json()).revisions[0].blocks).toEqual([]);
  } finally { await request.delete(api+'/backlog/'+task.id); }
});
