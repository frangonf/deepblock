import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ListPlus } from 'lucide-react';
import { toast } from 'sonner';
import { acceptCapture } from '@/lib/api';
import { invokeTauriCommand, isTauriRuntime } from '@/lib/runtime';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

function captureId() {
  // randomUUID is unavailable on an HTTP development LAN.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function DesktopShortcut() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    void invokeTauriCommand<boolean>('capture_shortcut', { enabled: null })
      .then(value => { if (active) setEnabled(value); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  async function toggle() {
    setPending(true);
    try {
      setEnabled(await invokeTauriCommand<boolean>('capture_shortcut', { enabled: !enabled }));
      setFailed(false);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  return <div className="grid gap-1">
    {enabled !== undefined && <Button variant="outline" type="button" disabled={pending}
      aria-pressed={enabled} onClick={() => void toggle()}>
      {t(enabled ? 'quickCapture.disable' : 'quickCapture.enable')}
    </Button>}
    {failed && <p role="status" className="text-sm text-muted">{t('quickCapture.unavailable')}</p>}
  </div>;
}

export function QuickCapture() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const previous = useRef<HTMLElement | null>(null);
  const request = useRef<{ id: string; label: string } | null>(null);
  const save = useMutation({
    mutationFn: ({id, label}: {id: string; label: string}) => acceptCapture(id, label),
    onSuccess() {
      request.current = null;
      setLabel('');
      setOpen(false);
      toast.success(t('quickCapture.saved'));
      void client.invalidateQueries({queryKey:['backlog']});
    },
  });
  function show() {
    if (document.querySelector('[role="dialog"][data-state="open"]')) return;
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey ||
          !(event.ctrlKey || event.metaKey) || !event.shiftKey || event.code !== 'Space') return;
      event.preventDefault();
      show();
    }
    window.addEventListener('keydown', key);
    let active = true;
    let stop: (() => void) | undefined;
    if (isTauriRuntime()) {
      void import('@tauri-apps/api/event').then(({ listen }) => listen('deepblock-quick-capture', show))
        .then(unlisten => { if (active) stop = unlisten; else unlisten(); })
        .catch(() => { /* The in-app shortcut and button remain available. */ });
    }
    return () => { active = false; stop?.(); window.removeEventListener('keydown', key); };
  }, []);
  return <>
    <Button size="sm" variant="ghost" title={t('quickCapture.hint')} aria-label={t('quickCapture.title')}
      aria-keyshortcuts="Control+Shift+Space Meta+Shift+Space" onClick={show}>
      <ListPlus className="size-4" aria-hidden="true" />
    </Button>
    <Dialog open={open} onOpenChange={value => {
      if (save.isPending) return;
      if (!value) { setLabel(''); request.current = null; save.reset(); }
      setOpen(value);
    }}>
      <DialogContent className="grid max-w-md gap-4" onCloseAutoFocus={event => {
        if (previous.current?.isConnected) { event.preventDefault(); previous.current.focus(); }
      }}>
        <DialogTitle>{t('quickCapture.title')}</DialogTitle>
        <DialogDescription>{t('quickCapture.description')}</DialogDescription>
        <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          const text = label.trim();
          if (!text || save.isPending) return;
          // Keep the ID after a lost acknowledgement so retry cannot duplicate a task.
          if (request.current?.label !== text) request.current = { id: captureId(), label: text };
          save.mutate(request.current);
        }}>
          <Input aria-label={t('backlog.newTask')} placeholder={t('backlog.newTask')}
            maxLength={500} disabled={save.isPending} value={label}
            onChange={event => { setLabel(event.target.value); save.reset(); }} />
          {save.error && <p role="alert" className="text-sm text-danger">{save.error.message}</p>}
          <Button type="submit" disabled={!label.trim() || save.isPending}>{t('quickCapture.save')}</Button>
        </form>
        {isTauriRuntime() && <DesktopShortcut />}
      </DialogContent>
    </Dialog>
  </>;
}
