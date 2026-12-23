import { WorkspaceFocus } from '@/components/WorkspaceFocus';
import { FocusPin } from './FocusPin';
import { isTauriRuntime } from '@/lib/runtime';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { Block, ClientConfig } from '@/lib/api';
import { formatClock, formatMinutes, parseTime } from '@/lib/utils';

export function focusBlocks(blocks: Block[], minute: number) {
  const upcoming = blocks
    .filter(block => block.status !== 'cancelled' && block.status !== 'done')
    .map(block => ({ block, start: parseTime(block.start) }))
    .sort((a, b) => a.start - b.start);
  return {
    current: upcoming.filter(({ block, start }) => start <= minute && minute < start + block.duration),
    next: upcoming.find(({ start }) => start > minute)?.block,
  };
}

type Props = {
  blocks: Block[];
  date: string;
  timeFormat: ClientConfig['time_format'];
  now: Date;
  disabled: boolean;
  unsaved?: boolean;
  onEdit: (block: Block) => void;
  onComplete: (id: string) => void;
};

export function FocusSummary({ blocks, date, timeFormat, now, disabled, unsaved, onEdit, onComplete }: Props) {
  const { t } = useTranslation();
  const minute = now.getHours() * 60 + now.getMinutes();
  const { current, next } = focusBlocks(blocks, minute);
  const clock = (start: string) => formatClock(new Date(`${date}T${start}:00`), timeFormat, 'numeric');
  return (
    <section aria-label={t('focusView.title')} className="grid gap-2 border-l-2 border-accent pl-3 text-sm">
      {current.length === 0 && <p>{t('focusView.openTime')}</p>}
      {current.map(({ block, start }) => (
        <div key={block.id} className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-56 break-words">
            <span className="text-muted">{t('focusView.now')} </span>
            <strong>{block.label}</strong> · {clock(block.start)}
            <span className="text-muted"> · {t('focusView.remaining', { time: formatMinutes(start + block.duration - minute) })}</span>
            {block.next_action && <p>{block.next_action}</p>}
          </div>
          {isTauriRuntime() && <WorkspaceFocus block={block} disabled={disabled || !!unsaved} />}
          {isTauriRuntime() && <FocusPin block={block} disabled={disabled || !!unsaved} />}
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onComplete(block.id)}>{t('planner.markDone')}</Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onEdit(block)}>{t('focusView.reschedule')}</Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {next && <p className="min-w-0 break-words">{t('planner.next')} {clock(next.start)} · {next.label}</p>}
        <Link className="text-accent underline" to={`/notes?date=${date}`}>{t('focusView.notes')}</Link>
      </div>
    </section>
  );
}
