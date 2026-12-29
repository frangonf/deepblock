import { BlockFinder } from '@/components/planner/BlockFinder';
import { suggestStart } from '@/lib/quick-block';
import { sessionDuration } from '@/lib/capacity';
import { Briefs } from '@/components/planner/Briefs';
import { ShiftProposal } from "@/components/planner/ShiftProposal";
import { PlanAlternatives } from "@/components/planner/PlanAlternatives";
import { RevisionInspector } from "@/components/planner/RevisionInspector";
import { DayOverview } from "@/components/planner/DayOverview";
import { FirstPlan } from "@/components/planner/FirstPlan";
import { DayTemplate } from "@/components/planner/DayTemplate";
import { FocusSummary } from "@/components/planner/FocusSummary";
import { useTranslation } from 'react-i18next';
import { PlannerContext } from '@/components/planner/PlannerContext';
import { DayNavigation } from "@/components/day-navigation";
import { useSelectedDate } from "@/hooks/use-selected-date";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Link } from "react-router-dom";
import {
  useQuery,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  CalendarDays,
  Ellipsis,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  NotebookTabs,
  Plus,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { toast } from "sonner";

import {
  getBacklog,
  addArtifact,
  auditPlan,
  redoPlan,
  removeArtifact,
  replanBatch,
  type ReplanBatchOperation,
  revisePlan,
  type Block,
  type BlockStatus,
  type BlockType,
  undoPlan,
} from "@/lib/api";
import { useConfig } from "@/hooks/use-config";
import { useDayPlan } from "@/hooks/use-day-plan";
import { usePlannerDraft } from "@/hooks/use-planner-draft";
import { formatMinutes, formatPlanDate, formatTime, parseTime, shiftDate, todayString } from "@/lib/utils";
import {
  ArtifactDialog,
  BlockDialog,
  RevisionDialog,
} from "@/components/planner/PlannerDialogs";
import { ScheduleDialog } from "@/components/planner/ScheduleDialog";
import { PlannerCalendarView } from "@/components/planner/PlannerCalendarView";
import { continueToday, dropEdit, findEdit, findEndedEdit, type DialogInitial, type OpenEdit } from "@/components/planner/open-edit";
import { PlannerDraftControls } from "@/components/planner/PlannerDraftControls";
import { PlannerListView } from "@/components/planner/PlannerListView";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type PlannerViewMode = "calendar" | "list" | "overview";
const noBlocks: Block[] = [];

export function PlannerPage({ focusTime }: { focusTime?: Date }) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedDate, setSelectedDate] = useSelectedDate();
  const [finding, setFinding] = useState(false);
  const activeColumn = useRef<HTMLElement>(null);
  const pendingEditRef = useRef<(() => void) | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [plannerView, setPlannerView] = useState<PlannerViewMode>(searchParams.has("block") ? "list" : "calendar");
  const [showTemplate, setShowTemplate] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<{ block: Block | null; initial?: DialogInitial; typed?: OpenEdit['values'] } | null>(null);
  const [isRevisionDialogOpen, setIsRevisionDialogOpen] = useState(false);
  const [artifactBlock, setArtifactBlock] = useState<Block | null>(null);
  const isCommittingDraft =
    useIsMutating({ mutationKey: ["planner-draft"] }) > 0;
  const queryClient = useQueryClient();
  const calendarScroll = useRef(new Map<string, number>());
  const [calendarScale, setCalendarScale] = useState(1);

  const queryDate = selectedDate === todayString() ? undefined : selectedDate;
  const planQuery = useDayPlan(queryDate, { active: true });
  const needsHistory = showHistory || inspect;
  const historyQuery = useDayPlan(queryDate, { enabled: needsHistory });
  const configQuery = useConfig();
  const activeMutationDate =
    selectedDate === todayString() ? undefined : selectedDate;

  const invalidatePlan = async () => {
    await queryClient.invalidateQueries({ queryKey: ["plan"] });
    await queryClient.invalidateQueries({ queryKey: ["compare"] });
  };

  const reviseMutation = useMutation({
    mutationFn: revisePlan,
    onSuccess: async () => {
      toast.success(t('planner.revisionCreated'));
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const artifactAddMutation = useMutation({
    mutationFn: ({
      blockId,
      artifact,
    }: {
      blockId: string;
      artifact: string;
    }) => addArtifact(blockId, artifact, activeMutationDate),
    onSuccess: async () => {
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const artifactRemoveMutation = useMutation({
    mutationFn: ({
      blockId,
      artifact,
    }: {
      blockId: string;
      artifact: string;
    }) => removeArtifact(blockId, artifact, activeMutationDate),
    onSuccess: async () => {
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const auditMutation = useMutation({
    mutationFn: auditPlan,
    onSuccess: async () => {
      toast.success(t('planner.activityAuditUpdated'));
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const undoMutation = useMutation({
    mutationFn: undoPlan,
    onSuccess: async () => {
      toast.success(t('planner.undidLatestChange'));
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const redoMutation = useMutation({
    mutationFn: redoPlan,
    onSuccess: async () => {
      toast.success(t('planner.reappliedLatestChange'));
      await invalidatePlan();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  // Keep the active editor mounted while history loads. A compact response
  // must never replace a full history in the shared query cache.
  const plan = useMemo(() => {
    const current = planQuery.data;
    const history = needsHistory && historyQuery.data;
    if (!current || !history) return current;
    const head = current.revisions.at(-1);
    const latest = history.revisions.at(-1);
    if (!head || latest?.id !== head.id || latest.created_at !== head.created_at) return current;
    return { ...current, revisions: [...history.revisions.slice(0, -1), head] };
  }, [planQuery.data, historyQuery.data, needsHistory]);
  const activeRevision = useMemo(() => plan?.revisions.at(-1) ?? null, [plan]);
  const isToday = selectedDate === todayString();
  const canEdit = selectedDate >= todayString();
  const draft = usePlannerDraft(
    selectedDate,
    activeRevision,
    isCommittingDraft,
    plan?.change_log,
  );
  // A draft can outlive its day. It is no longer part of the plan on screen,
  // but its owner still needs to see it and let it go.
  const pastDraft = !canEdit && draft.dirty;
  const currentDraftBlocks = canEdit ? draft.blocks : activeRevision?.blocks ?? noBlocks;
  const isDraftDirty = canEdit && draft.dirty;
  // Browser Back can change the day under an open dialog. Each one belongs to
  // the day it was opened on, and typed text waits there.
  const place = [selectedDate, ...['new', 'schedule', 'scheduleTask'].map(name => searchParams.get(name))].join('|');
  const [shown, setShown] = useState({ place, restored: false });
  if (shown.place !== place) {
    setShown({ place, restored: false });
    setDialog(null);
    setArtifactBlock(null);
    setIsRevisionDialogOpen(false);
  } else if (!shown.restored && canEdit && activeRevision) {
    setShown({ place, restored: true });
    const kept = findEdit<DialogInitial>(selectedDate, draft.blocks, 'dialog');
    if (kept) setDialog({
      block: 'blockId' in kept ? draft.blocks.find(block => block.id === kept.blockId) ?? null : null,
      initial: 'initial' in kept ? kept.initial : undefined,
      typed: kept.values,
    });
  }
  const ended = findEndedEdit();
  const stageDraftCreate = draft.create;
  const stageDraftUpdate = (blockId: string, payload: Record<string, unknown>) => {
    try { draft.update(blockId, payload); return true; }
    catch (error) { toast.error(error instanceof Error ? error.message : t('planner.noSpace')); return false; }
  };
  const stageDraftDelete = draft.remove;
  const discardDraft = draft.discard;

  const commitDraftMutation = useMutation({
    mutationKey: ["planner-draft"],
    mutationFn: async ({
      date,
      submissionId,
      submittedDraft,
    }: {
      date: string;
      submissionId: string;
      submittedDraft: ReturnType<typeof usePlannerDraft>;
    }) => {
      if (
        !submittedDraft.baseRevision ||
        submittedDraft.operations.length === 0
      )
        return null;
      if (submittedDraft.conflict)
        throw new Error(
          t('planner.conflict'),
        );

      const operations = submittedDraft.operations.map<ReplanBatchOperation>(
        (operation) => {
          if (operation.type === "create") {
            return {
              op: "create",
              // The draft id lets later operations in the same batch reference
              // this block; the server resolves it to a generated id.
              block_id: operation.block.id,
              label: operation.block.label,
              metadata: operation.block.metadata,
              start: operation.block.start,
              duration: operation.block.duration,
              type: operation.block.type,
              status: operation.block.status,
              focus_rating: operation.block.focus_rating,
              next_action: operation.block.next_action,
              content_path: operation.block.content_path,
            };
          }

          if (operation.type === "update") {
            // Fixed time is a planner preference stored with the block. Serialize
            // from the rebased draft so project, goal and task identities survive.
            const { fixed_time, ...fields } = operation.payload;
            const metadata = typeof fixed_time === 'boolean'
              ? submittedDraft.blocks.find(b => b.id === operation.blockId)?.metadata : undefined;
            return {
              op: "update",
              block_id: operation.blockId,
              ...fields,
              ...(metadata ? {metadata} : {}),
            };
          }

          return { op: "delete", block_id: operation.blockId };
        },
      );

      const firstPlan = submittedDraft.baseRevision.id === 'A' && !submittedDraft.baseRevision.blocks.length &&
        plan?.date === date && !plan.change_log.length && plan.revisions.length === 1;
      return replanBatch(
        {
          reason: submittedDraft.reason.trim() || (firstPlan ? null : t('planner.defaultReason', { revision: submittedDraft.baseRevision.id })),
          base_revision: submittedDraft.baseRevision,
          submission_id: submissionId,
          copy_mode: "all",
          operations,
        },
        date,
        true,
      );
    },
    onSuccess: async (response, { date, submittedDraft }) => {
      if (!response) return;
      queryClient.setQueryData(
        ["plan", date, "active"],
        response,
      );
      // React Query updates callbacks when this mounted page changes dates.
      // Complete the submitted draft, never the currently displayed one.
      submittedDraft.complete();
      toast.success(t('planner.revisedPlanSaved'));
      await invalidatePlan();
    },
    onError: async (error: Error) => {
      toast.error(error.message);
      await invalidatePlan();
    },
  });

  // The server saved the draft but its reply never arrived. Applying the draft
  // to that plan would add its blocks a second time.
  const finishLanded = useEffectEvent(() => {
    draft.complete();
    commitDraftMutation.reset();
    toast.success(t('planner.saveLanded'), { id: 'planner-save-landed' });
  });
  const landed = draft.landed && !isCommittingDraft;
  useEffect(() => { if (landed) finishLanded(); }, [landed]);

  const currentCalendarRevision = useMemo(() => {
    if (!activeRevision) {
      return null;
    }

    if (!canEdit) {
      return activeRevision;
    }

    return {
      ...activeRevision,
      blocks: currentDraftBlocks,
    };
  }, [activeRevision, currentDraftBlocks, canEdit]);

  const sideBySide = plannerView === "calendar" && isDraftDirty;
  const historyRevisions = useMemo(
    () =>
      plan?.revisions.filter(
        (revision) => sideBySide || revision.id !== activeRevision?.id,
      ) ?? [],
    [plan?.revisions, activeRevision?.id, sideBySide],
  );

  const openNewBlockDialog = (initial: DialogInitial) => setDialog({ block: null, initial });
  const minutesNow = () => {
    const clock = new Date();
    return clock.getHours()*60+clock.getMinutes();
  };
  const addBlock = () => {
    const duration = configQuery.data?.default_duration ?? 60;
    openNewBlockDialog({
      start: suggestStart(currentDraftBlocks, duration, isToday ? minutesNow() : null, configQuery.data),
      duration,
      type: configQuery.data?.default_type ?? 'focus',
    });
  };

  const saveDraft = async () => {
    if (pendingEditRef.current || findEdit(selectedDate, currentDraftBlocks)) {
      toast.error(t('planner.applyBeforeSaving'));
      setPlannerView('calendar');
      pendingEditRef.current?.();
      return;
    }
    await commitDraftMutation.mutateAsync({ date: selectedDate, submissionId: draft.submit(), submittedDraft: draft });
  };

  const onPlannerShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || isCommittingDraft) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('[role="dialog"]')) return;

    const key = event.key.toLowerCase();
    if (key === '/' && !event.ctrlKey && !event.metaKey && plannerView === 'calendar' && activeRevision) {
      event.preventDefault();
      setFinding(true);
      return;
    }
    if (event.shiftKey) {
      if ((event.ctrlKey || event.metaKey) && key === 'z' && canEdit && draft.canRedo) {
        event.preventDefault();
        draft.redo();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (!canEdit || !isDraftDirty) return;
      if (key === 'z') {
        event.preventDefault();
        draft.undo();
      } else if (key === 's' && !draft.conflict) {
        event.preventDefault();
        void saveDraft().catch(() => { /* The planner shows commit errors by the Save button. */ });
      }
      return;
    }
    if (key === 'h' && plannerView !== 'overview' && activeRevision) {
      event.preventDefault();
      setShowHistory(current => !current);
    } else if (key === 'r' && activeRevision) {
      event.preventDefault();
      setInspect(true);
    } else if (key === 'c' && canEdit && activeRevision) {
      event.preventDefault();
      addBlock();
    } else if (key === 't' || key === 'j' || key === 'k') {
      event.preventDefault();
      setSelectedDate(key === 't' ? todayString() : shiftDate(selectedDate, key === 'j' ? 1 : -1));
    }
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => onPlannerShortcut(event);
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const taskId = searchParams.get("scheduleTask");
  const source = useQuery({ queryKey: ['backlog'], queryFn: getBacklog, enabled: !!taskId });
  const task = source.data?.find(item => item.id === taskId);
  const queuedLabel = taskId ? task?.label : searchParams.get("schedule");
  const newBlock = searchParams.has('new');
  const start = searchParams.get('start');
  const duration = Number(searchParams.get('duration'));
  const scheduled = queuedLabel && start && /^([01]\d|2[0-3]):[0-5]\d$/.test(start) &&
    Number.isInteger(duration) && duration > 0 && duration + parseTime(start) <= 1440 ? { start, duration } : {};
  const queuedInitialValues: DialogInitial | undefined =
    (queuedLabel || newBlock) && canEdit
      ? {
          label: queuedLabel || "",
          duration: sessionDuration(task?.details?.estimate ?? configQuery.data?.default_duration ?? 60, configQuery.data),
          ...scheduled,
          type: configQuery.data?.default_type ?? "focus",
          backlog_task_id: task?.id,
          project_id: task?.details?.project_id ?? undefined,
        }
      : undefined;
  const dialogInitial = dialog ? dialog.initial : queuedInitialValues;
  const blockDialogOpen = canEdit && Boolean(
    dialog ||
      (queuedInitialValues &&
        activeRevision &&
        !planQuery.isLoading &&
        !configQuery.isLoading),
  );

  const openEditBlockDialog = (block: Block) => setDialog({ block });

  const stageMove = (blockId: string, direction: -1 | 1) => {
    const ordered = currentDraftBlocks.filter((block) => block.status !== 'cancelled');
    const index = ordered.findIndex((block) => block.id === blockId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    const earlier = ordered[Math.min(index, target)];
    const later = ordered[Math.max(index, target)];
    // Swap inside the time the pair already spans. Other blocks keep their
    // place, including fixed ones, and so does any gap between the two.
    const start = parseTime(earlier.start);
    const end = Math.max(start + earlier.duration, parseTime(later.start) + later.duration);
    const next = Math.max(start + later.duration, end - earlier.duration);
    if (next + earlier.duration > 1440) {
      toast.error(
        t('planner.moveOverflow'),
      );
      return;
    }
    try {
      draft.updateMany([
        { blockId: later.id, payload: { start: formatTime(start) } },
        { blockId: earlier.id, payload: { start: formatTime(next) } },
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('planner.noSpace'));
    }
  };

  return (
    <div className="planner-workspace" data-quiet={quiet} data-testid="planner-workspace">
      <div className="planner-workspace__body">
        {draft.recoveryError && <p role="alert" className="p-2 text-danger">{t('recovery.failed')}</p>}
        {draft.recovery && activeRevision && (
          <section aria-label={t('recovery.title')} className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface p-2 text-sm">
            <span>{t('recovery.title')} · {draft.recovery.reason || draft.recovery.blocks[0]?.label || selectedDate}</span>
            <Button size="sm" onClick={draft.recover} disabled={isCommittingDraft}>{t('recovery.open')}</Button>
            <Button size="sm" variant="outline" onClick={draft.dismissRecovery}>{t('recovery.remove')}</Button>
          </section>
        )}
        <div className="planner-toolbar">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" aria-pressed={quiet}
              aria-label={t('canvas.quiet')} title={t('canvas.quiet')} onClick={() => setQuiet(!quiet)}>
              {quiet ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
            <DayNavigation
              date={selectedDate}
              onChange={setSelectedDate}
              disabled={isCommittingDraft}
            />
          </div>
          <div className="planner-tools-primary flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              aria-keyshortcuts="C"
              onClick={addBlock}
              disabled={!canEdit || isCommittingDraft || !activeRevision}
            >
              <Plus className="h-4 w-4" />
              {t('planner.addBlock')}
            </Button>
            <details>
              <summary aria-label={t('planner.planActions')} title={t('planner.planActions')} className="planner-toolbar__actions db-button inline-flex cursor-pointer items-center gap-2 rounded-[var(--db-radius)] border border-line px-3 py-1.5 text-sm text-muted">
                <Ellipsis aria-hidden="true" className="size-4" />
                <span className="planner-toolbar__actions-label">{t('planner.planActions')}</span>
              </summary>
              <div className="planner-toolbar__menu absolute top-full right-0 z-20 mt-2 grid w-64 max-w-full grid-cols-1 gap-1 rounded-[var(--db-radius)] border border-line bg-surface p-2 shadow-[0_4px_16px_var(--db-shadow)]">
                {plannerView === 'calendar' && activeRevision && <Button variant="ghost" size="sm"
                  aria-keyshortcuts="/" onClick={event => {
                    const menu = event.currentTarget.closest('details');
                    if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
                    setFinding(true);
                  }}>{t('finder.title')} <kbd className="ml-auto">/</kbd></Button>}
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/notes?date=${selectedDate}`}>
                    <NotebookTabs className="h-4 w-4" />
                    {t('app.notes')}
                  </Link>
                </Button>
                {canEdit && (
                  <Button variant="ghost" size="sm" disabled={!activeRevision || isCommittingDraft} onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    setShowTemplate(true);
                  }}>{t('planner.useTemplate')}</Button>
                )}
                {canEdit && activeRevision?.blocks.some(b => b.status !== 'cancelled') && (
                  <Button variant="ghost" size="sm" disabled={isCommittingDraft || isDraftDirty} onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    setScheduling(true);
                  }}>{t('multiDay.title')}</Button>
                )}
                {!isToday ? <p className="p-2 text-xs text-muted">{t('planner.todayOnly')}{canEdit && t('planner.futureEditing')}</p> : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsRevisionDialogOpen(true)}
                  disabled={
                    !isToday || !plan || configQuery.isPending || isCommittingDraft || isDraftDirty
                  }
                >
                  {t('planner.revise')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => undoMutation.mutate()}
                  disabled={
                    !isToday ||
                    undoMutation.isPending ||
                    isCommittingDraft ||
                    isDraftDirty
                  }
                >
                  <RotateCcw className="h-4 w-4" />
                  {t('planner.undoSavedChange')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => redoMutation.mutate()}
                  disabled={
                    !isToday ||
                    redoMutation.isPending ||
                    isCommittingDraft ||
                    isDraftDirty
                  }
                >
                  <RotateCw className="h-4 w-4" />
                  {t('planner.redoSavedChange')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => auditMutation.mutate()}
                  disabled={
                    !isToday ||
                    auditMutation.isPending ||
                    isCommittingDraft ||
                    isDraftDirty
                  }
                >
                  {t('planner.refreshActivityAudit')}
                </Button>
              </div>
            </details>
            {plannerView === "calendar" && (
            <div role="group" aria-label={t('planner.calendarZoom')} className="planner-zoom sm:ml-3 ml-auto flex items-center gap-1">
                <Button variant="outline" size="sm" aria-label={t('planner.zoomOut')} title={t('planner.zoomOut')} disabled={calendarScale <= 0.5} onClick={() => setCalendarScale(calendarScale - 0.25)}>
                  <Minus aria-hidden="true" className="size-4" />
                </Button>
              <span className="min-w-9 text-center text-xs tabular-nums text-muted max-[440px]:sr-only">{calendarScale * 100}%</span>
                <Button variant="outline" size="sm" aria-label={t('planner.zoomIn')} title={t('planner.zoomIn')} disabled={calendarScale >= 2} onClick={() => setCalendarScale(calendarScale + 0.25)}>
                  <Plus aria-hidden="true" className="size-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
        {taskId && !source.isLoading && !task && <p role="alert">{t('backlog.taskUnavailable')}</p>}
        {focusTime && isToday && activeRevision && !planQuery.error && (
          <FocusSummary
            now={focusTime}
            unsaved={isDraftDirty}
            blocks={currentDraftBlocks}
            date={selectedDate}
            timeFormat={configQuery.data?.time_format ?? '24h'}
            disabled={isCommittingDraft}
            onEdit={openEditBlockDialog}
            onComplete={(id) => stageDraftUpdate(id, { status: 'done' })}
          />
        )}
        {activeRevision ? (
          <div className="planner-day-summary" aria-label={t('planner.daySummary')}>
            <span>
              {t('counts.block', {
                count: currentDraftBlocks.filter((block) => block.status !== "cancelled").length,
              })}
            </span>
            <span>
              {formatMinutes(
                currentDraftBlocks
                  .filter((block) => block.status !== "cancelled")
                  .reduce((total, block) => total + block.duration, 0),
              )}{" "}
              {t('planner.planned')}
            </span>
            <span>
              {formatMinutes(
                currentDraftBlocks
                  .filter(
                    (block) =>
                      block.type === "focus" && block.status !== "cancelled",
                  )
                  .reduce((total, block) => total + block.duration, 0),
              )}{" "}
              {t('planner.focus')}
            </span>
            <span>
              {t('planner.completed', {
                count: currentDraftBlocks.filter((block) => block.status === "done").length,
              })}
            </span>
          </div>
        ) : null}
        {!canEdit ? (
          <p className="text-sm text-muted">{t('planner.pastReadOnly')}</p>
        ) : null}
        {pastDraft && (
          <section aria-label={t('planner.pastDraft')} className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface p-2 text-sm">
            <span>{t('planner.pastDraftHint')}</span>
            <Button size="sm" variant="outline" onClick={() => setInspect(true)}>{t('inspect.title')}</Button>
            <Button size="sm" variant="outline" onClick={discardDraft}>{t('planner.discardChanges')}</Button>
          </section>
        )}

        {ended && (
          <section aria-label={t('planner.endedEdit')} className="grid gap-2 rounded border border-line bg-surface p-2 text-sm">
            <p>{t('planner.endedEditHint', { date: formatPlanDate(ended.date) })}</p>
            <p className="whitespace-pre-wrap break-words"><strong>{ended.form.label}</strong> · {ended.form.start} · {formatMinutes(Number(ended.form.duration))}
              {[ended.form.nextAction, ended.form.contentPath].filter(Boolean).map(text => `\n${text}`)}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={isCommittingDraft} onClick={() => {
                continueToday(ended, suggestStart(isToday ? currentDraftBlocks : [], Number(ended.form.duration), minutesNow(), configQuery.data));
                // Today's pop-up opens from the text just kept for it.
                setShown({ place, restored: false });
                if (!isToday) setSelectedDate(todayString());
              }}>{t('planner.addToToday')}</Button>
              <Button size="sm" variant="outline" onClick={() => {
                dropEdit(ended.date, ended.editor);
                setShown({ ...shown });
              }}>{t('planner.discardText')}</Button>
            </div>
          </section>
        )}

        {planQuery.isLoading ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted">
              {t('planner.loadingPlanner')}
            </CardContent>
          </Card>
        ) : planQuery.error ? (
          <Card>
            <CardContent className="p-6 text-sm text-danger">
              {planQuery.error.message}
            </CardContent>
          </Card>
        ) : !plan ? null : (
          <Card className="planner-plan">
            <CardContent className="p-3">
              <Tabs
                value={plannerView}
                onValueChange={(value) =>
                  setPlannerView(value as PlannerViewMode)
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <TabsList>
                    <TabsTrigger
                      value="calendar"
                      data-testid="planner-view-calendar"
                    >
                      <CalendarDays aria-hidden="true" className="hidden h-4 w-4 sm:block" />
                      {t('planner.calendar')}
                    </TabsTrigger>
                    <TabsTrigger value="list" data-testid="planner-view-list">
                      <LayoutGrid aria-hidden="true" className="hidden h-4 w-4 sm:block" />
                      {t('planner.list')}
                    </TabsTrigger>
                    <TabsTrigger value="overview">{t('canvas.fit')}</TabsTrigger>
                  </TabsList>
                  {plannerView !== "overview" && <Button
                    className="planner-view-history"
                    ref={historyTrigger}
                    variant="outline"
                    size="sm"
                    aria-expanded={showHistory}
                    aria-keyshortcuts="H"
                    onClick={() => setShowHistory((current) => !current)}
                  >
                    {showHistory ? t('planner.hideHistory') : t('planner.showHistory')}
                  </Button>}
                  {activeRevision && <PlanAlternatives key={selectedDate} date={selectedDate} active={activeRevision}
                    draft={draft} editable={canEdit && !isCommittingDraft} timeFormat={configQuery.data?.time_format ?? '24h'} />}
                  {showHistory && plannerView !== "overview" && activeRevision &&
                    <Button variant="outline" size="sm" onClick={()=>setInspect(true)}>{t('inspect.title')}</Button>}

                </div>

                {needsHistory && historyQuery.isLoading && <p role="status">{t('app.loadingPage')}</p>}
                {needsHistory && historyQuery.error && <div role="alert">
                  {historyQuery.error.message}
                  <Button onClick={() => void historyQuery.refetch()}>{t('app.retry')}</Button>
                  {inspect && <Button onClick={() => setInspect(false)}>{t('dialog.closeDialog')}</Button>}
                </div>}
                {plannerView !== "overview" && showHistory && historyQuery.isSuccess && historyRevisions.length === 0 && (
                  <p role="status" className="mt-3 text-sm text-muted">{t('planner.noEarlier')}</p>
                )}

                <TabsContent value="overview">
                  <DayOverview blocks={currentDraftBlocks} timeFormat={configQuery.data?.time_format ?? '24h'}
                    onEdit={canEdit && !isCommittingDraft && !draft.conflict ? openEditBlockDialog : undefined} />
                </TabsContent>
                <TabsContent value="calendar">
                  <PlannerCalendarView
                    activeColumn={activeColumn}
                    draftReason={isDraftDirty ? draft.reason : undefined}
                    historyRevisions={historyRevisions}
                    showHistory={showHistory}
                    onCloseHistory={() => {
                      setShowHistory(false);
                      historyTrigger.current?.focus();
                    }}
                    selectedDate={selectedDate}
                    currentRevision={currentCalendarRevision}
                    savedRevision={activeRevision ?? undefined}
                    canEdit={canEdit}
                    isCommittingDraft={isCommittingDraft}
                    config={configQuery.data}
                    scrollPositions={calendarScroll}
                    gridScale={calendarScale}
                    pendingEditRef={pendingEditRef}
                    onDraftCreate={stageDraftCreate}
                    onDraftUpdate={draft.update}
                    onDraftDelete={stageDraftDelete}
                  />
                </TabsContent>

                <TabsContent value="list">
                  <PlannerListView
                    date={selectedDate}
                    linkedBlock={searchParams.get("block")}
                    showHistory={showHistory}
                    revisions={plan.revisions.map((revision) =>
                      revision.id === activeRevision?.id &&
                      currentCalendarRevision
                        ? currentCalendarRevision
                        : revision,
                    )}
                    activeRevisionId={activeRevision?.id ?? null}
                    canEdit={canEdit && !isCommittingDraft}
                    onEditBlock={openEditBlockDialog}
                    onDuplicate={(block) => {
                      const end = parseTime(block.start) + block.duration;
                      openNewBlockDialog({
                        label: block.label,
                        start: end + block.duration <= 1440 ? formatTime(end) : block.start,
                        duration: block.duration,
                        type: block.type,
                        nextAction: block.next_action ?? '',
                      });
                    }}
                    canManageArtifacts={canEdit && !isDraftDirty && !isCommittingDraft}
                    onOpenArtifacts={setArtifactBlock}
                    onDeleteBlock={stageDraftDelete}
                    onStatusChange={(blockId, status) =>
                      stageDraftUpdate(blockId, { status })
                    }
                    onMoveBlock={stageMove}
                    onRepositionBlock={async (blockId, start) => {
                      stageDraftUpdate(blockId, { start });
                    }}
                  />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        )}

        {activeRevision && canEdit && !currentDraftBlocks.length && !isCommittingDraft && <FirstPlan onStart={addBlock} />}
        <div className="planner-tools">
        {canEdit && !draft.conflict && !isCommittingDraft && currentDraftBlocks.length > 0 && <ShiftProposal key={`shift-${selectedDate}`} date={selectedDate} format={configQuery.data?.time_format ?? '24h'} blocks={currentDraftBlocks} apply={draft.updateMany} />}
        {currentDraftBlocks.length>0 && <Briefs key={selectedDate} blocks={currentDraftBlocks}/>}
        <PlannerContext blocks={currentDraftBlocks} onUpdate={stageDraftUpdate} disabled={!canEdit || isCommittingDraft} />
        </div>
      </div>

      {finding && <BlockFinder key={selectedDate} blocks={currentDraftBlocks}
        timeFormat={configQuery.data?.time_format ?? '24h'} close={() => setFinding(false)}
        jump={id => {
          const card = activeColumn.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
          if (!card) return;
          const destination = card.closest<HTMLElement>('[role="button"]') ?? card;
          if (destination === card) destination.tabIndex = -1;
          destination.focus({ preventScroll: true });
          destination.scrollIntoView({ block: 'center', inline: 'nearest' });
        }} />}
      {scheduling && activeRevision && <ScheduleDialog key={selectedDate} source={selectedDate}
        blocks={activeRevision.blocks.filter(b => b.status !== 'cancelled')} draftDates={draft.draftDates}
        timeFormat={configQuery.data?.time_format ?? '24h'} onSaved={invalidatePlan} close={() => setScheduling(false)} />}
      {inspect && plan && historyQuery.isSuccess && (
        <RevisionInspector key={selectedDate} date={selectedDate} editable={canEdit && !isCommittingDraft}
          onRestored={invalidatePlan} revisions={plan.revisions} draft={draft.dirty ? draft.blocks : undefined}
          rebasePreview={canEdit ? draft.rebasePreview : null}
          reason={draft.reason} timeFormat={configQuery.data?.time_format ?? '24h'} close={()=>setInspect(false)} />
      )}
      {canEdit && activeRevision && (
        <PlannerDraftControls
          onInspect={()=>setInspect(true)}
          dirty={isDraftDirty}
          saving={isCommittingDraft}
          conflict={draft.conflict}
          rebasePreview={draft.rebasePreview}
          error={commitDraftMutation.variables?.date === selectedDate ? commitDraftMutation.error?.message : undefined}
          changeCount={draft.changeCount}
          reason={draft.reason}
          onReasonChange={draft.setReason}
          onSave={saveDraft}
          onDiscard={discardDraft}
          onUndo={draft.undo}
          onRedo={draft.canRedo ? draft.redo : undefined}
          onRebase={() => {
            try {
              draft.rebase();
            } catch (error) {
              toast.error(
                error instanceof Error
                  ? error.message
                  : t('planner.rebaseFailed'),
              );
            }
          }}
        />
      )}

      {(showTemplate || searchParams.has("template")) && canEdit && activeRevision && (
        <DayTemplate key={selectedDate} date={selectedDate} allowApply={!currentDraftBlocks.length && !isCommittingDraft} onClose={() => {
          setShowTemplate(false);
          if (searchParams.has("template")) {
            const next = new URLSearchParams(searchParams);
            next.delete("template");
            setSearchParams(next, { replace: true });
          }
        }} onApply={draft.addTemplate} />
      )}
      <BlockDialog
        date={selectedDate}
        config={configQuery.data}
        blocks={currentDraftBlocks}
        open={blockDialogOpen}
        block={dialog?.block ?? null}
        initialValues={dialogInitial}
        typed={dialog?.typed}
        onOpenChange={(open) => {
          if (!open) {
            dropEdit(selectedDate, 'dialog');
            setDialog(null);
            if (queuedLabel || taskId || newBlock) {
              setSearchParams(
                (current) => {
                  const next = new URLSearchParams(current);
                  next.delete("start");
                  next.delete("duration");
                  next.delete("new");
                  next.delete("schedule");
                  next.delete("scheduleTask");
                  return next;
                },
                { replace: true },
              );
            }
          }
        }}
        onSubmit={async (payload) => {
          if (dialog?.block) {
            draft.update(dialog.block.id, payload);
            return;
          }
          const nextDraftPayload = {
            ...(typeof payload.fixed_time === "boolean" ? {fixed_time:payload.fixed_time} : {}),
            label: String(payload.label),
            start: String(payload.start),
            duration: Number(payload.duration),
            type: payload.type as BlockType,
            status: payload.status as BlockStatus,
            focus_rating:
              (payload.focus_rating as number | null | undefined) ?? null,
            next_action:
              (payload.next_action as string | null | undefined) ?? null,
            content_path:
              (payload.content_path as string | null | undefined) ?? null,
          };

          stageDraftCreate({ ...nextDraftPayload, backlog_task_id: dialogInitial?.backlog_task_id, project_id: dialogInitial?.project_id });
        }}
        onDelete={
          dialog?.block
            ? async () => {
                if (dialog.block) stageDraftDelete(dialog.block.id);
              }
            : undefined
        }
      />
      {isRevisionDialogOpen && (
        <RevisionDialog
          // Settings can fail to load. Carry everything forward unless the user picks otherwise.
          initialCopyMode={configQuery.data?.default_revision_copy_mode ?? 'all'}
          onOpenChange={setIsRevisionDialogOpen}
          onSubmit={async (payload) => {
            await reviseMutation.mutateAsync(payload);
          }}
        />
      )}
      <ArtifactDialog
        block={
          activeRevision?.blocks.find(
            (block) => block.id === artifactBlock?.id,
          ) ?? artifactBlock
        }
        open={Boolean(artifactBlock)}
        onOpenChange={(open) => !open && setArtifactBlock(null)}
        onAdd={async (artifact) => {
          if (!artifactBlock) return;
          await artifactAddMutation.mutateAsync({
            blockId: artifactBlock.id,
            artifact,
          });
        }}
        onRemove={async (artifact) => {
          if (!artifactBlock) return;
          await artifactRemoveMutation.mutateAsync({
            blockId: artifactBlock.id,
            artifact,
          });
        }}
      />
    </div>
  );
}
