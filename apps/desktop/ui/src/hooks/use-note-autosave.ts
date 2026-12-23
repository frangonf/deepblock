import { translate } from '@/i18n';
import { draftNamespace } from '@/lib/dataset';
import { useCallback, useEffect, useReducer } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { saveNote, type NoteContentResponse } from '@/lib/api';

const storagePrefix = 'deepblock.note-draft.v3:';
const currentPrefix = () => `${storagePrefix}${draftNamespace()}:`;
const keyFor = (date: string) => `${currentPrefix()}${date}`;
const draftKey = (date: string) => ['note-draft', draftNamespace(), date];
type Submission = { date: string; content: string };

type Draft = { content: string; base: string | null };

function recover(date: string): Draft | null {
  try {
    const raw = sessionStorage.getItem(keyFor(date));
    if (raw !== null) return JSON.parse(raw) as Draft;
    // Unversioned drafts need a deliberate choice before overwriting a note.
    const legacy = sessionStorage.getItem(legacyKey(date));
    return legacy === null ? null : { content: legacy, base: null };
  } catch { return null; }
}

const legacyKey = (date: string) => `deepblock.note-draft.v2:${draftNamespace()}:${date}`;

function persist(date: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(keyFor(date), JSON.stringify(draft));
    else sessionStorage.removeItem(keyFor(date));
    sessionStorage.removeItem(legacyKey(date));
  } catch { /* The query cache retains drafts when storage is denied. */ }
}

// Installed in the app shell so leaving Notes does not remove the guard.
export function useNoteUnloadWarning() {
  const client = useQueryClient();
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      let pending = client.getQueryCache().findAll({ queryKey: ['note-draft'] }).some((query) => query.state.data != null);
      try {
        for (let index = 0; index < sessionStorage.length && !pending; index++) {
          pending = sessionStorage.key(index)?.startsWith('deepblock.note-draft.') ?? false;
        }
      } catch { /* The cache still detects drafts when storage is denied. */ }
      if (pending) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [client]);
}

// The query cache keeps drafts across routes even if session storage is denied.
// Hook-level mutation callbacks also finish after the editor unmounts.
export function useNoteAutosave(date: string, saved: NoteContentResponse | undefined) {
  const client = useQueryClient();
  const draft = useQuery({
    queryKey: draftKey(date), queryFn: () => recover(date),
    initialData: () => recover(date), enabled: false, gcTime: Infinity,
  }).data;
  const pending = useIsMutating({ mutationKey: ['note-save'], predicate: (entry) => (entry.state.variables as Submission | undefined)?.date === date }) > 0;
  const mutation = useMutation({
    mutationKey: ['note-save'],
    scope: { id: 'note-autosave' },
    mutationFn: ({ date, content }: Submission) => {
      // Read at dispatch so a queued save uses the previous acknowledgement.
      const current = client.getQueryData<Draft>(draftKey(date));
      if (!current?.base) throw new Error(translate('notes.conflict'));
      return saveNote(date, content, current.base);
    },
    onError: (_, submitted) => client.invalidateQueries({ queryKey: ['notes', submitted.date] }),
    onSuccess: async (response, submitted) => {
      // A read started before the write must not replace acknowledged text.
      await client.cancelQueries({ queryKey: ['notes', submitted.date], exact: true });
      client.setQueryData(['notes', submitted.date], response);
      const remaining = client.getMutationCache().findAll({ mutationKey: ['note-save'], status: 'pending' })
        .filter((entry) => (entry.state.variables as Submission).date === submitted.date);
      const current = client.getQueryData<Draft>(draftKey(submitted.date));
      if (current) {
        const next = remaining.length === 1 && current.content === submitted.content
          ? null : { ...current, base: response.version };
        client.setQueryData(draftKey(submitted.date), next);
        persist(submitted.date, next);
      }
    },
  });
  const error = mutation.variables?.date === date ? mutation.error : null;
  const { mutate, reset } = mutation;
  const flush = useCallback((day: string) => {
    const current = client.getQueryData<Draft>(draftKey(day));
    if (!current?.base) return;
    const known = client.getQueryData<NoteContentResponse>(['notes', day]);
    if (known && known.version !== current.base && known.content !== current.content) return;
    const { content } = current;
    const latest = client.getMutationCache().findAll({ mutationKey: ['note-save'], status: 'pending' })
      .map((entry) => entry.state.variables as Submission).filter((entry) => entry.date === day).at(-1);
    if (latest?.content !== content) mutate({ date: day, content });
  }, [client, mutate]);

  const content = draft?.content ?? saved?.content ?? '';
  const dirty = draft != null;
  const conflict = !!draft && !!saved && !pending && (!draft.base || (draft.base !== saved.version && draft.content !== saved.content));
  useEffect(() => {
    if (!dirty || !saved || conflict || pending || error) return;
    const timer = window.setTimeout(() => flush(date), 750);
    return () => window.clearTimeout(timer);
  }, [date, dirty, content, flush, error, pending, saved, conflict]);

  useEffect(() => () => flush(date), [date, flush]);

  const [, renderNow] = useReducer((count: number) => count + 1, 0);
  const setDraft = (next: Draft | null) => {
    reset();
    client.setQueryData(draftKey(date), next);
    // The cache notifies a tick later. By then React has put the old text back,
    // which moves the cursor to the end and drops fast keystrokes.
    renderNow();
    persist(date, next);
  };
  const update = (content: string) => setDraft({ content, base: draft ? draft.base : saved?.version ?? null });
  const keepMine = () => {
    if (!saved) return;
    setDraft({ content, base: saved.version });
    flush(date);
  };
  return { content, update, retry: () => flush(date), error, saving: pending || dirty,
    conflict, keepMine, useSaved: () => setDraft(null) };
}
