import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { recoverEffort, sessionDuration, spreadEstimate } from '@/lib/capacity';
import { formatMinutes } from '@/lib/utils';
import { WeeklySessions } from './WeeklySessions';
import { Button } from './ui/button';

type Props = Omit<ComponentProps<typeof WeeklySessions>, 'sessions'> & {
  days: Parameters<typeof recoverEffort>[0];
  limits?: Parameters<typeof recoverEffort>[3];
};

export function RecoveryChoices({ days, limits, ...review }: Props) {
  const { t } = useTranslation();
  const [spread, setSpread] = useState(false);
  const remaining = Math.max(0, review.estimate - review.linked);
  if (!review.recovery) {
    return <WeeklySessions {...review} sessions={spreadEstimate(days, remaining, limits).sessions} />;
  }
  if (!remaining) return null;
  const minimum = sessionDuration(1, limits);
  if (remaining < minimum) {
    return <p className="text-sm">{t('recoverEffort.tooShort', { time: formatMinutes(minimum) })}</p>;
  }
  const sooner = recoverEffort(days, remaining, 'soon', limits);
  const shorter = recoverEffort(days, remaining, 'spread', limits);
  const alternatives = sooner.length !== shorter.length || sooner.some((day, i) => day.date !== shorter[i]?.date || day.duration !== shorter[i]?.duration);
  const sessions = alternatives && spread ? shorter : sooner;
  const missing = remaining - sessions.reduce((sum, item) => sum + item.duration, 0);
  return (
    <section className="grid gap-2 text-sm" aria-label={t('recoverEffort.title')}>
      {alternatives && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" aria-pressed={!spread} onClick={() => setSpread(false)}>
            {t('recoverEffort.soon')}
          </Button>
          <Button size="sm" variant="outline" aria-pressed={spread} onClick={() => setSpread(true)}>
            {t('recoverEffort.spread')}
          </Button>
        </div>
      )}
      {missing > 0 && <p>{t('recoverEffort.missing', { time: formatMinutes(missing) })}</p>}
      {sessions.length > 0 && <WeeklySessions key={sessions === shorter ? 'spread' : 'soon'} {...review} sessions={sessions} />}
    </section>
  );
}
