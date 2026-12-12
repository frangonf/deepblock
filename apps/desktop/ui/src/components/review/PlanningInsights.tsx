import { useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getContext, getPlan } from '@/lib/api';
import { displayValue } from '@/i18n';
import { shiftDate,formatMinutes } from '@/lib/utils';
import { insights } from '@/lib/insights';
import { Input } from '@/components/ui/input';

export function PlanningInsights({date}:{date:string}) {
  const { t }=useTranslation();
  const [open,toggle]=useState(false);
  return <details className="rounded border border-line p-4" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{t('insights.title')}</summary>
    {open && <Week date={date}/>}
  </details>;
}

function Week({date}:{date:string}) {
  const { t }=useTranslation();
  const [estimate, set]=useState(60);
  const [allowance, reserve]=useState(15);
  const days=useQueries({queries:Array.from({length:7},(_,i)=>{
    const when=shiftDate(date,i-6);
    return {queryKey:['plan',when],queryFn:()=>getPlan(when)};
  })});
  const catalog=useQuery({queryKey:['context'],queryFn:getContext});
  if(days.some(d=>d.error)) return <p role="alert">{t('week.partial')}</p>;
  if(days.some(d=>!d.data)) return <p role="status">{t('review.loadingMultiDayReview')}</p>;
  const r=insights(days.flatMap(d=>d.data?[d.data]:[]));
  const experiment=t('insights.experiment',{minutes:allowance});
  return <div className="mt-3 grid gap-3 text-sm">
    <p>{t('insights.overview',{first:shiftDate(date,-6),last:date,days:r.daysPlanned,time:formatMinutes(r.planned),longest:formatMinutes(r.longest)})}</p>
    <p>{t('insights.changes',{moved:r.moved,dropped:r.dropped})}</p>
    <ul>{r.allocation.map(([id,minutes])=><li key={id}>{id ? catalog.data?.projects.find(p=>p.id===id)?.name ?? t('record.unknown') : t('planner.unassigned')} · {formatMinutes(minutes)}</li>)}</ul>
    <label>{t('insights.estimate')}<Input type="number" min={1} max={1440} value={estimate} onChange={e=>set(Number(e.target.value))}/></label>
    <p className="text-muted">{t('insights.basis')}</p>
    <ul>{r.categories.map(c=><li key={c.type}>
      {displayValue(c.type)} · {formatMinutes(c.minutes)} · {t('insights.reports',{value:c.count})}
      {c.factor!==null && estimate>0 && estimate<=1440 && <> · {t('insights.adjusted',{time:formatMinutes(Math.round(estimate*c.factor))})}</>}
    </li>)}</ul>
    <label>{t('insights.reserve')}<Input type="number" min={0} max={1440} value={allowance} onChange={e=>reserve(Number(e.target.value))}/></label>
    {allowance>=0 && allowance<=1440 && <Link className="underline" to={'/notes?date='+date} state={{date,experiment}}>{experiment}</Link>}
  </div>;
}
