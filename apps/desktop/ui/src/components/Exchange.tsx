import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { acceptCapture, previewSnapshot, snapshotBytes, type ImportPreview } from '@/lib/api';
import { saveEnvelope, seal, unseal } from '@/lib/exchange';
import { invokeTauriCommand, isTauriRuntime } from '@/lib/runtime';
import { language } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Inbox } from './Inbox';
import { Input } from '@/components/ui/input';

export function Exchange({preview}:{preview:(data:ImportPreview)=>void}) {
  const { t }=useTranslation();
  const client=useQueryClient();
  const [secret,enter]=useState('');
  const [confirm,repeat]=useState('');
  const [busy,wait]=useState(false);
  const [message,show]=useState('');
  const [entry,review]=useState<{id:string;label:string}>();
  async function run(action:()=>Promise<void>){
    wait(true);show('');
    try { await action(); }
    catch { show(t('exchange.failed')); }
    finally { wait(false);enter('');repeat(''); }
  }
  return <details onToggle={e=>{ if (!e.currentTarget.open) {enter('');repeat('');review(undefined);show('');} }}>
    <summary className="cursor-pointer font-medium">{t('exchange.title')}</summary>
    <p className="my-2 text-sm text-muted">{t('exchange.warning')}</p>
    {!isTauriRuntime() && <a className="underline" href="/capture.html" target="_blank" rel="noreferrer">{t('exchange.quick')}</a>}
    {!globalThis.crypto?.subtle ? <p>{t('exchange.unsupported')}</p> :
    <fieldset className="mt-3 grid min-w-0 gap-3 text-sm" disabled={busy}>
      {entry && <>
        <p className="break-all">{entry.label}</p>
        <Button onClick={()=>void run(async()=>{
          await acceptCapture(entry.id,entry.label);
          review(undefined);
          await client.invalidateQueries({queryKey:['backlog']});
          show(t('exchange.imported'));
        })}>{t('exchange.add')}</Button>
        <Button variant="ghost" onClick={()=>review(undefined)}>{t('dataSettings.cancel')}</Button>
      </>}
      {/* Stay mounted during review so the inbox returns with the same file selected. */}
      <div className={entry ? 'hidden' : 'contents'}>
        <label>{t('exchange.passphrase')}<Input type="password" autoComplete="off" value={secret} onChange={e=>enter(e.target.value)}/></label>
        <label>{t('exchange.open')}<Input className="max-w-full" type="file" accept=".json" disabled={secret.trim().length<16} onChange={e=>{
          const file=e.target.files?.[0];
          e.target.value='';
          if(file) void run(async()=>{
            if(file.size>16*1024*1024) throw new RangeError();
            const decoded=await unseal(await file.text(),secret);
            if(decoded.kind==='capture') review(decoded);
            else preview(await previewSnapshot(decoded.data));
          });
        }}/></label>
        <Inbox ready={secret.trim().length>=16} receive={async text=>{
          const decoded=await unseal(text,secret);
          if(decoded.kind!=='capture') throw new TypeError();
          enter('');repeat('');review(decoded);
        }}/>
        <label>{t('exchange.confirm')}<Input type="password" autoComplete="new-password" value={confirm} onChange={e=>repeat(e.target.value)}/></label>
        <Button variant="outline" disabled={secret.trim().length<16 || secret!==confirm} onClick={()=>void run(async()=>{
          const content=await seal('snapshot',await snapshotBytes(),secret);
          if(isTauriRuntime()){
            const saved=await invokeTauriCommand<boolean>('desktop_export_drafts',{content,encrypted:true,language:language()});
            if(!saved) return;
          } else saveEnvelope(content);
          show(t('exchange.saved'));
        })}>{t('exchange.snapshot')}</Button>
      </div>
      <p role="status">{busy?t('planner.saving'):message}</p>
    </fieldset>}
  </details>;
}
