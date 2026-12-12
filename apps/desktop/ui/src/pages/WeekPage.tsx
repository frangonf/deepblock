import { CalendarContext } from '@/components/CalendarContext';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { availability } from '@/lib/capacity';
import type { Occurrence } from '@/lib/calendar';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { locale } from '@/i18n';
import { getPlan, getBacklog } from '@/lib/api';
import { formatTime, parseTime, formatMinutes, shiftDate, todayString } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function WeekPage() {
  const { t } = useTranslation();
  const [selected, select] = useSelectedDate();
  const monday = shiftDate(selected, -((new Date(selected + 'T12:00:00').getDay() + 6) % 7));
  const [month, setMonth] = useState(false);
  const [events, report] = useState<Occurrence[] | null>([]);
  const [from, setFrom] = useState('09:00');
  const [until, setUntil] = useState('17:00');
  const [choice, choose] = useState('');
  const [target, setTarget] = useState(selected);
  const navigate = useNavigate();
  const backlog = useQuery({queryKey:['backlog'],queryFn:getBacklog});
  const tasks = backlog.data?.filter(item => item.status !== 'done' && !item.details?.waiting &&
    !backlog.data.some(dep => dep.id === item.details?.after && dep.status !== 'done')) ?? [];
  const task = tasks.find(item => item.id === choice);
  const first = month ? selected.slice(0,8) + '01' : monday;
  const dates = Array.from({ length: month ? 31 : 7 }, (_, index) => shiftDate(first, index))
    .filter(date => !month || date.slice(0,7) === first.slice(0,7));
  const refresh = (date: string) => {
    const nextFirst = month ? date.slice(0,8) + '01' : shiftDate(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7));
    if (events?.length && nextFirst !== first) report(null);
    select(date);
  };
  const plans = useQueries({ queries: dates.map(date => ({ queryKey: ['plan', date], queryFn: () => getPlan(date) })) });
  const days = plans.map((plan, index) => ({
    date: dates[index],
    plan,
    blocks: plan.data?.revisions.at(-1)?.blocks.filter(block => block.status !== 'cancelled') ?? [],
  }));
  const minutes = (blocks: { duration: number }[]) => blocks.reduce((sum, block) => sum + block.duration, 0);
  const dayFormat = new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return <div className="grid gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => refresh(month ? shiftDate(first,-1).slice(0,8) + '01' : shiftDate(selected, -7))}>{month ? t('capacity.previous') : t('week.previous')}</Button>
      <Button variant="ghost" onClick={() => refresh(todayString())}>{t('week.current')}</Button>
      <Button variant="outline" onClick={() => refresh(shiftDate(month ? first : selected,dates.length))}>{month ? t('capacity.next') : t('week.next')}</Button>
      <Button variant="outline" aria-pressed={month} onClick={() => {setMonth(!month); if (events?.length) report(null);}}>{month ? t('capacity.week') : t('capacity.month')}</Button>
    </div>
    <CalendarContext first={first} last={dates[dates.length - 1]} report={report}/>
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label>{t('capacity.start')}<Input type="time" value={from} onChange={e => setFrom(e.target.value)}/></label>
      <label>{t('capacity.end')}<Input type="time" value={until} onChange={e => setUntil(e.target.value)}/></label>
      <label>{t('capacity.copy')}<Input type="date" min={todayString()} value={target} onChange={e => setTarget(e.target.value)}/></label>
      <label className="min-w-0 flex-auto">{t('capacity.pick')}
        <Select value={choice} onChange={e => choose(e.target.value)}>
          <option value="">{t('planner.unassigned')}</option>
          {tasks.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </Select>
      </label>
      {task && <span className="cursor-grab break-all rounded border border-line p-2" draggable onDragStart={e => e.dataTransfer.setData('text/deepblock-task',task.id)}>{task.label}</span>}
    </div>
    <p role="status" className="text-sm text-muted">{plans.some(plan => !plan.data || plan.error)
      ? t('week.partial') : t('week.total', { time: formatMinutes(minutes(days.flatMap(day => day.blocks))) })}</p>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {days.map(({ date, plan, blocks }) => {
        const free = availability(blocks, events?.filter(e => e.date === date) ?? [],parseTime(from),parseTime(until));
        const duration = task?.details?.estimate ?? 30;
        const slot = events && task && date >= todayString() && plan.data && !plan.error && free.gaps.find(g => g.duration >= duration);
        const proposal = slot && '/planner?' + new URLSearchParams({date, scheduleTask:task.id,start:formatTime(slot.start),duration:String(duration)});
        return <Card key={date} className="min-w-0" onDragOver={e => { if (proposal) e.preventDefault(); }}
          onDrop={e => { e.preventDefault(); if (proposal && e.dataTransfer.getData('text/deepblock-task') === choice) navigate(proposal); }}>
        <CardContent className="grid gap-3 pt-5">
          <h2 className="font-semibold"><Link aria-current={date === selected ? 'date' : undefined} to={'/planner?date=' + date} className="underline">{dayFormat.format(new Date(date + 'T12:00:00'))}</Link></h2>
          {plan.data && !plan.error && events && from && until && <div className="grid gap-1 text-sm">
            <span>{t('capacity.gap',{time:formatMinutes(free.minutes)})}</span>
            {free.conflict && <span>{t('capacity.conflict')}</span>}
            {proposal && slot ? <Link className="underline" to={proposal}>{t('capacity.offer',{ time:formatTime(slot.start) })}</Link> :
              task && date >= todayString() ? t('capacity.full') : null}
          </div>}
          {plan.error ? <Button variant="outline" onClick={() => void plan.refetch()}>{t('week.retry')}</Button>
            : !plan.data ? <p>{t('planner.loadingPlanner')}</p>
            : blocks.length ? <><p className="text-sm text-muted">{formatMinutes(minutes(blocks))}</p>
              <ol className="grid gap-2">{blocks.map(block => <li key={block.id} className="break-words text-sm"><time className="tabular-nums text-muted">{block.start}</time> {block.label}
                {target >= todayString() && date !== target && <Link className="block underline" to={'/planner?' + new URLSearchParams({
                  date:target, ...(typeof block.metadata.backlog_task_id === 'string' ? {scheduleTask:block.metadata.backlog_task_id}:{schedule:block.label}),
                  start:block.start, duration:String(block.duration),
                })}>{t('capacity.copyDay')}</Link>}</li>)}</ol></>
            : <p className="text-sm text-muted">{t('planner.noBlocksPlanned')}</p>}
          <Link className="text-sm underline" to={'/notes?date=' + date}>{t('app.notes')}</Link>
        </CardContent>
      </Card>;})}
    </div>
  </div>;
}
