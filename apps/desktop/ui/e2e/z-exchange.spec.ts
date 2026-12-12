import { readFile } from 'node:fs/promises';
import { expect,test } from './fixtures';

test('standalone capture stays encrypted until preview and requires acceptance',async({page,request})=>{
  const secret='long test passphrase for fixture only';
  const label='Run through the agenda';
  const api='http://127.0.0.1:8010/backlog';
  await page.setViewportSize({width:390,height:844});
  await page.goto('/capture.html');
  await page.locator('input:not([type=password])').fill(label);
  await page.getByLabel('Passphrase (16+ characters)').fill(secret);
  await page.getByLabel('Repeat passphrase').fill(secret);
  const pending=page.waitForEvent('download');
  await page.getByText('Save encrypted task').click();
  const file=await (await pending).path();
  expect(await readFile(file,'utf8')).not.toContain(label);
  await page.goto('/settings');
  await page.getByText('Encrypted transfer',{exact:true}).click();
  const load=async(passphrase:string)=>{
    await page.getByLabel('Passphrase (16+ characters)').fill(passphrase);
    await page.getByLabel('Open encrypted file').setInputFiles(file);
  };
  await load(secret+'wrong');
  await expect(page.getByText(/Transfer failed/)).toBeVisible();
  await load(secret);
  await expect(page.getByText(label)).toBeVisible();
  const tasks=async()=>await (await request.get(api)).json() as {id:string;label:string}[];
  expect((await tasks()).some(t=>t.label===label)).toBe(false);
  await page.getByText('Accept task').click();
  await expect(page.getByText('Task is in the backlog.')).toBeVisible();
  const task=(await tasks()).find(t=>t.label===label);
  expect(task).toBeDefined();
  await request.delete(api+'/'+task!.id);
});

test('tampering prevents preview and a valid snapshot still needs confirmation',async({page})=>{
  const secret='another long test passphrase';
  await page.goto('/settings');
  await page.getByText('Encrypted transfer',{exact:true}).click();
  const pass=page.getByLabel('Passphrase (16+ characters)');
  await pass.fill(secret);
  await page.getByLabel('Repeat passphrase').fill(secret);
  const download=page.waitForEvent('download');
  await page.getByText('Save encrypted snapshot').click();
  const path=await (await download).path();
  const box=JSON.parse(await readFile(path,'utf8'));
  box.kind='capture';
  await pass.fill(secret);
  const picker=page.getByLabel('Open encrypted file');
  await picker.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(box))});
  await expect(page.getByText(/Transfer failed/)).toBeVisible();
  await pass.fill(secret);
  await picker.setInputFiles(path);
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await page.keyboard.press('Escape');
});
