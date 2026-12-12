import { useTranslation } from 'react-i18next';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNoteAutosave } from '@/hooks/use-note-autosave';
import { FilePenLine, FolderOpen } from 'lucide-react';
import { toast } from 'sonner';

import { ensureNote, getNote } from '@/lib/api';
import { todayString } from '@/lib/utils';
import { DayNavigation } from '@/components/day-navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';

export function NotesPage() {
  const { t } = useTranslation();
  const [date, setDate] = useSelectedDate();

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
