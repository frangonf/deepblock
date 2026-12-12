import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlannerDraft, usePlannerDraft } from '@/hooks/use-planner-draft';
import { draftNamespace } from '@/lib/dataset';
import type { Revision } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DayOverview } from './DayOverview';
import { RevisionChanges } from './RevisionChanges';

type Copy = { name: string; draft: PlannerDraft };
type Props = {
  date: string;
  active: Revision;
  draft: ReturnType<typeof usePlannerDraft>;
  editable: boolean;
  timeFormat: '12h' | '24h';
};

function readCopies(key: string, date: string): Copy[] {
  try {
    const copies: Copy[] = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return copies.filter(
      ({ name, draft }) =>
        typeof name === 'string' &&
        name.trim() &&
        draft.date === date &&
        Array.isArray(draft.operations) &&
        draft.operations.length > 0 &&
        draft.operations.every((op) =>
          op?.type === 'create'
            ? typeof op.block?.id === 'string'
            : (op?.type === 'delete' || (op?.type === 'update' && !!op.payload)) &&
              typeof op.blockId === 'string',
        ) &&
        (draft.undoPoints === undefined ||
          (Array.isArray(draft.undoPoints) &&
            draft.undoPoints.length > 0 &&
            draft.undoPoints.every(
              (offset, index, points) =>
                Number.isInteger(offset) &&
                offset < draft.operations.length &&
                (index === 0 ? offset === 0 : offset > points[index - 1]),
            ))) &&
        Array.isArray(draft.baseRevision?.blocks) &&
        Array.isArray(draft.blocks) &&
        draft.blocks.every(
          (b) =>
            typeof b?.label === 'string' &&
            typeof b.start === 'string' &&
            Number.isInteger(b.duration) &&
            typeof b.id === 'string' &&
            b.metadata,
        ) &&
        (draft.reason === undefined || typeof draft.reason === 'string'),
    );
  } catch {
    return [];
  }
}

export function PlanAlternatives({ date, active, draft, editable, timeFormat }: Props) {
  const { t } = useTranslation();
  const key = 'deepblock.plan-alternatives.v1:' + draftNamespace() + ':' + date;
  const [copies, setCopies] = useState(() => readCopies(key, date));
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [picked, pick] = useState('');
  const [base, setBase] = useState('saved');
  const [full, setFull] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const current = draft.current;
  const working = open && current ? JSON.stringify(current) : undefined;
  const kept = working && copies.find((copy) => JSON.stringify(copy.draft) === working);
  const selected = copies.find((copy) => copy.name === picked) ?? copies.at(-1);
  const stale = open && selected && JSON.stringify(selected.draft.baseRevision) !== JSON.stringify(active);
  const options = [
    { id: 'saved', name: t('alternatives.active'), blocks: active.blocks },
    ...(current ? [{ id: 'draft', name: t('alternatives.working'), blocks: current.blocks }] : []),
    ...copies
      .filter((copy) => copy !== selected)
      .map((copy) => ({ id: 'copy:' + copy.name, name: copy.name, blocks: copy.draft.blocks })),
  ];
  const comparison = options.find((option) => option.id === base) ?? options[0];
  const duplicate = copies.some((copy) => copy.name === name.trim());

  function choose(value: string) {
    pick(value);
    setBase('saved');
    setConfirm(false);
    setError('');
  }
  function persist(next: Copy[]) {
    try {
      if (next.length) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      setCopies(next);
      return true;
    } catch {
      setError(t('alternatives.storage'));
      return false;
    }
  }
  function keep() {
    if (!current || !name.trim() || duplicate || !editable || draft.conflict) return;
    if (persist([...copies, { name: name.trim(), draft: structuredClone(current) }])) {
      choose(name.trim());
      setName('');
    }
  }

  if (!current && !copies.length) return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          choose(selected?.name ?? '');
          setOpen(true);
        }}
      >
        {t('alternatives.title')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            if (trigger.current) {
              event.preventDefault();
              trigger.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('alternatives.title')}</DialogTitle>
            <DialogDescription>{t('alternatives.hint')}</DialogDescription>
          </DialogHeader>
          {editable &&
            current &&
            !draft.conflict &&
            (kept ? (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p className="break-words text-sm text-muted" role="status">
                  {t('alternatives.kept', { name: kept.name })}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    draft.discard();
                    setOpen(false);
                  }}
                >
                  {t('alternatives.saved')}
                </Button>
              </div>
            ) : (
              <form
                className="mb-3 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  keep();
                }}
              >
                <label className="min-w-0 flex-1 text-sm text-muted">
                  {t('alternatives.name')}
                  <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={70} />
                </label>
                <Button type="submit" disabled={!name.trim() || duplicate}>
                  {t('alternatives.keep')}
                </Button>
                {duplicate && (
                  <p role="alert" className="w-full text-sm text-danger">
                    {t('alternatives.duplicate')}
                  </p>
                )}
              </form>
            ))}
          {draft.conflict && <p className="text-sm text-warning">{t('planner.conflict')}</p>}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {selected && (
            <>
              <div className="mb-2 grid gap-2 text-sm text-muted sm:grid-cols-2">
                <label className="min-w-0">
                  {t('alternatives.compare')}
                  <Select value={comparison.id} onChange={(event) => setBase(event.target.value)}>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="min-w-0">
                  {t('alternatives.choose')}
                  <Select value={selected.name} onChange={(event) => choose(event.target.value)}>
                    {copies.map((copy) => (
                      <option key={copy.name} value={copy.name}>
                        {copy.name}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <p className="break-words text-sm text-muted">{selected.draft.reason}</p>
              {stale ? (
                <p className="text-sm text-warning">{t('alternatives.stale')}</p>
              ) : (
                current &&
                !kept &&
                !draft.conflict && <p className="text-sm text-muted">{t('alternatives.saveFirst')}</p>
              )}
              <div className="my-3 flex flex-wrap items-center gap-2">
                {confirm ? (
                  <>
                    <p className="w-full break-words text-sm">
                      {t('alternatives.confirm', { name: selected.name })}
                    </p>
                    <Button size="sm" variant="outline" onClick={() => setConfirm(false)}>
                      {t('alternatives.cancel')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        if (persist(copies.filter((copy) => copy !== selected))) choose('');
                      }}
                    >
                      {t('alternatives.remove')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setFull(!full)}>
                      {full ? t('inspect.changes') : t('inspect.schedule')}
                    </Button>
                    {editable && (
                      <Button
                        size="sm"
                        disabled={stale || draft.conflict || (!!current && !kept) || selected === kept}
                        onClick={() => {
                          try {
                            draft.openAlternative(selected.draft);
                            setOpen(false);
                          } catch (cause) {
                            setError(cause instanceof Error ? cause.message : t('alternatives.invalid'));
                          }
                        }}
                      >
                        {t('alternatives.open')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
                      {t('alternatives.remove')}
                    </Button>
                  </>
                )}
              </div>
              {full ? (
                <DayOverview blocks={selected.draft.blocks} timeFormat={timeFormat} />
              ) : (
                <RevisionChanges
                  key={JSON.stringify([comparison.id, selected.name])}
                  before={comparison.blocks}
                  after={selected.draft.blocks}
                  timeFormat={timeFormat}
                />
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
