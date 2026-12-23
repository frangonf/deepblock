import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { draftNamespace } from '@/lib/dataset';
import { type Block,searchJournal } from '@/lib/api';
import { parsePlugin,prepare,type BriefPlugin } from '@/lib/briefs';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';

const key=()=> 'deepblock:briefs:'+draftNamespace();
function load() {
  try {
    const raw=localStorage.getItem(key());
    return raw ? parsePlugin(raw) : null;
  } catch {return null;}
}
export function Briefs({blocks}:{blocks:Block[]}) {
  const { t }=useTranslation();
  const [open,toggle]=useState(false);
  return <details className="rounded border border-line p-3 text-sm" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary className="cursor-pointer">{t('brief.title')}</summary>
    {open && <Rules blocks={blocks.filter(b=>!['cancelled','done'].includes(b.status))}/>}
  </details>;
}
function Rules({blocks}:{blocks:Block[]}) {
  const { t }=useTranslation();
  const [id,choose]=useState('');
  const [plugin,install]=useState(load);
  const [incoming,preview]=useState<BriefPlugin|null>(null);
  const [failed,fail]=useState(false);
  const active=blocks.find(b=>b.id===id)??blocks[0];
  const save=(value:BriefPlugin|null)=>{
    try {
      if(value) localStorage.setItem(key(),JSON.stringify(value));else localStorage.removeItem(key());
      install(value);preview(null);fail(false);
    } catch {fail(true);}
  };
  return <div className="my-2 grid gap-2">
    <p>{t('brief.hint')}</p>
    <input type="file" accept=".json" aria-label={t('brief.file')} className="max-w-full" disabled={!!incoming} onChange={async event=>{
      const file=event.target.files?.[0];
      event.target.value='';
      if(!file) return;
      try {
        if(file.size>32768) throw new RangeError();
        preview(parsePlugin(await file.text()));fail(false);
      } catch {fail(true);}
    }}/>
    {failed && <p role="alert">{t('brief.failed')}</p>}
    {incoming && <div>
      <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(incoming,null,2)}</pre>
      <Button size="sm" onClick={()=>save(incoming)}>{t('brief.enable')}</Button>
      <Button size="sm" variant="ghost" onClick={()=>preview(null)}>{t('board.cancel')}</Button>
    </div>}
    {plugin && <div className="break-all">{plugin.name} <Button size="sm" variant="ghost" onClick={()=>save(null)}>{t('brief.remove')}</Button></div>}
    {active && <>
      <Select aria-label={t('brief.block')} value={active.id} onChange={e=>choose(e.target.value)}>
        {blocks.map(b=><option key={b.id} value={b.id}>{b.start} · {b.label}</option>)}
      </Select>
      <Lookup key={active.id+active.label} term={active.label}/>
      {plugin && prepare(plugin,active).map((rule,index)=><div className="grid gap-1 border-t border-line pt-2" key={JSON.stringify([active.id,index,rule])}>
        <p>{rule.reminder}</p>
        {rule.search && <Lookup term={rule.search}/>}
        {rule.resources?.map((address,i)=><a className="break-all underline" key={i} target="_blank" rel="noopener noreferrer" href={address}>{new URL(address).href}</a>)}
      </div>)}
    </>}
  </div>;
}
function Lookup({term}:{term:string}) {
  const { t }=useTranslation();
  const search=useMutation({mutationFn:searchJournal});
  const notes=search.data?.filter(hit=>hit.kind==='note').slice(0,5);
  return <div>
    <Button size="sm" variant="outline" className="h-auto max-w-full whitespace-normal break-all" disabled={search.isPending} onClick={()=>search.mutate(term)}>{t('brief.search',{term})}</Button>
    {search.error && <p role="alert">{search.error.message}</p>}
    {notes?.length===0 && <p role="status">{t('journal.empty')}</p>}
    {notes?.map(hit=><Link className="block break-all underline" key={hit.date} to={'/notes?date='+hit.date}>{hit.date} · {hit.text}</Link>)}
  </div>;
}
