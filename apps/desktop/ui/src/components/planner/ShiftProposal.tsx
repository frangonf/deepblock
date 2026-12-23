import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { shiftProposal } from '@/lib/revision-proposal';
import type { Block } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { blockTime } from './DayOverview';
import { todayString, parseTime } from '@/lib/utils';
import { isFixed, applyDraftUpdate } from './calendarDraft';

export function ShiftProposal({
  date,
  format,
  blocks,
  apply,
}: {
  date: string;
  format: '12h' | '24h';
  blocks: Block[];
  apply: (edits: { blockId: string; payload: { start: string } }[]) => void;
}) {
  const { t } = useTranslation();
  const clock = (start: string) => blockTime(parseTime(start), format);
  const [open, toggle] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [delay, setDelay] = useState(30);
  const eligible = blocks.filter((b) => ['confirmed', 'proposed'].includes(b.status) && !isFixed(b));
  const active = selected.filter((id) => eligible.some((b) => b.id === id));
  const changes = shiftProposal(blocks, active, delay);
  // Move later blocks first. Reject any preview that would displace a protected block.
  const proposed = new Map(changes?.map((item) => [item.id, clock(item.start)]));
  const edits = changes?.map((b) => ({ blockId: b.id, payload: { start: b.start } })).reverse();
  function safe() {
    try {
      const after = edits?.reduce((all, edit) => applyDraftUpdate(all, edit.blockId, edit.payload), blocks);
      return after?.every(
        (b) =>
          b.start ===
          (changes?.find((c) => c.id === b.id)?.start ?? blocks.find((c) => c.id === b.id)?.start),
      );
    } catch {
      return false;
    }
  }
  const valid = edits && safe();
  return (
    <details
      onToggle={(e) => toggle(e.currentTarget.open)}
      className="rounded border border-line p-3 text-sm"
    >
      <summary className="cursor-pointer">{t('shift.title')}</summary>
      {open && (
        <>
          <p className="my-2">{t('shift.hint')}</p>
          <label>
            {t('shift.delay')}
            <Input
              type="number"
              min={1}
              max={1439}
              value={delay}
              onChange={(e) => setDelay(Number(e.target.value))}
            />
          </label>
          <Button
            className="my-2"
            size="sm"
            variant="outline"
            onClick={() => {
              const now = new Date();
              const cut = date === todayString() ? now.getHours() * 60 + now.getMinutes() : 0;
              setSelected(eligible.filter((b) => parseTime(b.start) >= cut).map((b) => b.id));
            }}
          >
            {t('guard.remaining')}
          </Button>
          {blocks
            .filter((b) => ['confirmed', 'proposed'].includes(b.status))
            .map((b) => (
              <label key={b.id} className="my-2 block">
                <input
                  type="checkbox"
                  disabled={isFixed(b)}
                  checked={active.includes(b.id)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, b.id] : selected.filter((id) => id !== b.id))
                  }
                />{' '}
                {b.label} · {clock(b.start)} {isFixed(b) && t('guard.fixed')}{' '}
                {valid && proposed.has(b.id) && <>→ {proposed.get(b.id)}</>}
              </label>
            ))}
          {active.length > 0 && !valid && <p role="status">{t('shift.blocked')}</p>}
          <Button
            size="sm"
            disabled={!valid}
            onClick={() => {
              if (edits && valid) {
                apply(edits);
                setSelected([]);
              }
            }}
          >
            {t('shift.apply')}
          </Button>
        </>
      )}
    </details>
  );
}
