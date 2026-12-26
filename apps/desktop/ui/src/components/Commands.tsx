import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { todayString, shiftDate } from '@/lib/utils';

export function Commands({ date }: { date: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  function show() {
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearch('');
    setOpen(true);
  }
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k' ||
        event.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      show();
    }
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, []);
  const commands = [
    ...(date >= todayString() ? [
      [t('commands.add'), '/planner?date=' + date + '&new=1'],
      [t('commands.template'), '/planner?date=' + date + '&template=1'],
    ] : []),
    [t('commands.capture'), '/backlog?date=' + date + '&capture=1'],
    [t('app.dailyNotes'), '/notes?date=' + date],
    [t('commands.tomorrow'), '/planner?date=' + shiftDate(todayString(), 1)],
    [t('week.title'), '/week?date=' + date],
    [t('proposals.title'), '/proposals?date=' + date],
    [t('commands.reflect'), '/notes?date=' + date + '&reflect=1'],
    [t('app.compareRevisions'), '/compare?date=' + date],
  ].filter(([label]) => label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  function run(path: string) {
    previous.current = null;
    setOpen(false);
    navigate(path);
  }
  return <>
    <Button size="sm" variant="ghost" ref={trigger} className="ml-auto" onClick={show}
      aria-label={t('commands.title')} title={t('commands.hint')} aria-keyshortcuts="Control+k Meta+k">
      <Search className="size-4" aria-hidden="true" />
      <span className="hidden md:inline">{t('commands.title')}</span>
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="grid gap-3" onCloseAutoFocus={event => {
        event.preventDefault();
        if (previous.current?.isConnected) previous.current.focus();
        else if (previous.current) trigger.current?.focus();
      }}>
        <DialogTitle>{t('commands.title')}</DialogTitle>
        <DialogDescription>{t('commands.hint')}</DialogDescription>
        <div className="grid gap-1" onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input,button'));
          const index = controls.indexOf(event.target as HTMLElement);
          event.preventDefault();
          controls[(index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length].focus();
        }}>
          <Input aria-label={t('commands.search')} value={search} onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && commands.length && !event.nativeEvent.isComposing) run(commands[0][1]); }} />
          {commands.map(([label, path]) => <Button className="justify-start" variant="ghost" key={path} onClick={() => run(path)}>{label}</Button>)}
          {!commands.length && <p role="status">{t('commands.empty')}</p>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
