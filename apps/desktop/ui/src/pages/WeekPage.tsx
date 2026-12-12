import { CalendarContext } from '@/components/CalendarContext';
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { locale } from '@/i18n';
import { getPlan } from '@/lib/api';
import { formatMinutes, shiftDate, todayString } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function WeekPage() {
  const { t } = useTranslation();
  const [selected, select] = useSelectedDate();
  const monday = shiftDate(selected, -((new Date(selected + 'T12:00:00').getDay() + 6) % 7));
  const dates = Array.from({ length: 7 }, (_, index) => shiftDate(monday, index));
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
      <Button variant="outline" onClick={() => select(shiftDate(selected, -7))}>{t('week.previous')}</Button>
      <Button variant="ghost" onClick={() => select(todayString())}>{t('week.current')}</Button>
      <Button variant="outline" onClick={() => select(shiftDate(selected, 7))}>{t('week.next')}</Button>
    </div>
    <CalendarContext first={monday} last={dates[6]} />
    <p role="status" className="text-sm text-muted">{plans.some(plan => !plan.data || plan.error)
      ? t('week.partial') : t('week.total', { time: formatMinutes(minutes(days.flatMap(day => day.blocks))) })}</p>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {days.map(({ date, plan, blocks }) => <Card key={date} className="min-w-0">
        <CardContent className="grid gap-3 pt-5">
          <h2 className="font-semibold"><Link aria-current={date === selected ? 'date' : undefined} to={'/planner?date=' + date} className="underline">{dayFormat.format(new Date(date + 'T12:00:00'))}</Link></h2>
          {plan.error ? <Button variant="outline" onClick={() => void plan.refetch()}>{t('week.retry')}</Button>
            : !plan.data ? <p>{t('planner.loadingPlanner')}</p>
            : blocks.length ? <><p className="text-sm text-muted">{formatMinutes(minutes(blocks))}</p>
              <ol className="grid gap-2">{blocks.map(block => <li key={block.id} className="break-words text-sm"><time className="tabular-nums text-muted">{block.start}</time> {block.label}</li>)}</ol></>
            : <p className="text-sm text-muted">{t('planner.noBlocksPlanned')}</p>}
          <Link className="text-sm underline" to={'/notes?date=' + date}>{t('app.notes')}</Link>
        </CardContent>
      </Card>)}
    </div>
  </div>;
}
