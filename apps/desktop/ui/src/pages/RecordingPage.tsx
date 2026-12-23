import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getContext } from '@/lib/api';
import { Select } from '@/components/ui/select';
import { displayValue, locale } from '@/i18n';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { forgetInterval, changeRecording, mapProject, useRecordingStatus, useSamples, timeline, type RecordingAction } from '@/lib/recording';
import { DayNavigation } from '@/components/day-navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function RecordingPage() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const status = useRecordingStatus();
  const [date, select] = useSelectedDate();
  const samples = useSamples(date);
  const catalog = useQuery({ queryKey: ['context'], queryFn: getContext });
  const projects = catalog.data?.projects ?? [];
  const sources = [...new Map((samples.data ?? []).filter(row => row.app).map(row => [JSON.stringify([row.app, row.workspace]), row])).values()];
  const mapping = useMutation({
    mutationFn: ({ id, project }: { id: number; project: string }) => mapProject(id, project || null),
    onSuccess: () => client.invalidateQueries({ queryKey: ['observations'] }),
  });
  const [contextual, setContextual] = useState('');
  const [days, setDays] = useState(7);
  const [removing, setRemoving] = useState<{id:number;first:number;last:number}>();
  const forget = useMutation({
    mutationFn: ({ first,last }: {first:number;last:number}) => forgetInterval(first,last),
    onSuccess: async () => {
      setRemoving(undefined);
      await client.resetQueries({ queryKey: ['observations'] });
    },
  });
  const [excluded, setExcluded] = useState('');
  const [confirm, setConfirm] = useState(false);
  const control = useMutation({
    mutationFn: (action: RecordingAction) => changeRecording(action, excluded.split(',').map(value => value.trim()).filter(Boolean), days, contextual.trim()),
    onSuccess: async (value, action) => {
      await client.cancelQueries({ queryKey: ['recording'] });
      client.setQueryData(['recording'], value);
      if (action === 'erase') {
        setConfirm(false);
        await client.resetQueries({ queryKey: ['observations'] });
      }
    },
  });
  const state = status.data?.state;
  const entries = timeline(samples.data ?? []);
  const clock = new Intl.DateTimeFormat(locale(), { timeStyle: 'medium' });
  return <div className="grid gap-4">
    <Card>
      <CardHeader><CardTitle>{t('record.title')}</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-sm text-muted">{t('record.privacy')}</p>
        <p role="status">{state && t(`record.${state}`)}</p>
        {status.data && !status.data.supported && <p>{t('record.unsupported')}</p>}
        {state === 'off' && status.data?.supported && <label className="grid gap-1 text-sm">{t('record.exclusions')}
          <Input value={excluded} onChange={event => setExcluded(event.target.value)} />
        </label>}
        {state === 'off' && status.data?.supported && <label>{t('record.retention')}
          <Select value={days} onChange={event => setDays(Number(event.target.value))}>
            {[1,2,3,4,5,6,7].map(value=><option key={value} value={value}>{value}</option>)}
          </Select>
        </label>}
        {state === 'off' && status.data?.supported && <label className="text-sm">{t('record.contextual')}
          <Input maxLength={256} value={contextual} onChange={event => setContextual(event.target.value)} />
        </label>}
        <fieldset className="flex flex-wrap gap-2" disabled={control.isPending}>
          {state === 'off' && status.data?.supported && <Button onClick={() => control.mutate('start')}>{t('record.start')}</Button>}
          {state && state !== 'off' && <>
            {state === 'paused' ? <Button onClick={() => control.mutate('resume')}>{t('record.resume')}</Button>
              : state !== 'unavailable' && <Button onClick={() => control.mutate('pause')}>{t('record.pause')}</Button>}
            <Button variant="outline" onClick={() => control.mutate('stop')}>{t('record.stop')}</Button>
          </>}
          {!confirm ? <Button variant="outline" onClick={() => setConfirm(true)}>{t('record.erase')}</Button> : <>
            <Button variant="danger" onClick={() => control.mutate('erase')}>{t('record.confirm')}</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>{t('record.cancel')}</Button>
          </>}
        </fieldset>
        {(status.error || control.error) && <p role="alert">{t('errors.recordingFailed')}</p>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>{t('record.timeline')}</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <DayNavigation date={date} onChange={select} />
        <p className="text-sm text-muted">{t('record.coverage')}</p>
        {!!entries.length && <p>{t('record.summary', {
          seconds:Math.round(entries.reduce((total,row)=>total+(row.app?row.duration:0),0)/1000),
          gaps:entries.filter(row=>!row.app).length,
        })}</p>}
        {forget.error && <p role="alert">{t('errors.recordingFailed')}</p>}
        {!!sources.length && <details>
          <summary className="cursor-pointer">{t('record.rules')}</summary>
          <p className="my-2 text-sm text-muted">{t('record.rulesHint')}</p>
          {catalog.error && <p role="alert">{t('planner.contextError')}</p>}
          {mapping.error && <p role="alert">{t('errors.recordingFailed')}</p>}
          {sources.map(row => <label key={JSON.stringify([row.app, row.workspace])} className="my-2 grid gap-2 text-sm sm:grid-cols-2">
            <span className="break-all">{row.app} · {row.workspace === null ? t('record.appOnly') : t('record.workspace', { number: row.workspace + 1 })}</span>
            <Select value={row.project ?? ''} disabled={mapping.isPending || !catalog.data}
              onChange={event => mapping.mutate({ id: row.id, project: event.target.value })}>
              <option value="">{t('planner.unassigned')}</option>
              {row.project && !projects.some(project => project.id === row.project) && <option value={row.project}>{t('record.unknown')}</option>}
              {projects.map(project => <option value={project.id} key={project.id}>{project.name} · {displayValue(project.ownership)}</option>)}
            </Select>
          </label>)}
        </details>}
        {samples.error ? <p role="alert">{t('errors.recordingFailed')}</p>
          : !entries.length ? <p>{t('record.empty')}</p>
          : <ol className="max-h-96 overflow-auto text-sm">{entries.map(row =>
            <li className="break-all border-b border-line py-2" key={row.start.id}>
              <span className="tabular-nums text-muted">{clock.format(row.start.at)} – {clock.format(row.end.at)}</span> · {row.app ?? t('record.unknown')}
              {row.app && row.start.workspace !== null && <> · {t('record.workspace', { number: row.start.workspace + 1 })}</>}
              {row.app && <> · {projects.find(project => project.id === row.start.project)?.name ?? t('planner.unassigned')}</>}
              {removing?.id === row.start.id && removing.last === row.end.at ? <>
                <Button size="sm" variant="danger" disabled={forget.isPending} onClick={()=>forget.mutate(removing)}>{t('record.confirmInterval')}</Button>
                <Button size="sm" variant="ghost" onClick={()=>setRemoving(undefined)}>{t('record.cancel')}</Button>
              </> : <Button size="sm" variant="ghost" onClick={()=>setRemoving({id:row.start.id,first:row.start.at,last:row.end.at})}>{t('record.forget')}</Button>}
            </li>)}</ol>}
      </CardContent>
    </Card>
  </div>;
}
