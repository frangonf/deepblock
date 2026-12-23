import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { datasetGeneration } from '@/lib/dataset';
import type { Block } from '@/lib/api';
import { invokeTauriCommand } from '@/lib/runtime';

type Card = { label: string; next_action: string | null; token: string };
function useCard() {
  return useQuery({
    queryKey: ['focus-card'], retry: false, refetchInterval: 5000,
    queryFn: () => invokeTauriCommand<Card | null>('focus_card'),
  });
}

function Undo({ card }: { card: Card }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const undo = useMutation({
    mutationFn: () => invokeTauriCommand('unpin_focus', { token: card.token }),
    onSettled: () => client.invalidateQueries({ queryKey: ['focus-card'] }),
  });
  return <>
    <Button size="sm" variant="outline" disabled={undo.isPending} onClick={() => undo.mutate()}>{t('pin.undo')}</Button>
    {undo.error && <p role="alert">{t('errors.pinFailed')}</p>}
  </>;
}

export function FocusPin({ block, disabled }: { block: Block; disabled: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const card = useCard();
  const pin = useMutation({
    mutationFn: () => invokeTauriCommand<Card>('pin_focus', { block, generation: datasetGeneration() }),
    onSuccess: value => client.setQueryData(['focus-card'], value),
  });
  if (card.data) return <Undo card={card.data} />;
  return <>
    <Button size="sm" variant="outline" title={t('pin.hint')} disabled={disabled || card.isPending || pin.isPending}
      onClick={() => pin.mutate()}>{t('pin.show')}</Button>
    {(pin.error || card.error) && <p role="alert">{t('errors.pinFailed')}</p>}
  </>;
}

export function FocusCard() {
  const { t } = useTranslation();
  const card = useCard();
  return <main className="grid gap-3 break-words p-4 text-ink">
    {card.data ? <>
      <h1 className="font-semibold">{card.data.label}</h1>
      {card.data.next_action && <p className="text-sm">{card.data.next_action}</p>}
      <Undo card={card.data} />
    </> : <p role="status">{card.error ? t('errors.pinFailed') : t('app.loadingPage')}</p>}
  </main>;
}
