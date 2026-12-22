import { readFile } from 'node:fs/promises';
import { expect,test } from './fixtures';

test('standalone capture stays encrypted until preview and requires acceptance',async({page,request})=>{
  const secret='long test passphrase for fixture only';
  const label='Run through the agenda';
  const api='http://127.0.0.1:8010/backlog';
  await page.setViewportSize({width:390,height:844});
  await page.goto('/capture.html');
  await page.getByLabel('New task',{exact:true}).fill(label);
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

test('the optional inbox stores ciphertext and waits for task approval', async({page,request})=>{
  const id='156f214b-7ca1-46c5-8042-b2bcbd6f6901';
  const address='https://inbox.example.test';
  const secret='a separate local test phrase';
  const label='Check the proof';
  let sealed='';
  let removed=false;
  const token='f'.repeat(64);
  await page.route(address+'/**',async route=>{
    const req=route.request();
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, DELETE','access-control-allow-headers':'authorization,content-type'};
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    expect(req.headers().authorization).toBe('Bearer '+token);
    if(req.method()==='POST') {
      sealed=req.postData()!;
      return route.fulfill({headers,json:{id}});
    }
    if(req.method()==='DELETE') {
      expect(req.url()).toBe(address+'/inbox/'+id);
      removed=true;
      return route.fulfill({status:204,headers});
    }
    return route.fulfill({headers,json:req.url().endsWith(id)?JSON.parse(sealed):[id]});
  });
  const connect=async()=>{
    await page.getByText('Optional self-hosted inbox').click();
    await page.getByLabel('Server origin').fill(address);
    await page.getByLabel('Inbox access token').fill(token);
    await page.getByLabel('Passphrase (16+ characters)').fill(secret);
  };
  await page.goto('/capture.html');
  await page.getByLabel('New task',{exact:true}).fill(label);
  await connect();
  await page.getByLabel('Repeat passphrase').fill(secret);
  await page.getByText('Send encrypted task').click();
  await expect(page.getByText('Sent as '+id)).toBeVisible();
  expect(sealed).not.toContain(label);
  expect(sealed).not.toContain(secret);
  await page.goto('/settings');
  await page.getByText('Encrypted transfer',{exact:true}).click();
  await connect();
  await page.getByText('Check inbox').click();
  await page.getByText('Decrypt for review').click();
  await expect(page.getByText(label)).toBeVisible();
  await expect(page.getByRole('button',{name:'Remove from inbox'})).toBeHidden();
  await page.getByText('Accept task').click();
  await expect(page.getByText('Task is in the backlog.')).toBeVisible();
  // Accepting keeps the file for other devices until it is removed explicitly.
  expect(removed).toBe(false);
  await page.getByRole('button',{name:'Remove from inbox'}).click();
  await page.getByRole('button',{name:'Keep file'}).click();
  expect(removed).toBe(false);
  await page.getByRole('button',{name:'Remove from inbox'}).click();
  await page.getByRole('button',{name:'Remove file'}).click();
  await expect(page.getByText('Removed from the inbox.')).toBeVisible();
  expect(removed).toBe(true);
  await expect(page.getByRole('button',{name:'Decrypt for review'})).toHaveCount(0);
  const api='http://127.0.0.1:8010/backlog';
  const task=(await (await request.get(api)).json() as {id:string;label:string}[]).find(t=>t.label===label);
  expect(task).toBeDefined();
  await request.delete(api+'/'+task!.id);
});
