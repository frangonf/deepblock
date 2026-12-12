import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shiftProposal } from '@/lib/revision-proposal';
import type { Block } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { applyDraftUpdate } from './calendarDraft';

export function ShiftProposal({ blocks, apply }: {blocks:Block[]; apply:(edits:{blockId:string;payload:{start:string}}[])=>void}) {
  const { t } = useTranslation();
  const [open,toggle] = useState(false);
  const [selected,setSelected] = useState<string[]>([]);
  const [delay,setDelay] = useState(30);
  const changes = shiftProposal(blocks,selected,delay);
  // Move later blocks first. Reject any preview that would displace a protected block.
  const edits = changes?.map(b => ({blockId:b.id,payload:{start:b.start}})).reverse();
  function safe() {
    try {
      const after = edits?.reduce((all,edit)=>applyDraftUpdate(all,edit.blockId,edit.payload),blocks);
      return after?.every(b=>b.start===(changes?.find(c=>c.id===b.id)?.start ?? blocks.find(c=>c.id===b.id)?.start));
    } catch { return false; }
  }
  const valid = edits && safe();
  return <details onToggle={e=>toggle(e.currentTarget.open)} className="rounded border border-line p-3 text-sm">
    <summary className="cursor-pointer">{t('shift.title')}</summary>
    {open && <>
    <p className="my-2">{t('shift.hint')}</p>
    <label>{t('shift.delay')}<Input type="number" min={1} max={1439} value={delay} onChange={e=>setDelay(Number(e.target.value))}/></label>
    {blocks.filter(b=>['confirmed','proposed'].includes(b.status)).map(b=>
      <label key={b.id} className="my-2 block">
        <input type="checkbox" checked={selected.includes(b.id)} onChange={e=>setSelected(e.target.checked?[...selected,b.id]:selected.filter(id=>id!==b.id))}/>
        {' '}{b.label} · {b.start} {valid && changes?.find(c=>c.id===b.id) && <>→ {changes.find(c=>c.id===b.id)?.start}</>}
      </label>)}
    {selected.length>0 && !valid && <p role="status">{t('shift.blocked')}</p>}
    <Button size="sm" disabled={!valid} onClick={()=>{ if(edits && valid){apply(edits);setSelected([]);} }}>{t('shift.apply')}</Button>
    </>}
  </details>;
}
