import { useState } from 'react';
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { datasetGeneration } from '@/lib/dataset';
import { invokeTauriCommand } from '@/lib/runtime';
import type { Block } from '@/lib/api';

type Receipt = { previous:number; target:number; at:number };
const key = () => ['workspace-history',datasetGeneration()];

export function WorkspaceFocus({ block, disabled }: { block:Block; disabled:boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [target,set] = useState('');
  const focus = useMutation({
    mutationFn: (number:number)=>invokeTauriCommand<number>('workspace_focus',{block,generation:datasetGeneration(),target:number}),
    onSuccess: (previous,number)=>client.setQueryData<Receipt[]>(key(), (old=[])=>[
      {previous,target:number,at:Date.now()}, ...old.slice(0,9),
    ]),
  });
  return <details className="basis-full">
    <summary className="cursor-pointer">{t('desk.title')}</summary>
    <p className="my-2 text-muted">{t('desk.hint')}</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{ e.preventDefault(); if(!disabled && !focus.isPending) focus.mutate(Number(target)); }}>
      <label>{t('desk.target')}<Input type="number" min={1} max={99} required value={target} onChange={e=>set(e.target.value)}/></label>
      <Button size="sm" disabled={disabled || focus.isPending || !target}>{t('desk.switch')}</Button>
    </form>
    {focus.error && <p role="alert">{t('desk.failed')}</p>}
    <WorkspaceHistory />
  </details>;
}

export function WorkspaceHistory() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const history=useQuery<Receipt[]>({queryKey:key(),queryFn:()=>client.getQueryData<Receipt[]>(key()) ?? [],enabled:false, gcTime:Infinity});
  const undo=useMutation({
    mutationFn:()=>invokeTauriCommand<number>('workspace_focus',{block:null,target:null,generation:datasetGeneration()}),
    onSuccess:()=>client.setQueryData<Receipt[]>(key(),(old=[])=>old.map((r,i)=>i===0?{...r,at:0}:r)),
  });
  if (!history.data?.length) return null;
  return <section className="my-2 text-sm">
    <h3>{t('desk.history')}</h3>
    <ol>{history.data.map((r,i)=><li key={i}>{t('desk.moved',{previous:r.previous,target:r.target})} {!r.at && t('desk.restored')}</li>)}</ol>
    {history.data[0].at>0 && <Button disabled={undo.isPending} variant="outline" size="sm" onClick={()=>undo.mutate()}>{t('desk.undo')}</Button>}
    {undo.error && <p role="alert">{t('desk.failed')}</p>}
  </section>;
}
