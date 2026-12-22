import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';

const validId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Props = { send:()=>Promise<string>; receive?:never; ready:boolean } | {send?:never; receive:(data:string)=>Promise<void>;ready:boolean};

export function Inbox({send,receive,ready}:Props) {
  const { t }=useTranslation();
  const [address,setAddress]=useState('');
  const [token,setToken]=useState('');
  const [files,display]=useState<string[]>([]);
  const [current,choose]=useState('');
  const [busy,wait]=useState(false);
  const [message,show]=useState('');
  // The ID awaiting confirmation. Choosing another file withdraws the request.
  const [removing,confirmRemoval]=useState('');
  function reset() { display([]);choose('');confirmRemoval('');show(''); }
  async function request(action:'send'|'list'|'read'|'remove') {
    wait(true);show('');
    try {
      const url=new URL(address);
      if (url.protocol!=='https:' || url.origin!==address || !/^[0-9a-f]{64}$/.test(token)) throw new TypeError();
      const single=action==='read' || action==='remove';
      if(single && !validId.test(current)) throw new TypeError();
      const body=action==='send' && send?await send():undefined;
      const response=await fetch(url.origin+'/inbox'+(single?'/'+current:''),{
        method:action==='remove'?'DELETE':body?'POST':'GET',body,
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(10000),
      });
      if(action==='remove') {
        // Another device may have removed it already.
        if(!response.ok && response.status!==404) throw new TypeError();
        const remaining=files.filter(id=>id!==current);
        display(remaining);choose(remaining[0]??'');confirmRemoval('');
        show(t('inbox.removed'));
        return;
      }
      const reader=response.body?.getReader();
      if(!response.ok || !reader) throw new TypeError();
      const decoder=new TextDecoder();
      let text='';
      for(;;) {
        const {value,done}=await reader.read();
        if(done) break;
        text+=decoder.decode(value,{stream:true});
        if(text.length>32768){await reader.cancel();throw new RangeError();}
      }
      text+=decoder.decode();
      const data=JSON.parse(text);
      if(action==='list') {
        if(!Array.isArray(data)||data.length>500||!data.every(id=>typeof id==='string' && validId.test(id))) throw new TypeError();
        display(data);choose(data[0]??'');
        show(t('inbox.found',{value:data.length}));
      } else if (action==='read' && receive) {
        if(data.kind!=='capture') throw new TypeError();
        await receive(text);
      } else {
        if(!validId.test(data.id)) throw new TypeError();
        show(t('inbox.sent',{id:data.id}));
      }
    } catch {show(t('inbox.error'));}
    finally {wait(false);}
  }
  return <details onToggle={e=>{ if (!e.currentTarget.open) {setToken('');reset();} }}>
    <summary className="cursor-pointer">{t('inbox.title')}</summary>
    <fieldset className="grid min-w-0 gap-2 text-sm" disabled={busy}>
      <p>{t('inbox.hint')}</p>
      <label>{t('inbox.address')}<Input type="url" autoComplete="off" value={address} onChange={e=>{reset();setAddress(e.target.value);}}/></label>
      <label>{t('inbox.token')}<Input type="password" autoComplete="off" value={token} onChange={e=>{reset();setToken(e.target.value);}}/></label>
      <Button variant="outline" type="button" disabled={!address || !token || (!!send && !ready)} onClick={()=>void request(send?'send':'list')}>{send?t('inbox.send'):t('inbox.refresh')}</Button>
      {!!files.length && <>
        <Select aria-label={t('inbox.id')} value={current} onChange={e=>{choose(e.target.value);confirmRemoval('');}}>
          {files.map(id=><option key={id} value={id}>{id}</option>)}
        </Select>
        <Button type="button" disabled={!ready} onClick={()=>void request('read')}>{t('inbox.preview')}</Button>
        {removing===current ? <>
          <p>{t('inbox.removeHint')}</p>
          <Button variant="danger" type="button" onClick={()=>void request('remove')}>{t('inbox.removeConfirm')}</Button>
          <Button variant="outline" type="button" onClick={()=>confirmRemoval('')}>{t('inbox.keep')}</Button>
        </> : <Button variant="outline" type="button" onClick={()=>confirmRemoval(current)}>{t('inbox.remove')}</Button>}
      </>}
      <p className="break-all" role="status">{message}</p>
    </fieldset>
  </details>;
}
