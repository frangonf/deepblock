import { useState } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getTransaction, getWeek, mergeWeek, type WeekSlot } from '@/lib/api';
import { draftNamespace } from '@/lib/dataset';
import { changePosition, future, layout, readAlternatives, type Alternatives, type Variant, type WeekWindow } from '@/lib/week-alternatives';
import { formatMinutes, parseTime } from '@/lib/utils';
import { hasPendingPlan } from '@/hooks/use-planner-draft';
import { blockTime } from './planner/DayOverview';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select } from './ui/select';

type Props = {
  window: WeekWindow;
  format: '12h' | '24h';
  dayFormat: Intl.DateTimeFormat;
};
const variants = ['A', 'B'] as const;

export function WeekAlternatives(props: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { dates } = props.window;
  const first = dates[0];
  const saving = useIsMutating({ mutationKey: ['merge-week', first] });
  const query = useQuery({
    queryKey: ['plan', 'week', first, dates[6]],
    queryFn: ({ signal }) => getWeek(first, signal),
    enabled: open,
    staleTime: 0,
  });
  return (
    <details className="min-w-0 rounded border border-line p-3 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">{t('weekOptions.title')}</summary>
      {open && (query.error ? <p role="alert">{query.error.message}
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t('app.retry')}</Button>
      </p> : query.data ? <Editor {...props} key={first} week={query.data} refreshing={query.isFetching} saving={saving > 0} />
        : <p role="status">{t('app.loadingPage')}</p>)}
    </details>
  );
}

