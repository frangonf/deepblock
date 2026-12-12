import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { getPlan } from '@/lib/api';
import { formatMinutes, shiftDate } from '@/lib/utils';
import type { DraftBlockInput } from './calendarDraft';

export function DayTemplate({ date, onClose, onApply }: {
  date: string;
  onClose: () => void;
  onApply: (inputs: DraftBlockInput[]) => void;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState(() => shiftDate(date, -1));
  const [error, setError] = useState('');
  const valid = !!source && source !== date;
  const plan = useQuery({ queryKey: ['plan', source], queryFn: () => getPlan(source), enabled: valid });
  const blocks = plan.data?.revisions.at(-1)?.blocks.filter(block => block.status !== 'cancelled') ?? [];
  const apply = () => {
    try {
      onApply(blocks.map(({ label, start, duration, type, next_action }) => ({
        label, start, duration, type, next_action,
      })));
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('planner.noSpace'));
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="grid gap-4">
        <DialogTitle>{t('planner.useTemplate')}</DialogTitle>
        <DialogDescription>{t('planner.templateHint')}</DialogDescription>
        <label className="grid gap-2 text-sm">
          {t('planner.sourceDay')}
          <Input type="date" value={source} onChange={event => {
            setSource(event.target.value);
            setError('');
          }} />
        </label>
        {!valid ? <p>{t('planner.otherDay')}</p>
          : plan.isLoading ? <p role="status">{t('planner.loadingPlanner')}</p>
          : plan.error ? <p role="alert">{t('compare.couldNotLoadThisDay')}</p>
          : !blocks.length ? <p>{t('planner.noBlocksPlanned')}</p>
          : <ul className="max-h-60 overflow-y-auto">{blocks.map(block => (
            <li className="break-words py-1 text-sm" key={block.id}>
              {block.start} · {formatMinutes(block.duration)} · {block.label}
            </li>
          ))}</ul>}
        {error && <p role="alert">{error}</p>}
        <Button onClick={apply} disabled={!valid || plan.isFetching || !!plan.error || !blocks.length}>
          {t('planner.applyToDraft')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
