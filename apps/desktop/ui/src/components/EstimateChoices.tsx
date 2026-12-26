import { useTranslation } from 'react-i18next';
import type { Calibration, ProjectEstimate } from '@/lib/api';
import { formatMinutes, formatNumber } from '@/lib/utils';
import { Button } from './ui/button';

type Props = {
  sample: ProjectEstimate;
  project: boolean;
  original: number;
  selected?: Calibration;
  onSelect: (row?: Calibration) => void;
};

export function EstimateChoices({ sample, project, original, selected, onSelect }: Props) {
  const { t } = useTranslation();
  const options = [
    [t('projectTime.finished'), sample.finished],
    [t('projectTime.interruptions'), sample.with_interruptions],
    [t('projectTime.all'), sample],
  ] as const;
  return (
    <div className="grid gap-3">
      <p>{t(project ? 'projectTime.source' : 'projectTime.unassignedSource', sample)}</p>
      <p className="text-muted">{t('projectTime.basis', { time: formatMinutes(original) })}</p>
      <ul className="grid gap-2 sm:grid-cols-3">
        {options.map(([title, row]) => {
          // Older servers only provide the aggregate comparison.
          if (!row) return null;
          const active = selected === row;
          return (
            <li key={title} className="grid content-start gap-1 rounded border border-line p-3" aria-label={title}>
              <h3 className="font-medium">{title}</h3>
              <p className="text-muted">{t('projectTime.coverage', { reported: row.reported, days: row.days })}</p>
              {row.median_ratio === null ? (
                <p>{t('projectTime.insufficient')}</p>
              ) : (
                <>
                  <p>{t('projectTime.ratio', { ratio: formatNumber(row.median_ratio, 2) })}</p>
                  {row.suggested_minutes ? (
                    <Button size="sm" variant="outline" aria-pressed={active}
                      onClick={() => onSelect(active ? undefined : row)}>
                      {t(active ? 'projectTime.restore' : 'projectTime.try', {
                        time: formatMinutes(active ? original : row.suggested_minutes),
                      })}
                    </Button>
                  ) : <p>{t('projectTime.unchanged')}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-muted">{t('projectTime.hint')}</p>
    </div>
  );
}
