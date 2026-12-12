import './i18n';
import './index.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import { changeLanguage, language } from '@/i18n';
import { seal, saveEnvelope } from '@/lib/exchange';
import { Inbox } from '@/components/Inbox';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

function Capture() {
  const { t }=useTranslation();
  const [label,set]=useState('');
  const [secret,enter]=useState('');
  const [confirm,repeat]=useState('');
  const [busy,wait]=useState(false);
  const [result,show]=useState('');
  const [id,identify]=useState(()=>globalThis.crypto?.randomUUID?.());
  return <main className="mx-auto grid max-w-lg gap-4 p-6">
    <h1 className="text-xl font-semibold">{t('exchange.quick')}</h1>
    <p>{t('exchange.offline')}</p>
    <Button size="sm" variant="outline" onClick={()=>void changeLanguage(language()==='en'?'es':'en')}>{t('settings.language')}</Button>
    <fieldset disabled={busy || !id} className="grid gap-3">
      <label>{t('backlog.newTask')}<Input maxLength={500} value={label} onChange={e=>{set(e.target.value);identify(crypto.randomUUID());show('');}}/></label>
      <label>{t('exchange.passphrase')}<Input type="password" autoComplete="new-password" value={secret} onChange={e=>enter(e.target.value)}/></label>
      <label>{t('exchange.confirm')}<Input type="password" autoComplete="new-password" value={confirm} onChange={e=>repeat(e.target.value)}/></label>
      <Button disabled={!label.trim()||secret.trim().length<16||secret!==confirm} onClick={async()=>{
        wait(true);
        try {
          const data=new TextEncoder().encode(JSON.stringify({id,label:label.trim()}));
          saveEnvelope(await seal('capture',data.buffer,secret));
          enter('');repeat('');show(t('exchange.saved'));
        } catch {show(t('exchange.failed'));}
        finally {wait(false);}
      }}>{t('exchange.create')}</Button>
      <Inbox ready={!!label.trim() && secret.trim().length>=16 && secret===confirm} send={async()=>{
        const data=new TextEncoder().encode(JSON.stringify({id,label:label.trim()}));
        return seal('capture',data.buffer,secret);
      }}/>
    </fieldset>
    <p role="status">{id?result:t('exchange.unsupported')}</p>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Capture/>);
