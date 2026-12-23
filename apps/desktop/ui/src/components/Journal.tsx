import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useDayPlan } from '@/hooks/use-day-plan';
import { getContext, searchJournal } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function Journal({ date, meeting, append, disabled }: {
  date:string; meeting?:string; append:(text:string)=>void; disabled:boolean;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(!!meeting);
  const search = useMutation({mutationFn:searchJournal});
  const find = (value:string) => { setQuery(value); search.mutate(value); };
  return <details className="mb-3 rounded border border-line p-3" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer">{t('journal.title')}</summary>
    {open && <div className="mt-3 grid gap-3">
      <form className="flex flex-wrap gap-2" onSubmit={e=>{ e.preventDefault(); if(query.trim()) find(query); }}>
        <Input className="min-w-0 flex-1" aria-label={t('journal.hint')} placeholder={t('journal.hint')} value={query} maxLength={240} onChange={e=>setQuery(e.target.value)}/>
        <Button size="sm" disabled={search.isPending || !query.trim()}>{t('journal.search')}</Button>
        <Button type="button" variant="outline" size="sm" onClick={()=>find('[[' + date + ']]')}>{t('journal.backlinks')}</Button>
      </form>
      {search.isError && <p role="alert">{search.error.message}</p>}
      {search.data && !search.data.length && <p role="status">{t('journal.empty')}</p>}
      <ul className="max-h-60 overflow-auto">{search.data?.map(hit => {
        const when = hit.date ?? date;
        const id = encodeURIComponent(hit.id ?? '');
        const href = hit.kind === 'task' ? '/backlog?task='+id : hit.kind === 'note' ? '/notes?date='+when : '/planner?date='+when+'&block='+id;
        return <li className="break-all" key={href}><Link className="underline" to={href}>{hit.date} {hit.text}</Link>
          {hit.kind === 'note' && when !== date && <Button variant="ghost" size="sm" disabled={disabled} onClick={()=>append('[['+when+']]')}>{t('journal.link')}</Button>}
        </li>;
      })}</ul>
      <fieldset disabled={disabled} className="flex flex-wrap gap-2">
        {meeting && <Button variant="outline" size="sm" onClick={()=>append('## '+meeting.replace(/[\r\n]/g,' ')+'\n\n'+t('journal.decision')+'\n\n'+t('journal.follow'))}>{t('journal.meeting',{meeting})}</Button>}
        <Button variant="outline" size="sm" onClick={()=>append('## '+t('journal.decision'))}>{t('journal.decision')}</Button>
        <Button variant="outline" size="sm" onClick={()=>append('- [ ] '+t('journal.follow'))}>{t('journal.follow')}</Button>
        <References date={date} append={append} />
      </fieldset>
      <ProjectLinks find={find} append={append} disabled={disabled}/>
    </div>}
  </details>;
}
function References({date,append}:{date:string;append:(s:string)=>void}) {
  const plan = useDayPlan(date);
  const { t } = useTranslation();
  return plan.data?.revisions.at(-1)?.blocks.map(block=>
    <Button key={block.id} size="sm" variant="ghost" onClick={()=>append('## '+block.label+' [[block:'+date+'/'+block.id+']]')}>{t('journal.block',{label:block.label})}</Button>);
}
function ProjectLinks({find,append,disabled}:{find:(s:string)=>void;append:(s:string)=>void;disabled:boolean}) {
  const { t } = useTranslation();
  const projects = useQuery({queryKey:['context'],queryFn:getContext});
  return <div>{projects.data?.projects.map(p=>
    <span key={p.id}><Button size="sm" variant="outline" disabled={disabled} onClick={()=>append('## '+p.name+' [[project:'+p.id+']]')}>{p.name}</Button>
    <Button size="sm" variant="ghost" onClick={()=>find('[[project:'+p.id+']]')}>{t('journal.project',{name:p.name})}</Button></span>)}</div>;
}
