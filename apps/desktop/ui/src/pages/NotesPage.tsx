import { useTranslation } from 'react-i18next';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNoteAutosave } from '@/hooks/use-note-autosave';
import { FilePenLine, FolderOpen } from 'lucide-react';
import { toast } from 'sonner';

import { ensureNote, getNote } from '@/lib/api';
import { Journal } from '@/components/Journal';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useDayPlan } from '@/hooks/use-day-plan';
import { shiftDate, todayString } from '@/lib/utils';
import { DayNavigation } from '@/components/day-navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';

export function NotesPage() {
  const { t } = useTranslation();
  const [date, setDate] = useSelectedDate();
  const [params, setParams] = useSearchParams();
  const meeting = (useLocation().state as {meeting?:string; date?:string;experiment?:string} | null);
  const reflecting = params.has("reflect");

  const noteQuery = useQuery({ queryKey: ['notes', date], queryFn: () => getNote(date) });
  const ensureMutation = useMutation({
    mutationFn: ensureNote,
    onSuccess: () => toast.success(t('notes.todaySNoteCreated')),
    onError: (error: Error) => toast.error(error.message),
  });
  const autosave = useNoteAutosave(date, noteQuery.error ? undefined : noteQuery.data);

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('notes.dailyNote')}</CardTitle>
          <CardDescription>{t('notes.description')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <DayNavigation date={date} onChange={setDate} />
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button variant="outline" onClick={() => ensureMutation.mutate()} disabled={date !== todayString() || ensureMutation.isPending || autosave.saving} title={date !== todayString() ? t('notes.availableForTodayOnly') : undefined}>
              <FolderOpen className="h-4 w-4" />
              {t('notes.createTodaySNote')}
            </Button>
            {autosave.error && !autosave.conflict ? <Button onClick={autosave.retry}>{t('notes.retrySave')}</Button> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('notes.markdownEditor')}</CardTitle>
          <CardDescription>{t('notes.autosaveHint')}</CardDescription>
        </CardHeader>
        <CardContent>
          {autosave.conflict && (
            <section role="alert" className="mb-4 grid gap-3">
              <p>{t('notes.conflict')}</p>
              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words bg-raised p-3">{noteQuery.data?.content || t('notes.empty')}</pre>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={autosave.useSaved}>{t('notes.useSaved')}</Button>
                <Button onClick={autosave.keepMine}>{t('notes.keepMine')}</Button>
              </div>
            </section>
          )}
          <Button className="mb-3" variant="outline" aria-expanded={reflecting} onClick={() => {
            const next = new URLSearchParams(params);
            if (reflecting) next.delete('reflect');
            else next.set('reflect', '1');
            setParams(next, { replace: true });
          }}>{t('reflection.title')}</Button>
          {reflecting && <div className="mb-4">
            <p className="my-2 text-sm text-muted">{t('reflection.hint')}</p>
            <div className="flex flex-wrap gap-2">
              {(['intended', 'changes', 'completed', 'carry', 'lesson'] as const).map(key => {
                const prompt = t(`reflection.${key}`);
                return <Button key={key} size="sm" variant="outline"
                  disabled={!noteQuery.data || !!noteQuery.error || autosave.conflict || autosave.content.includes('## ' + prompt)}
                  onClick={() => autosave.update(autosave.content + (autosave.content ? '\n\n' : '') + '## ' + prompt + '\n')}>
                  {prompt}
                </Button>;
              })}
            </div>
            <CarryForward date={date} />
          </div>}
          {meeting?.date === date && meeting.experiment && <Button variant="outline" className="mb-3 h-auto whitespace-normal" disabled={!noteQuery.data || !!noteQuery.error || autosave.conflict || autosave.content.includes(meeting.experiment)} onClick={()=>autosave.update(autosave.content+'\n\n- [ ] '+meeting.experiment+'\n')}>{t('insights.add',{label:meeting.experiment})}</Button>}
          <Journal key={date} date={date} meeting={meeting?.date === date ? meeting.meeting : undefined}
            disabled={!noteQuery.data || !!noteQuery.error || autosave.conflict}
            append={text => autosave.update(autosave.content + (autosave.content ? '\n\n' : '') + text + '\n')} />
          <Textarea
            data-testid="notes-editor"
            aria-label={t('notes.dailyNote')}
            disabled={noteQuery.isLoading || Boolean(noteQuery.error)}
            className="min-h-[26rem]"
            value={autosave.content}
            onChange={(event) => autosave.update(event.target.value)}
            placeholder={t('notes.placeholder')}
          />
          <div className="mt-4 flex items-center gap-2 text-sm text-muted">
            <FilePenLine className="h-4 w-4" />
            <span role="status">{noteQuery.isLoading ? t('notes.loadingNote') : noteQuery.error ? t('notes.loadFailed') : autosave.conflict ? t('notes.paused') : autosave.error ? t('notes.saveFailed') : autosave.saving ? t('planner.saving') : t('notes.saved')}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function CarryForward({ date }: { date: string }) {
  const { t } = useTranslation();
  const day = useDayPlan(date);
  const next = date < todayString() ? todayString() : shiftDate(date, 1);
  return <ul className="mt-2 grid gap-2 text-sm">
    {day.data?.revisions.at(-1)?.blocks.filter(block => block.status === 'confirmed' || block.status === 'proposed').map(block =>
      <li key={block.id}><Link className="underline" to={'/planner?' + new URLSearchParams({ date: next, schedule: block.label })}>
        {t('reflection.move', { label: block.label, date: next })}
      </Link></li>)}
  </ul>;
}