function Editor({ window, format, dayFormat, week, refreshing, saving }: Props & {
  week: Awaited<ReturnType<typeof getWeek>>; refreshing: boolean; saving: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const first = window.dates[0];
  const storage = 'deepblock.week.v1:' + draftNamespace() + ':' + first;
  const [rows, setRows] = useState(() => readAlternatives(storage));
  const [storageFailed, setStorageFailed] = useState(false);
  const { blocks, base } = week;
  const editable = (b: WeekSlot) => b.flexible && future(b, window);
  const staleKeys = Object.keys(rows).filter(key => !blocks.some(b => b.key === key && editable(b)));
  const selected = layout(blocks, rows, window);
  const day = (date: string) => dayFormat.format(new Date(date + 'T12:00:00'));
  const position = (b: { date: string; start: string }) => day(b.date) + ' · ' + blockTime(parseTime(b.start), format);
  const changed = blocks.filter(b => rows[b.key]?.use);
  const proposal = { first, base, moves: selected.moves };
  const signature = JSON.stringify([proposal, window.events, window.from, window.until]);
  function guard() {
    const dates = new Set([...changed.map(b => b.date), ...selected.moves.map(b => b.date)]);
    const blocked = Array.from(dates).find(hasPendingPlan);
    if (blocked) throw new Error(t('multiDay.draft', { date: day(blocked) }));
  }
  function persist(next: Alternatives) {
    setRows(next);
    try {
      if (Object.keys(next).length) sessionStorage.setItem(storage, JSON.stringify(next));
      else sessionStorage.removeItem(storage);
      setStorageFailed(false);
    } catch { setStorageFailed(true); }
  }
  const refresh = () => client.invalidateQueries({ queryKey: ['plan', 'week', first] });
  const preview = useMutation({
    mutationFn: async () => {
      guard();
      const { fingerprint } = await mergeWeek(proposal);
      return { fingerprint, signature };
    },
    retry: false,
    onError: refresh,
  });
  const save = useMutation({
    mutationKey: ['merge-week', first],
    mutationFn: async (fingerprint: string) => {
      guard();
      try {
        await mergeWeek(proposal, fingerprint);
      } catch (error) {
        const receipt = await getTransaction(fingerprint).catch(() => undefined);
        if (receipt?.id !== fingerprint) throw error;
      }
    },
    retry: false,
    onSuccess: () => {
      persist(Object.fromEntries(Object.entries(rows).filter(([, row]) => !row.use)));
      toast.success(t('weekOptions.saved'));
    },
    onSettled: async () => {
      preview.reset();
      await Promise.all(['plan', 'compare', 'intent-history', 'backlog'].map(key =>
        client.invalidateQueries({ queryKey: [key] })));
    },
  });
  function update(next: Alternatives) {
    preview.reset();
    save.reset();
    persist(next);
  }
  const busy = preview.isPending || saving || save.isPending;
  const error = preview.error ?? save.error;
  const checked = preview.data;
  const invalid = !!selected.conflicts.size || !!staleKeys.length || !selected.moves.length || selected.moves.length > 256;
  function summary(name: string, value: ReturnType<typeof layout>) {
    return <div key={name} className="grid gap-1 rounded bg-raised p-3">
      <strong>{name}</strong>
      {value.conflicts.size ? <span className="text-danger">{t('weekOptions.blocked', { count: value.conflicts.size })}</span> : <>
        <span>{t('weekOptions.free', { time: formatMinutes(value.free), count: value.longGaps })}</span>
        <span className="text-muted">{t('weekOptions.outside', { time: formatMinutes(value.outside) })}</span>
      </>}
    </div>;
  }
  const alternate = { A: layout(blocks, rows, window, 'A'), B: layout(blocks, rows, window, 'B') };
  return <section aria-label={t('weekOptions.title')} className="mt-3 grid min-w-0 grid-cols-1 gap-3">
    <p className="text-muted">{t('weekOptions.hint')}</p>
    {storageFailed && <p role="alert">{t('weekOptions.storage')}</p>}
    {staleKeys.length > 0 && <div role="alert" className="grid gap-2">
      {t('weekOptions.stale')}
      <Button className="justify-self-start" variant="outline" disabled={busy}
        onClick={() => update(Object.fromEntries(Object.entries(rows).filter(([key]) => !staleKeys.includes(key))))}>
        {t('weekOptions.clearStale')}
      </Button>
    </div>}
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {summary(t('weekOptions.current'), layout(blocks, {}, window))}
      {variants.map(v => summary(t('weekOptions.option', { v }), alternate[v]))}
      {summary(t('weekOptions.chosen'), selected)}
    </div>
    {!blocks.some(editable) && <p>{t('weekOptions.empty')}</p>}
    {checked ? <div className="grid gap-3 rounded border border-line p-3">
      <h3 className="font-medium">{t('weekOptions.verify')}</h3>
      {(checked.signature !== signature || invalid) && <p role="alert">{t('weekOptions.reviewAgain')}</p>}
      <ul className="grid gap-2">
        {selected.moves.map(move => {
          const slot = blocks.find(b => b.key === move.key)!;
          return <li key={move.key} className="break-words">
            <strong>{slot.label}</strong> · {position(slot)} → {position(move)} · {formatMinutes(slot.duration)}
          </li>;
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} variant="outline" onClick={() => preview.reset()}>{t('weeklySessions.back')}</Button>
        <Button disabled={busy || refreshing || invalid || checked.signature !== signature}
          onClick={() => save.mutate(checked.fingerprint)}>{t('weekOptions.apply')}</Button>
      </div>
    </div> : <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex flex-wrap gap-2">
        {variants.map(v => <Button key={v} size="sm" variant="outline" disabled={!alternate[v].moves.length}
          onClick={() => update(Object.fromEntries(Object.entries(rows).map(([key,row]) =>
            [key, { ...row, use: row[v] ? v : undefined }])))}>{t('weekOptions.all', { v })}</Button>)}
        <Button size="sm" variant="ghost" disabled={!Object.keys(rows).length}
          onClick={() => update({})}>{t('weekOptions.clear')}</Button>
      </div>
      <div className="grid max-h-[55vh] grid-cols-1 gap-2 overflow-auto px-1">
        {blocks.map(b => {
          const row = rows[b.key];
          const canEdit = editable(b);
          const label = b.label + ' · ' + position(b);
          const conflict = selected.conflicts.get(b.key);
          return <div key={b.key} className="grid grid-cols-1 items-center gap-2 border-t border-line py-2 lg:grid-cols-4">
            <div className="break-words">
              <strong>{b.label}</strong> · {formatMinutes(b.duration)}
              <p className="text-muted">{position(b)}</p>
            </div>
            {canEdit ? <>
              {variants.map(v => {
                const slot = row?.[v] ?? b;
                const change = (patch: Partial<Pick<WeekSlot, 'date' | 'start'>>) => update(changePosition(rows, b, v, patch));
                return <div key={v} className="flex min-w-0 items-center gap-2 lg:flex-wrap">
                  <strong>{v}</strong>
                  <Select aria-label={t('weekOptions.date', { v, label })} className="min-w-0 flex-1 lg:basis-2/3"
                    value={slot.date} onChange={e => change({ date: e.target.value })}>
                    {window.dates.filter(d => d >= window.today).map(d => <option key={d} value={d}>{day(d)}</option>)}
                  </Select>
                  <Input type="time" className="w-32" aria-label={t('weekOptions.time', { v, label })}
                    value={slot.start} onChange={e => change({ start: e.target.value })} />
                </div>;
              })}
              <div>
                <Select aria-label={t('weekOptions.use', { label })} value={row?.use ?? ''}
                  onChange={e => update({ ...rows, [b.key]: { ...row, use: (e.target.value || undefined) as Variant | undefined } })}>
                  <option value="">{t('weekOptions.current')}</option>
                  {variants.map(v => <option key={v} disabled={!row?.[v]} value={v}>{t('weekOptions.option', { v })}</option>)}
                </Select>
                {conflict !== undefined && <p className="mt-1 break-words text-danger">
                  {conflict ? t('weekOptions.overlap', { label: conflict }) : t('weekOptions.invalid')}
                </p>}
              </div>
            </> : <span className="text-muted">{t('weekOptions.locked')}</span>}
          </div>;
        })}
      </div>
      {selected.moves.length > 256 && <p role="alert">{t('weekOptions.limit')}</p>}
      <Button className="justify-self-end" disabled={refreshing || invalid} onClick={() => { save.reset(); preview.mutate(); }}>
        {t('weekOptions.review', { count: selected.moves.length })}
      </Button>
    </fieldset>}
    {busy && <p role="status">{t('multiDay.pending')}</p>}
    {error && <p role="alert" className="text-danger">{error.message}</p>}
  </section>;
}
