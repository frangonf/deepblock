import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Block } from '@/lib/api';
import { formatClock, formatMinutes } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function BlockFinder({ blocks, timeFormat, close, jump }: {
  blocks: Block[];
  timeFormat: '12h' | '24h';
  close: () => void;
  jump: (id: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const target = useRef<string | undefined>(undefined);
  const needle = query.trim().toLocaleLowerCase();
  const matches = blocks.filter(block => [block.start, block.label, block.next_action]
    .some(field => field?.toLocaleLowerCase().includes(needle)));
  const selected = Math.min(index, matches.length - 1);

  useEffect(() => {
    document.getElementById(`${id}-${selected}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, id, query]);

  function choose(block: Block) {
    target.current = block.id;
    close();
  }

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="grid gap-3" onCloseAutoFocus={event => {
      if (target.current) {
        event.preventDefault();
        jump(target.current);
      }
    }}>
      <DialogTitle>{t('finder.title')}</DialogTitle>
      <DialogDescription>{t('finder.hint')}</DialogDescription>
      <Input role="combobox" aria-expanded="true" aria-controls={id} aria-autocomplete="list"
        aria-activedescendant={selected >= 0 ? `${id}-${selected}` : undefined}
        aria-label={t('finder.filter')} placeholder={t('finder.filter')}
        value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !matches.length) return;
          if (event.key === 'Enter') { event.preventDefault(); choose(matches[selected]); }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setIndex((selected + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
          }
        }} />
      <ul role="listbox" id={id} aria-label={t('finder.title')} className="max-h-[38vh] overflow-y-auto">
        {matches.map((block, i) => <li key={block.id} id={`${id}-${i}`} role="option"
          aria-selected={i === selected} onClick={() => choose(block)}
          className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 hover:bg-raised aria-selected:bg-raised aria-selected:font-semibold">
          <span className="shrink-0 tabular-nums">{formatClock(new Date('2000-01-01T' + block.start), timeFormat)}</span>
          <span className="min-w-0 flex-1 truncate">{block.label}</span>
          <span className="shrink-0 text-sm text-muted">{formatMinutes(block.duration)}</span>
        </li>)}
      </ul>
      {selected < 0 && <p role="status">{t('finder.empty')}</p>}
      <p className="text-sm text-muted">{t('finder.keys')}</p>
    </DialogContent>
  </Dialog>;
}
