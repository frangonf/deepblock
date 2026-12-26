import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { getTransactions, getTransaction, reverseTransaction, type Transaction, type Block } from '@/lib/api';
import { formatMinutes, formatPlanDate, todayString } from '@/lib/utils';
import { hasPendingPlan } from '@/hooks/use-planner-draft';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

function Action({ row }: { row: Transaction }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  function checkDrafts() {
    const blocked = row.dates.find(hasPendingPlan);
    if (blocked) throw new Error(t('multiDay.draft', { date: blocked }));
  }
  const preview = useMutation({
    mutationFn: async () => {
      checkDrafts();
      return reverseTransaction(row.id);
    },
    retry: false,
  });
  const commit = useMutation({
    mutationFn: async (fingerprint: string) => {
      checkDrafts();
      try {
        await reverseTransaction(row.id, fingerprint);
      } catch (error) {
        const receipt = await getTransaction(row.id).catch(() => undefined);
        if (receipt?.reversed_by !== fingerprint) throw error;
      }
    },
    retry: false,
    onSuccess: () => toast.success(t('transactions.done')),
    onSettled: async () => {
      preview.reset();
      await Promise.all(['plan', 'compare', 'intent-history', 'backlog'].map(key =>
        client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const busy = preview.isPending || commit.isPending;
  const error = preview.error ?? commit.error;
  const render = (blocks: Block[], action: 'restore' | 'remove') => blocks.map(block => (
    <li key={action + block.id} className="flex flex-wrap items-baseline gap-x-2">
      <strong className={action === 'remove' ? 'text-danger' : 'text-accent'}>{t(`transactions.${action}` as const)}</strong>
      <span className="tabular-nums">{block.start} · {formatMinutes(block.duration)}</span>
      <span className="break-all">{block.label}</span>
    </li>
  ));
  if (row.reverses) return null;
  if (row.reversed_by || commit.isSuccess) return <p role="status">{t('transactions.done')}</p>;
  if (row.dates.some(day => day < todayString())) return <p>{t('transactions.past')}</p>;
  return <>
    {error && <p role="alert" className="text-danger">{error.message}</p>}
    {preview.data ? (
      <div className="grid gap-3 rounded border border-line p-3">
        <p>{t('transactions.hint')}</p>
        {preview.data.changes.map(change => (
          <section key={change.date}>
            <Link to={'/planner?date=' + change.date} className="font-medium underline">{formatPlanDate(change.date)}</Link>
            <ul>{render(change.removed, 'remove')}{render(change.added, 'restore')}</ul>
          </section>
        ))}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => preview.reset()}>{t('transactions.cancel')}</Button>
          <Button disabled={busy} onClick={() => preview.data && commit.mutate(preview.data.fingerprint)}>
            {busy ? t('planner.saving') : t('transactions.confirm')}
          </Button>
        </div>
      </div>
    ) : (
      <Button variant="outline" className="justify-self-start" disabled={busy}
        onClick={() => { commit.reset(); preview.mutate(); }}>
        {busy ? t('multiDay.pending') : t('transactions.preview')}
      </Button>
    )}
  </>;
}

export function TransactionHistory({ date }: { date: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [before, setBefore] = useState<number>();
  const query = useQuery({
    queryKey: ['plan', 'transactions', date, before],
    queryFn: () => getTransactions(date, before),
    enabled: open,
  });
  const rows = query.data ?? [];
  return (
    <Card>
      <details className="p-5" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">{t('transactions.title')}</summary>
        {open && <div className="mt-3 grid gap-3 text-sm">
          {query.isLoading && <p role="status">{t('review.loadingIntentHistory')}</p>}
          {query.error && <p role="alert">{query.error.message} <Button onClick={() => void query.refetch()}>{t('app.retry')}</Button></p>}
          {query.isSuccess && !rows.length && <p>{t('transactions.empty')}</p>}
          {rows.map(row => (
            <article key={row.id} className="grid gap-2 border-t border-line pt-3">
              <h3 className="font-medium">{t(`transactions.${row.kind}` as const)} · {row.created_at.slice(0, 16).replace('T', ' ')}</h3>
              <p className="text-muted">{row.dates.join(' · ')}{row.agent && ' · ' + row.agent}</p>
              <code className="break-all text-xs text-muted">{row.id}</code>
              <Action row={row}/>
            </article>
          ))}
          <div className="flex flex-wrap gap-2">
            {before !== undefined && <Button variant="outline" onClick={() => setBefore(undefined)}>{t('transactions.latest')}</Button>}
            {rows.length === 25 && <Button variant="outline" onClick={() => setBefore(rows.at(-1)?.sequence)}>{t('transactions.older')}</Button>}
          </div>
        </div>}
      </details>
    </Card>
  );
}
