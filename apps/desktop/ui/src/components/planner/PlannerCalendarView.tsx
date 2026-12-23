// Schedule-X needs Temporal during initialization. Load it with this lazy
// route so opening Notes or Review directly does not initialize the calendar.
import 'temporal-polyfill/global';
import { revisionReason, displayValue, calendarLocale } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { isFixed } from "./calendarDraft";
import { useLocalClock } from "@/hooks/use-local-clock";
import { useThemeMode } from "@/hooks/use-theme-mode";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  createViewDay,
  type CalendarConfig,
  type CalendarEvent,
} from "@schedule-x/calendar";
import { createCurrentTimePlugin } from "@schedule-x/current-time";
import { createEventsServicePlugin } from "@schedule-x/events-service";
import { ScheduleXCalendar, useCalendarApp } from "@schedule-x/react";
import { ChevronLeft, ChevronsRight, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { Temporal } from "temporal-polyfill";

import type {
  Block,
  ClientConfig,
  Revision,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BlockFields, useBlockForm } from "./BlockFields";
import {
  typeOptions,
  labelTone,
} from "@/components/planner/shared";
import {
  cn,
  formatClock,
  formatMinutes,
  formatTime,
  parseTime,
  todayString,
} from "@/lib/utils";
import { applyDraftUpdate, type DraftBlockInput } from "@/components/planner/calendarDraft";
import { dropEdit, findEdit, keepEdit, type OpenEdit } from "./open-edit";

const dayView = createViewDay();
const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const eventWidth = 96;
const touchHoldMs = 350;

const calendarLabels = () => Object.fromEntries(
  typeOptions.map((type) => [
    type,
    {
      colorName: type,
      label: displayValue(type),
      lightColors: {
        main: `var(--db-${type}-block)`,
        container: "var(--db-surface)",
        onContainer: "var(--db-ink)",
      },
      darkColors: {
        main: `var(--db-${type}-block)`,
        container: "var(--db-raised)",
        onContainer: "var(--db-ink)",
      },
    },
  ]),
);

type PlannerCalendarEvent = CalendarEvent & {
  block: Block;
  revisionId: string;
  isEditable: boolean;
  isUnsaved: boolean;
  timeFormat: ClientConfig["time_format"];
};

type InlineEditorAnchor = {
  top: number;
  left: number;
  width: number;
  height: number;
};

// Set while the inline editor holds changes that are not in the draft yet.
export type PendingEdit = RefObject<(() => void) | null>;

type PreviewBlock = Pick<Block, 'id' | 'label' | 'start' | 'duration'>;

type CalendarGesture = {
  pointerId: number;
  originY: number;
  originScroll: number;
  clientY: number;
  touchStarted?: number;
  active: boolean;
  offset?: number;
  preview?: { blocks: PreviewBlock[]; error?: string };
  previewPosition?: string;
} & ({ kind: 'create'; start: number } | { kind: 'move' | 'resize'; block: Block });

type BlockTiming = { start: string; duration: number };

function clampDuration(value: number, config?: ClientConfig) {
  const interval = Math.max(1, config?.rounding_interval ?? 15);
  const minDuration = config?.min_duration ?? 15;
  const maxDuration = config?.max_duration ?? 480;
  const rounded = Math.max(interval, Math.round(value / interval) * interval);
  return Math.min(maxDuration, Math.max(minDuration, rounded));
}

function scheduleGridStep(roundingInterval?: number): 180 | 120 | 60 | 30 | 15 {
  const interval = roundingInterval ?? 15;

  if (interval >= 180) return 180;
  if (interval >= 120) return 120;
  if (interval >= 60) return 60;
  if (interval >= 30) return 30;
  return 15;
}

function formatDayBoundary(totalMinutes: number) {
  if (totalMinutes === 24 * 60) {
    return "24:00";
  }

  return formatTime(totalMinutes);
}

function floorToHour(totalMinutes: number) {
  return Math.floor(totalMinutes / 60) * 60;
}

// A calendar runtime belongs to one day. Adjacent blocks share endpoints,
// and most edits leave the clocks alone. Cache only immutable Temporal values.
function calendarClock(date: string) {
  const day = Temporal.PlainDate.from(date);
  const times = new Map<string, Temporal.ZonedDateTime>();
  return (time: string) => {
    const cached = times.get(time);
    if (cached) return cached;
    const value = day.toZonedDateTime({
      timeZone: localTimezone,
      plainTime: Temporal.PlainTime.from(time),
    });
    times.set(time, value);
    return value;
  };
}

function formatClockLabel(
  value: string,
  timeFormat: ClientConfig["time_format"],
) {
  const parsed = new Date(`2000-01-01T${value}:00`);
  return timeFormat === "12h"
    ? formatClock(parsed, timeFormat, "numeric")
    : value;
}

function buildScheduleEvent({
  block,
  revision,
  clock,
  editable,
  isUnsaved,
  timeFormat,
}: {
  block: Block;
  revision: Revision;
  clock: ReturnType<typeof calendarClock>;
  editable: boolean;
  isUnsaved: boolean;
  timeFormat: ClientConfig["time_format"];
}): PlannerCalendarEvent {
  const start = clock(block.start);
  const endMinutes = parseTime(block.start) + block.duration;
  // Schedule-X classifies a next-date midnight endpoint as a multi-day event.
  // Keep the display endpoint in the time grid while the block retains 24:00.
  const end = clock(formatTime(Math.min(1439, endMinutes)));

  return {
    id: block.id,
    title: block.label,
    start,
    end,
    calendarId: block.type,
    resourceId: revision.id,
    block,
    revisionId: revision.id,
    isEditable: editable,
    isUnsaved,
    timeFormat,
    _options: {
      disableDND: !editable,
      disableResize: !editable,
      additionalClasses: [
        "planner-calendar__event-shell",
        editable
          ? "planner-calendar__event-shell--editable"
          : "planner-calendar__event-shell--readonly",
        endMinutes === 1440 ? "planner-calendar__event-shell--midnight" : "",
        block.status === "done" ? "planner-calendar__event-shell--done" : "",
        block.status === "cancelled"
          ? "planner-calendar__event-shell--cancelled"
          : "",
      ].filter(Boolean),
    },
  };
}

// Schedule-X can patch a single event without rebuilding the other cards.
// Structural changes and multi-block ripples must appear together.
function syncCalendarEvents(
  service: ReturnType<typeof createEventsServicePlugin>,
  before: PlannerCalendarEvent[],
  after: PlannerCalendarEvent[],
) {
  if (before.length !== after.length) return service.set(after);
  let changed: PlannerCalendarEvent | undefined;
  for (const [index, next] of after.entries()) {
    const prior = before[index];
    if (prior.id !== next.id || prior.revisionId !== next.revisionId ||
        prior.isEditable !== next.isEditable) return service.set(after);
    if (prior.isUnsaved === next.isUnsaved && JSON.stringify(prior.block) === JSON.stringify(next.block)) continue;
    if (changed) return service.set(after);
    changed = next;
  }
  if (!changed) return;
  if (service.get(changed.id)) service.update(changed);
  else service.set(after);
}

function EmptyHeader() {
  return null;
}

function PlannerTimeGridEvent({
  calendarEvent,
}: {
  calendarEvent: Pick<PlannerCalendarEvent, "block" | "timeFormat" | "isEditable" | "isUnsaved">;
}) {
  const { t } = useTranslation();
  const block = calendarEvent.block;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const start = formatClockLabel(block.start, calendarEvent.timeFormat);
  const finish = formatClockLabel(
    formatDayBoundary(parseTime(block.start) + block.duration),
    calendarEvent.timeFormat,
  );
  const duration = formatMinutes(block.duration);
  const type = displayValue(block.type);
  const status = displayValue(block.status);
  const accessibleSummary = t('planner.eventSummary', { label: block.label, start, end: finish, duration: duration, type: type, status: status, suffix: calendarEvent.isUnsaved ? t('planner.unsavedSuffix') : "" }) + (isFixed(block) ? " · " + t("guard.fixed") : "");

  // Put the visible words in their on-screen order for speech input. Keep
  // the complete interval and state accessible even when the card is compact.
  const buttonName = [
    block.label, start, '–', finish, '·', duration, type,
    calendarEvent.isUnsaved ? t('planner.unsaved') : block.status !== 'proposed' && status,
    block.next_action && t('planner.next'), block.next_action,
    (calendarEvent.isUnsaved || block.status === 'proposed') && status,
    isFixed(block) && t('guard.fixed'),
  ].filter(Boolean).join(' ');

  useEffect(() => {
    const event = cardRef.current?.closest<HTMLElement>(".sx__time-grid-event");
    if (!event) return;
    event.setAttribute("title", accessibleSummary);
    if (calendarEvent.isEditable) {
      event.setAttribute("aria-label", buttonName);
      event.setAttribute("role", "button");
      event.setAttribute('aria-keyshortcuts', 'Enter Space ArrowUp ArrowDown Home End Alt+ArrowUp Alt+ArrowDown Alt+Shift+ArrowUp Alt+Shift+ArrowDown');
      event.tabIndex = 0;
    } else {
      event.removeAttribute("aria-label");
      event.removeAttribute("role");
      event.removeAttribute("aria-keyshortcuts");
      event.removeAttribute("tabindex");
    }
  }, [accessibleSummary, buttonName, calendarEvent.isEditable]);

  return (
    <div
      ref={cardRef}
      data-testid="calendar-event"
      data-block-id={block.id}
      data-block-type={block.type}
      data-unsaved={calendarEvent.isUnsaved}
      title={`${block.label} · ${start} – ${finish} · ${duration} · ${type} · ${status}`}
      role="group"
      aria-label={accessibleSummary}
      className={cn(
        "planner-calendar__event-card",
        !calendarEvent.isEditable && "planner-calendar__event-card--readonly",
      )}
    >
      <div className="planner-event__content">
        <div className="planner-event__heading">
          {isFixed(block) && <LockKeyhole className="size-3 shrink-0" aria-hidden="true" />}
          <span className="planner-event__title">{block.label}</span>{' '}
          <span className="planner-event__short-time">{start}</span>
        </div>{' '}
        <div className="planner-event__time">
          {start} – {finish} · {duration}
        </div>{' '}
        <div className="planner-event__metadata">
          <span>{type}</span>{' '}
          {calendarEvent.isUnsaved ? (
            <span>{t('planner.unsaved')}</span>
          ) : block.status !== "proposed" ? (
            <span>{status}</span>
          ) : null}
        </div>{' '}
        {block.next_action ? (
          <div className="planner-event__next">{t('planner.next')} {block.next_action}</div>
        ) : null}
      </div>
      {calendarEvent.isEditable && <span className="sx__time-grid-event-resize-handle" aria-hidden="true" />}
    </div>
  );
}

function RevisionHeader({
  draftReason,
  revision,
  isActive,
}: {
  revision: Revision;
  isActive: boolean;
  draftReason?: string;
}) {
  const { t } = useTranslation();
  const caption = draftReason !== undefined ? draftReason.trim() || t('inspect.from', {id:revision.id})
    : revisionReason(revision.reason, revision.id) ?? t('planner.noReasonRecorded');
  return (
    <div
      data-testid="calendar-resource-header"
      data-resource-id={revision.id}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-[var(--db-radius)] border px-4 py-3",
        isActive
          ? "flex-row items-center justify-between border-line bg-raised"
          : "border-line bg-surface",
      )}
    >
      <div className="flex shrink-0 items-center gap-2">
        <span className="whitespace-nowrap text-sm font-semibold text-ink">
          {draftReason === undefined ? t('planner.revision') + ' ' + revision.id : t('inspect.draft')}
        </span>
      </div>
      <span className="truncate text-xs text-muted" title={caption}>
        {caption}
      </span>
    </div>
  );
}

export function plannerBlockAnchor(
  anchor: InlineEditorAnchor | null,
  showHistory: boolean,
  panel: { width: number; height: number },
) {
  const viewportWidth =
    typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? 900 : window.innerHeight;
  if (!anchor) return { left: Math.max(16, viewportWidth - panel.width - 16), top: 16 };
  const leftPosition = showHistory
    ? anchor.left - panel.width - 16
    : anchor.left + 24;

  return {
    left: Math.max(16, Math.min(leftPosition, viewportWidth - panel.width - 16)),
    top: Math.max(16, Math.min(anchor.top, viewportHeight - panel.height - 16)),
  };
}

function PlannerInlineEditor({
  blocks,
  config,
  date,
  block,
  initial,
  typed,
  getAnchor,
  showHistory,
  pendingEditRef,
  onSave,
  onDelete,
  onCancel,
}: {
  block: Block | null;
  config?: ClientConfig;
  blocks: Block[];
  date: string;
  initial?: DraftBlockInput;
  typed?: OpenEdit['values'];
  getAnchor: () => InlineEditorAnchor | null;
  showHistory: boolean;
  pendingEditRef?: PendingEdit;
  onSave: (form: Pick<ReturnType<typeof useBlockForm>, 'payload' | 'changes'>) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const form = useBlockForm(block, initial, typed);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState({ left: 16, top: 16, docked: false });
  const [error, setError] = useState<string | null>(null);
  const { touched } = form;
  const dirty = Object.keys(touched).length > 0;
  const [reopened] = useState(Boolean(typed));
  const blockId = block?.id;

  // Leaving the day, the view or the page unmounts this editor.
  useEffect(() => {
    if (!dirty) dropEdit(date);
    else if (blockId) keepEdit(date, { blockId, values: touched });
    else if (initial) keepEdit(date, { initial, values: touched });
  }, [date, dirty, touched, blockId, initial]);

  // Let Save point back here instead of closing the editor over typed changes.
  useEffect(() => {
    if (!dirty || !pendingEditRef) return;
    pendingEditRef.current = () => editorRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => { pendingEditRef.current = null; };
  }, [dirty, pendingEditRef]);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    let frame = 0;
    const update = () => {
      const anchor = getAnchor();
      const { left, top } = plannerBlockAnchor(anchor, showHistory, editor.getBoundingClientRect());
      const docked = anchor === null;
      setPlacement((current) => current.left === left && current.top === top && current.docked === docked
        ? current : { left, top, docked });
    };
    const onScroll = (event: Event) => {
      if (frame || (event.target instanceof Node && editor.contains(event.target))) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    update();
    update();
    const observer = new ResizeObserver(update);
    observer.observe(editor);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [getAnchor, showHistory]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    // An editor that comes back with its day must not catch keys meant for
    // the planner, such as repeated day shortcuts.
    const target = reopened ? editorRef.current
      : editorRef.current?.querySelector<HTMLInputElement>("input");
    target?.focus({ preventScroll: true });
    return () => previousFocus?.focus({ preventScroll: true });
  }, [reopened]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        dirty || (event.target instanceof Node && editorRef.current?.contains(event.target))
      )
        return;
      onCancel();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dirty, onCancel]);

  return createPortal(
    <div
      role="dialog"
      tabIndex={-1}
      aria-modal="false"
      aria-label={block ? t('planner.editBlock') : t('planner.draftBlock')}
      ref={editorRef}
      data-testid="planner-inline-editor"
      data-docked={placement.docked}
      className="planner-calendar__inline-editor fixed z-40 rounded-[var(--db-radius)] border border-line bg-surface p-4 shadow-2xl shadow-black/40"
      style={{ left: placement.left, top: placement.top }}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-ink">
            {block ? t('planner.editBlock') : t('planner.draftBlock')}
          </div>
        </div>
        <Badge className={cn("text-xs", labelTone(form.values.type))}>
          {displayValue(form.values.type)}
        </Badge>
      </div>
      <form
        className="grid gap-3"
        onChange={() => setError(null)}
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onSave(form);
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : t('planner.couldNotApplyThisBlock'));
          }
        }}
      >
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <BlockFields blocks={blocks} config={config} form={form} compact />
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div>{block && <Button variant="ghost" type="button" size="sm" onClick={onDelete}>{t('planner.deleteBlock')}</Button>}</div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" type="button" size="sm" onClick={onCancel}>
              {t('dataSettings.cancel')}
            </Button>
            <Button type="submit" size="sm">
              {t('planner.applyToDraft')}
            </Button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function pointerToMinutes({
  clientY,
  dayRect,
  startBoundary,
  endBoundary,
  slotStep,
}: {
  clientY: number;
  dayRect: DOMRect;
  startBoundary: number;
  endBoundary: number;
  slotStep: number;
}) {
  const relativeY = Math.max(
    0,
    Math.min(dayRect.height, clientY - dayRect.top),
  );
  const ratio = dayRect.height === 0 ? 0 : relativeY / dayRect.height;
  const rawMinutes = startBoundary + ratio * (endBoundary - startBoundary);
  const snapped = Math.round(rawMinutes / slotStep) * slotStep;
  return Math.max(startBoundary, Math.min(endBoundary - slotStep, snapped));
}

function selectionAnchor({
  dayRect,
  startMinutes,
  endMinutes,
  startBoundary,
  endBoundary,
}: {
  dayRect: DOMRect;
  startMinutes: number;
  endMinutes: number;
  startBoundary: number;
  endBoundary: number;
}): InlineEditorAnchor {
  const topMinutes = Math.min(startMinutes, endMinutes);
  const bottomMinutes = Math.max(startMinutes, endMinutes);
  const totalMinutes = endBoundary - startBoundary;
  const topOffset =
    totalMinutes === 0
      ? 0
      : ((topMinutes - startBoundary) / totalMinutes) * dayRect.height;
  const height =
    totalMinutes === 0
      ? 0
      : ((bottomMinutes - topMinutes) / totalMinutes) * dayRect.height;

  return {
    top: dayRect.top + topOffset,
    left: dayRect.left,
    width: dayRect.width,
    height,
  };
}

function elementAnchor(element: HTMLElement): InlineEditorAnchor {
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

function findBlockElement(surface: HTMLElement | null, blockId: string) {
  return surface?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`) ?? null;
}

export function revisionTimeWindow({
  config,
  gridScale = 1,
}: {
  config?: ClientConfig;
  gridScale?: number;
}) {
  const startBoundary = (config?.start_hour ?? 0) * 60;
  const endBoundary = (config?.end_hour ?? 24) * 60;
  const defaultGridHeight = Math.max(
    900,
    (endBoundary - startBoundary) * Math.max(1, config?.pixels_per_minute ?? 1),
  );

  return {
    startBoundary,
    endBoundary,
    gridHeight: Math.round(defaultGridHeight * gridScale),
  };
}

const scheduleXCustomComponents = {
  headerContent: EmptyHeader,
  timeGridEvent: PlannerTimeGridEvent,
};

type RevisionCalendarColumnProps = {
  revision: Revision;
  savedRevision?: Revision;
  selectedDate: string;
  config?: ClientConfig;
  isEditable: boolean;
  isHistory?: boolean;
  showCurrentTimeLine: boolean;
  showHistory?: boolean;
  scrollPositions?: RefObject<Map<string, number>>;
  gridScale?: number;
  onColumnScroll?: (column: HTMLElement) => void;
  pendingEditRef?: PendingEdit;
  onDraftCreate?: (input: DraftBlockInput) => Block;
  onDraftUpdate?: (blockId: string, payload: Record<string, unknown>) => void;
  onDraftDelete?: (blockId: string) => void;
};

const RevisionCalendarColumn = memo(function RevisionCalendarColumn(props: RevisionCalendarColumnProps) {
  const themeMode = useThemeMode();
  const slotStep = Math.max(5, props.config?.rounding_interval ?? 15);
  const timeWindow = revisionTimeWindow({
    config: props.config,
    gridScale: props.gridScale,
  });
  // The React adapter initializes config/plugins once. Recreate that runtime
  // only for structural changes; ordinary block edits still use set(events).
  const runtimeKey = JSON.stringify([
    props.selectedDate,
    timeWindow,
    slotStep,
    scheduleGridStep(props.config?.rounding_interval),
    props.config?.time_format ?? "24h",
    props.showCurrentTimeLine,
    themeMode,
  ]);
  return (
    <RevisionCalendarRuntime
      key={runtimeKey}
      {...props}
      timeWindow={timeWindow}
    />
  );
});

type GridProps = ReturnType<typeof revisionTimeWindow> & {
  visibleBlocks: Block[];
  selectedDate: string;
  columnRef: RefObject<HTMLDivElement | null>;
  gridStep: ReturnType<typeof scheduleGridStep>;
  isEditable: boolean;
  saved: Map<string, string>;
  savedRevision?: Revision;
  timeFormat: ClientConfig["time_format"];
  showCurrentTimeLine: boolean;
  scrollPositions?: RefObject<Map<string, number>>;
};

// A sorted, disjoint schedule already contains the complete layout. Bypass
// timezone conversion and collision detection when there are many cards.
export function canPositionDirectly(blocks: Block[], start: number, end: number) {
  if (blocks.length < 40) return false;
  let previousEnd = start;
  for (const block of blocks) {
    const minute = parseTime(block.start);
    if (minute < previousEnd || minute + block.duration > end) return false;
    previousEnd = minute + block.duration;
  }
  return true;
}

function MinuteMarker({ start, span }: { start: number; span: number }) {
  const now = useLocalClock();
  const elapsed = now.getHours() * 60 + now.getMinutes() - start;
  if (elapsed < 0 || elapsed >= span) return null;
  return <div className="sx__current-time-indicator" style={{ top: (100 * elapsed / span) + '%' }} />;
}

const MinuteGrid = memo(function MinuteGrid({
  visibleBlocks, selectedDate, columnRef, startBoundary, endBoundary, gridHeight, gridStep,
  isEditable, saved, savedRevision, timeFormat, showCurrentTimeLine, scrollPositions,
}: GridProps) {
  const span = endBoundary - startBoundary;
  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const preferred = scrollPositions?.current.get(selectedDate) ??
      (selectedDate === todayString() ? (new Date().getHours() - 1) * 60 : startBoundary);
    column.scrollTop = Math.max(0, preferred - startBoundary) * gridHeight / span;
  }, [columnRef, selectedDate, startBoundary, gridHeight, span, scrollPositions]);

  const locale = calendarLocale();
  const ticks = useMemo(() => Array.from({ length: Math.ceil(span / gridStep) }, (_, index) => {
    const minute = startBoundary + index * gridStep;
    const weight = minute % 60 === 0 ? 'hour' : minute % 30 === 0 ? 'half' : 'quarter';
    return <div key={minute} className="sx__week-grid__hour" style={{ height: gridHeight * gridStep / span }}>
      <span className={'sx__week-grid__hour-text planner-time-label planner-time-label--' + weight}>
        {formatClockLabel(formatTime(minute), timeFormat)}
      </span>
    </div>;
  }), [span, gridStep, gridHeight, startBoundary, timeFormat]);
  return <div className="sx__week-grid" style={{ paddingLeft: 60 }}>
    <div className="sx__week-grid__time-axis" aria-hidden="true">{ticks}</div>
    <div className="sx__time-grid-day" role="group"
      aria-label={new Date(selectedDate + 'T12:00:00').toLocaleDateString(locale, { dateStyle: 'long' })}>
      {showCurrentTimeLine && <MinuteMarker start={startBoundary} span={span} />}
      {visibleBlocks.map(block => (
        <div key={block.id} data-event-id={block.id}
          className={cn("sx__time-grid-event planner-calendar__event-shell",
            isEditable ? "planner-calendar__event-shell--editable" : "planner-calendar__event-shell--readonly",
            block.status === "done" && "planner-calendar__event-shell--done",
            block.status === "cancelled" && "planner-calendar__event-shell--cancelled")}
          style={{ top: (parseTime(block.start) - startBoundary) * gridHeight / span,
            height: block.duration * gridHeight / span, width: eventWidth + '%', padding: 0 }}>
          <PlannerTimeGridEvent calendarEvent={{ block, timeFormat, isEditable,
            isUnsaved: Boolean(savedRevision && saved.get(block.id) !== JSON.stringify(block)) }} />
        </div>
      ))}
    </div>
  </div>;
});

function ScheduleGrid({
  visibleBlocks, selectedDate, columnRef, startBoundary, endBoundary, gridHeight, gridStep,
  isEditable, saved, savedRevision, timeFormat, showCurrentTimeLine, scrollPositions, revision, isHistory,
}: GridProps & { revision: Revision; isHistory: boolean }) {
  const themeMode = useThemeMode();
  const eventsServicePlugin = useMemo(() => createEventsServicePlugin(), []);

  const plugins = useMemo(() => {
    return showCurrentTimeLine ? [eventsServicePlugin, createCurrentTimePlugin()] : [eventsServicePlugin];
  }, [eventsServicePlugin, showCurrentTimeLine]);

  const clock = useMemo(() => calendarClock(selectedDate), [selectedDate]);
  const events = useMemo(() => visibleBlocks.map((block) =>
    buildScheduleEvent({
      block,
      revision,
      clock,
      editable: isEditable,
      isUnsaved: Boolean(savedRevision && saved.get(block.id) !== JSON.stringify(block)),
      timeFormat,
    }),
  ), [clock, isEditable, revision, saved, savedRevision, timeFormat, visibleBlocks]);
  const eventsRef = useRef(events);
  const calendarRendered = useRef(false);
  useLayoutEffect(() => {
    const previous = eventsRef.current;
    eventsRef.current = events;
    if (calendarRendered.current) syncCalendarEvents(eventsServicePlugin, previous, events);
  }, [events, eventsServicePlugin]);

  // ── Calendar config ──
  const calendarConfig = useMemo<CalendarConfig>(
    () => ({
      views: [dayView],
      defaultView: dayView.name,
      selectedDate: Temporal.PlainDate.from(selectedDate),
      events,
      locale: calendarLocale(),
      timezone: localTimezone,
      isDark: themeMode === "dark",
      dayBoundaries: {
        start: formatDayBoundary(startBoundary),
        end: formatDayBoundary(endBoundary),
      },
      calendars: calendarLabels(),
      weekOptions: {
        gridHeight,
        nDays: 1,
        eventWidth,
        eventOverlap: false,
        gridStep,
        timeAxisFormatOptions:
          timeFormat === "12h"
            ? { hour: "numeric", minute: "2-digit", hour12: true }
            : { hour: "2-digit", minute: "2-digit", hour12: false },
      },
      callbacks: {
        onRender: () => {
          // The adapter can expose a CalendarApp before its plugins are ready.
          calendarRendered.current = true;
          eventsServicePlugin.set(eventsRef.current);
        },
      },
    }),
    // Only structural layout values — no events, no callback identities.
    // Events are synced reactively via the events service below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      selectedDate,
      startBoundary,
      endBoundary,
      gridStep,
      gridHeight,
      timeFormat,
      themeMode,
      eventsServicePlugin,
    ],
  );

  const calendarApp = useCalendarApp(calendarConfig, plugins);

  useEffect(() => {
    if (!calendarApp) return;
    const column = columnRef.current;
    if (!column) return;
    let frame = 0;
    let aligned = false;
    const syncGrid = () => {
      // Schedule-X supplies a date label on a generic container.
      for (const grid of column.querySelectorAll('.sx__date-grid[aria-label]:not([role])')) {
        grid.setAttribute('role', 'group');
      }
      if (isHistory) {
        const view = column.querySelector<HTMLElement>('.sx__view-container');
        if (view) view.tabIndex = -1;
      }
      // Schedule-X mounts its grid after the React adapter. Style its built-in
      // labels once the grid is present, and wait for scrollable content before
      // aligning the active day to the current hour.
      const hours =
        column.querySelectorAll<HTMLElement>(
          ".sx__week-grid__hour",
        ) ?? [];
      hours.forEach((hour, index) => {
        const label = hour.querySelector<HTMLElement>(
          ".sx__week-grid__hour-text",
        );
        if (!label) return;
        const minuteOfDay = startBoundary + index * gridStep;
        label.classList.add("planner-time-label");
        label.classList.toggle(
          "planner-time-label--hour",
          minuteOfDay % 60 === 0,
        );
        label.classList.toggle(
          "planner-time-label--half",
          minuteOfDay % 60 === 30,
        );
        label.classList.toggle(
          "planner-time-label--quarter",
          minuteOfDay % 30 !== 0,
        );
      });

      if (!aligned && column.scrollHeight > column.clientHeight) {
        const now = new Date();
        const preferredMinutes = scrollPositions?.current.get(selectedDate) ??
          (selectedDate === todayString()
            ? floorToHour(now.getHours() * 60 + now.getMinutes() - 60)
            : startBoundary);
        const minutes = Math.max(
          startBoundary,
          Math.min(preferredMinutes, endBoundary),
        );
        column.scrollTop =
          ((minutes - startBoundary) / (endBoundary - startBoundary)) *
          gridHeight;
        aligned = true;
      }

      const expectedHours = Math.ceil((endBoundary - startBoundary) / gridStep);
      if (
        hours.length >= expectedHours &&
        (aligned || column.scrollHeight <= column.clientHeight)
      ) {
        observer.disconnect();
      }
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncGrid);
    });
    observer.observe(column, { childList: true, subtree: true });
    frame = requestAnimationFrame(syncGrid);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [
    calendarApp, columnRef,
    isHistory,
    selectedDate,
    startBoundary,
    endBoundary,
    gridHeight,
    gridStep,
    scrollPositions,
  ]);

  return (
        <ScheduleXCalendar
          calendarApp={calendarApp}
          customComponents={scheduleXCustomComponents}
        />
  );
}

function RevisionCalendarRuntime({
  revision,
  savedRevision,
  selectedDate,
  config,
  isEditable,
  isHistory = false,
  showCurrentTimeLine,
  showHistory = false,
  scrollPositions,
  onColumnScroll,
  pendingEditRef,
  onDraftCreate,
  onDraftUpdate,
  onDraftDelete,
  timeWindow,
}: RevisionCalendarColumnProps & {
  timeWindow: ReturnType<typeof revisionTimeWindow>;
}) {
  const { t } = useTranslation();
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const [editorState, setEditorState] = useState<OpenEdit | null>(null);
  const [restored, setRestored] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const blockDrag = useRef<CalendarGesture | null>(null);
  const blockDragFrame = useRef(0);
  const cancelledPress = useRef(false);
  const [blockPreview, setBlockPreview] = useState<{
    items: { block: PreviewBlock; style: CSSProperties }[];
    error?: string;
  } | null>(null);
  const slotStep = Math.max(5, config?.rounding_interval ?? 15);
  const gridStep = scheduleGridStep(config?.rounding_interval);
  const defaultDuration = config?.default_duration ?? 60;
  const timeFormat = config?.time_format ?? "24h";
  const { startBoundary, endBoundary, gridHeight } = timeWindow;
  const span = endBoundary - startBoundary;
  const editingBlock = useMemo(
    () =>
      editorState && 'blockId' in editorState
        ? (revision.blocks.find((block) => block.id === editorState.blockId) ??
          null)
        : null,
    [editorState, revision.blocks],
  );
  const editingInitial = editorState && 'initial' in editorState ? editorState.initial : undefined;
  // Discarding the draft or saving a new block retires the id being edited.
  // An editor left without its block would keep the calendar from responding.
  if (editorState && !editingBlock && !editingInitial) setEditorState(null);
  if (isEditable && !restored) {
    setRestored(true);
    setEditorState(findEdit(selectedDate, revision.blocks));
  }
  // Applied, cancelled or left without its block: nothing remains to reopen.
  useEffect(() => {
    if (isEditable && !editorState) dropEdit(selectedDate);
  }, [isEditable, editorState, selectedDate]);

  const getEditorAnchor = useCallback(() => {
    const column = columnRef.current;
    if (!editorState || !column) return null;

    let anchor: InlineEditorAnchor;
    if ("blockId" in editorState) {
      const element = findBlockElement(surfaceRef.current, editorState.blockId);
      if (!element) return null;
      anchor = elementAnchor(element);
    } else {
      const day = column.querySelector('.sx__time-grid-day');
      if (!day) return null;
      const startMinutes = parseTime(editorState.initial.start);
      anchor = selectionAnchor({ dayRect: day.getBoundingClientRect(), startMinutes, endMinutes: startMinutes + editorState.initial.duration, startBoundary, endBoundary });
    }

    const right = anchor.left + anchor.width;
    const bottom = anchor.top + anchor.height;
    if (right <= 0 || bottom <= 0 || anchor.left >= window.innerWidth || anchor.top >= window.innerHeight) return null;
    for (const clip of [column, column.closest('.planner-workspace__body'), column.closest('.planner-calendar__revision-strip')]) {
      if (!clip) continue;
      const rect = clip.getBoundingClientRect();
      if (right <= rect.left || anchor.left >= rect.right || bottom <= rect.top || anchor.top >= rect.bottom) return null;
    }
    return anchor;
  }, [editorState, startBoundary, endBoundary]);

  const startBlockDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    cancelledPress.current = false;
    if (!isEditable || editorState || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    const grid = event.target.closest('.sx__time-grid-day');
    if (!grid) return;
    const id = event.target.closest('.sx__time-grid-event')?.getAttribute('data-event-id');
    const block = revision.blocks.find((candidate) => candidate.id === id);
    if (id && !block) return;
    blockDrag.current = {
      pointerId: event.pointerId,
      originY: event.clientY,
      originScroll: event.currentTarget.scrollTop,
      clientY: event.clientY,
      touchStarted: event.pointerType === 'touch' ? event.timeStamp : undefined,
      active: false,
      ...(block ? {
        kind: event.target.closest('.sx__time-grid-event-resize-handle') ? 'resize' : 'move',
        block,
      } : {
        kind: 'create',
        start: pointerToMinutes({ clientY: event.clientY, dayRect: grid.getBoundingClientRect(), startBoundary, endBoundary, slotStep }),
      }),
    };
  };

  const dragOffset = (drag: CalendarGesture, column: HTMLDivElement) => {
    const deltaY = drag.clientY - drag.originY + column.scrollTop - drag.originScroll;
    return Math.round(deltaY * span / gridHeight / slotStep) * slotStep;
  };

  const dragTiming = (drag: CalendarGesture, offset: number): BlockTiming => {
    if (drag.kind === 'create') {
      const end = Math.max(startBoundary, Math.min(endBoundary, drag.start + offset));
      const start = Math.min(drag.start, end);
      const duration = clampDuration(Math.abs(end - drag.start) || defaultDuration, config);
      return { start: formatTime(start), duration: Math.min(duration, endBoundary - start) };
    }
    const { start, duration } = drag.block;
    if (offset === 0) return { start, duration };
    const minutes = parseTime(start);
    if (drag.kind === 'resize') {
      return { start, duration: Math.min(endBoundary - minutes, clampDuration(duration + offset, config)) };
    }
    const next = Math.max(startBoundary, Math.min(endBoundary - duration, minutes + offset));
    return { start: formatTime(next), duration };
  };

  const updateBlockPreview = (column: HTMLDivElement) => {
    cancelAnimationFrame(blockDragFrame.current);
    blockDragFrame.current = requestAnimationFrame(() => {
      const drag = blockDrag.current;
      if (!drag?.active) return;
      const offset = dragOffset(drag, column);
      const grid = column.querySelector('.sx__time-grid-day');
      const surface = surfaceRef.current;
      if (!grid || !surface) return;
      const changed = drag.offset !== offset;
      if (changed) {
        drag.offset = offset;
        const timing = dragTiming(drag, offset);
        if (drag.kind === 'create') {
          drag.preview = { blocks: [{ id: 'new-block', label: t('planner.newBlock'), ...timing }] };
        } else {
          const original = new Map(revision.blocks.map((block) => [block.id, block]));
          try {
            const blocks = applyDraftUpdate(revision.blocks, drag.block.id, timing).filter((block) => {
              const before = original.get(block.id);
              return block.id === drag.block.id || before?.start !== block.start || before?.duration !== block.duration;
            });
            drag.preview = { blocks };
          } catch (error) {
            drag.preview = {
              blocks: [{ ...drag.block, ...timing }],
              error: error instanceof Error ? error.message : t('planner.noSpace'),
            };
          }
        }
      }
      const area = surface.getBoundingClientRect();
      const day = grid.getBoundingClientRect();
      const position = [day.left - area.left, day.top - area.top, day.width, day.height].join(',');
      if (drag.preview && (changed || position !== drag.previewPosition)) {
        drag.previewPosition = position;
        setBlockPreview({
          error: drag.preview.error,
          items: drag.preview.blocks.map((block) => {
            const start = parseTime(block.start);
            const anchor = selectionAnchor({ dayRect: day, startMinutes: start, endMinutes: start + block.duration, startBoundary, endBoundary });
            return { block, style: {
              left: anchor.left - area.left,
              top: anchor.top - area.top,
              width: anchor.width * eventWidth / 100,
              height: anchor.height,
            } };
          }),
        });
      }
      const scroller = column.getBoundingClientRect();
      const top = Math.max(0, scroller.top);
      const bottom = Math.min(window.innerHeight, scroller.bottom);
      const edge = 28;
      const rate = drag.clientY < top + edge ? -8 : drag.clientY > bottom - edge ? 8 : 0;
      const before = column.scrollTop;
      if (rate) column.scrollTop += rate;
      if (column.scrollTop !== before) updateBlockPreview(column);
    });
  };

  const moveBlockDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = blockDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.clientY = event.clientY;
    if (!drag.active) {
      if (Math.abs(event.clientY - drag.originY) < 4) return;
      if (drag.touchStarted !== undefined && event.timeStamp - drag.touchStarted < touchHoldMs) return;
      drag.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    updateBlockPreview(event.currentTarget);
  };

  const resetBlockDrag = useCallback(() => {
    const pointerId = blockDrag.current?.pointerId;
    blockDrag.current = null;
    cancelAnimationFrame(blockDragFrame.current);
    setBlockPreview(null);
    if (pointerId !== undefined && columnRef.current?.hasPointerCapture(pointerId)) {
      columnRef.current.releasePointerCapture(pointerId);
    }
  }, []);

  const finishBlockDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = blockDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    resetBlockDrag();
    if (!isEditable) return;

    drag.clientY = event.clientY;
    const timing = dragTiming(drag, drag.active ? dragOffset(drag, event.currentTarget) : 0);
    if (drag.kind === 'create') {
      if (onDraftCreate) setEditorState({ initial: { ...timing, label: '', type: config?.default_type ?? 'focus' } });
      return;
    }
    if (!drag.active || !onDraftUpdate) return;
    if (timing.start !== drag.block.start || timing.duration !== drag.block.duration) {
      try {
        onDraftUpdate(drag.block.id, timing);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t('planner.noSpace'));
      }
    }
  };

  const cancelBlockDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (blockDrag.current?.pointerId === event.pointerId) resetBlockDrag();
  };

  useEffect(() => {
    const column = columnRef.current;
    const preventPanDuringLongPress = (event: TouchEvent) => {
      const drag = blockDrag.current;
      if (drag?.touchStarted !== undefined && event.timeStamp - drag.touchStarted >= touchHoldMs && event.cancelable) {
        event.preventDefault();
      }
    };
    const cancelWithEscape = (event: KeyboardEvent) => {
      if (blockDrag.current && event.key === 'Escape') {
        event.preventDefault();
        // Releasing the button after Escape still produces a click.
        cancelledPress.current = true;
        resetBlockDrag();
      }
    };
    column?.addEventListener('touchmove', preventPanDuringLongPress, { passive: false });
    window.addEventListener('blur', resetBlockDrag);
    document.addEventListener('keydown', cancelWithEscape);
    return () => {
      cancelAnimationFrame(blockDragFrame.current);
      column?.removeEventListener('touchmove', preventPanDuringLongPress);
      window.removeEventListener('blur', resetBlockDrag);
      document.removeEventListener('keydown', cancelWithEscape);
    };
  }, [resetBlockDrag]);

  // Only readonly history can drop offscreen cards. The current column
  // retains every focus target, including blocks outside the viewport.
  const denseHistory = isHistory && revision.blocks.length >= 40;
  const [windowMinutes, setWindowMinutes] = useState({ from: 0, to: 0 });
  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column || !denseHistory) return;
    const update = () => {
      // Round outwards to hour boundaries and keep an extra hour for panning.
      const start = startBoundary + column.scrollTop * span / gridHeight;
      const from = floorToHour(start) - 60;
      const to = Math.ceil((start + column.clientHeight * span / gridHeight) / 60) * 60 + 60;
      setWindowMinutes(old => old.from === from && old.to === to ? old : { from, to });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(column);
    column.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      column.removeEventListener('scroll', update);
    };
  }, [denseHistory, gridHeight, span, startBoundary]);
  const visibleBlocks = useMemo(() => denseHistory ? revision.blocks.filter(block => {
    const start = parseTime(block.start);
    return start < windowMinutes.to && start + block.duration > windowMinutes.from;
  }) : revision.blocks, [denseHistory, revision.blocks, windowMinutes]);
  const saved = useMemo(
    () => new Map(savedRevision?.blocks.map((block) => [block.id, JSON.stringify(block)])),
    [savedRevision],
  );
  const openEditor = useCallback(
    (blockId: string) => {
      if (findBlockElement(surfaceRef.current, blockId)) setEditorState({ blockId });
    },
    [],
  );
  const direct = useMemo(() => canPositionDirectly(revision.blocks, startBoundary, endBoundary),
    [revision.blocks, startBoundary, endBoundary]);
  const grid = {
    visibleBlocks, selectedDate, columnRef, startBoundary, endBoundary, gridHeight, gridStep,
    isEditable, saved, savedRevision, timeFormat, showCurrentTimeLine, scrollPositions,
  };

  const scheduleSurfaceStyle = useMemo<CSSProperties>(() => {
    const gridSteps = Math.max(
      1,
      Math.ceil((endBoundary - startBoundary) / gridStep),
    );

    return {
      "--sx-week-grid-height": `${gridHeight}px`,
      "--sx-week-grid-hour-height": `${gridHeight / gridSteps}px`,
    } as CSSProperties;
  }, [endBoundary, gridHeight, gridStep, startBoundary]);

  return (
    <div
      ref={surfaceRef}
      className={cn(
        "planner-calendar__surface relative",
        !isEditable && "planner-calendar__surface--readonly",
      )}
      style={scheduleSurfaceStyle}
    >
      {isEditable && <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>}
      <div
        ref={columnRef}
        className="planner-calendar__column"
        data-testid="planner-calendar-column"
        tabIndex={isHistory ? -1 : undefined}
        onPointerDown={startBlockDrag}
        onPointerMove={moveBlockDrag}
        onPointerUp={finishBlockDrag}
        onPointerCancel={cancelBlockDrag}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) cancelBlockDrag(event);
        }}
        onScroll={(event) => {
          const column = event.currentTarget;
          scrollPositions?.current.set(selectedDate, startBoundary + column.scrollTop * span / gridHeight);
          onColumnScroll?.(column);
          if (blockDrag.current?.active) updateBlockPreview(column);
        }}
        onKeyDownCapture={(event) => {
          if (!isEditable || editorState || event.repeat || event.ctrlKey || event.metaKey ||
              event.nativeEvent.isComposing || !(event.target instanceof Element)) return;
          const id = event.target.closest('.sx__time-grid-event')?.getAttribute('data-event-id');
          if (!id) return;
          if (!event.altKey && !event.shiftKey && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            const index = revision.blocks.findIndex(block => block.id === id);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? revision.blocks.length - 1
              : index + (event.key === 'ArrowDown' ? 1 : -1);
            const block = revision.blocks[next];
            if (block) {
              const target = findBlockElement(surfaceRef.current, block.id)?.closest<HTMLElement>('.sx__time-grid-event');
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
            return;
          }
          if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            event.stopPropagation();
            const block = revision.blocks.find(item=>item.id===id);
            if (!block || !onDraftUpdate) return;
            const delta = event.key === 'ArrowUp' ? -slotStep : slotStep;
            const start = parseTime(block.start) + (event.shiftKey ? 0 : delta);
            const duration = block.duration + (event.shiftKey ? delta : 0);
            if (start < startBoundary || start + duration > endBoundary ||
                (event.shiftKey && (duration < (config?.min_duration ?? 15) || duration > (config?.max_duration ?? 480)))) {
              setAnnouncement(t('adjust.limit'));
              toast.error(t('adjust.limit'));
              return;
            }
            try {
              onDraftUpdate(id, event.shiftKey ? { duration } : { start: formatTime(start) });
              setAnnouncement(t('adjust.changed', {label:block.label, start:formatClockLabel(formatTime(start),timeFormat), duration:formatMinutes(duration)}));
              const origin = event.target;
              requestAnimationFrame(() => {
                if (document.activeElement !== origin && document.activeElement !== document.body) return;
                const target = findBlockElement(surfaceRef.current, id)?.closest<HTMLElement>('.sx__time-grid-event');
                target?.focus({ preventScroll:true });
                target?.scrollIntoView({block:'nearest',inline:'nearest'});
              });
            } catch (error) {
              const message = error instanceof Error ? error.message : t('planner.noSpace');
              setAnnouncement(message);
              toast.error(message);
            }
            return;
          }
          if (event.altKey || (event.key !== 'Enter' && event.key !== ' ')) return;
          // Cancel the activating key before the editor's focused input can submit.
          event.preventDefault();
          event.stopPropagation();
          openEditor(id);
        }}
        onClickCapture={(event) => {
          if (cancelledPress.current) {
            cancelledPress.current = false;
            return;
          }
          if (!isEditable || editorState || !(event.target instanceof Element)) return;
          const id = event.target.closest('.sx__time-grid-event')?.getAttribute('data-event-id');
          if (id) openEditor(id);
        }}
      >
        {direct ? (
          <MinuteGrid {...grid} />
        ) : (
          <ScheduleGrid {...grid} revision={revision} isHistory={isHistory} />
        )}
      </div>
      {blockPreview && isEditable && <div className="planner-gesture-preview" data-testid="calendar-gesture-preview" aria-hidden="true">
        {blockPreview.items.map(({ block, style }) => (
          <div key={block.id} className={cn('planner-gesture-preview__block', blockPreview.error && 'status-danger')} style={style}>
            <strong>{block.label}</strong> <span>{formatClockLabel(block.start, timeFormat)}</span>
            {blockPreview.error && <span>{blockPreview.error}</span>}
          </div>
        ))}
      </div>}
      {editorState && (editingBlock || editingInitial) && isEditable ? (
        <PlannerInlineEditor
          blocks={revision.blocks}
          config={config}
          key={editingBlock?.id ?? 'new-block'}
          block={editingBlock}
          date={selectedDate}
          initial={editingInitial}
          typed={editorState.values}
          getAnchor={getEditorAnchor}
          pendingEditRef={pendingEditRef}
          showHistory={showHistory}
          onSave={({ payload, changes }) => {
            if (editingBlock) onDraftUpdate?.(editingBlock.id, changes);
            else if (editingInitial) onDraftCreate?.(payload);
            setEditorState(null);
          }}
          onDelete={() => {
            if (editingBlock) onDraftDelete?.(editingBlock.id);
            setEditorState(null);
          }}
          onCancel={() => setEditorState(null)}
        />
      ) : null}
    </div>
  );
}

// Headers stay in the grid so its full width, order and navigation never
// depend on which Schedule-X instances are mounted. Read-only tracks have
// equal widths. Measure their actual spacing to include gaps and font scaling.
function historyWindow(strip: HTMLElement) {
  const count = strip.children.length - 1;
  if (count < 4 || strip.scrollWidth <= strip.clientWidth) return { start: 0, end: count };
  const bounds = strip.getBoundingClientRect();
  const first = strip.children[0].getBoundingClientRect().left;
  const stride = strip.children[1].getBoundingClientRect().left - first;
  if (stride <= 0) return { start: 0, end: count };
  // Include one extra track on either side while panning.
  return {
    start: Math.max(0, Math.floor((bounds.left - first) / stride) - 1),
    end: Math.min(count, Math.ceil((bounds.right - first) / stride) + 1),
  };
}

export function PlannerCalendarView({
  activeColumn,
  draftReason,
  historyRevisions,
  showHistory,
  onCloseHistory,
  selectedDate,
  currentRevision,
  savedRevision,
  canEdit,
  isCommittingDraft,
  config,
  scrollPositions,
  gridScale = 1,
  pendingEditRef,
  onDraftCreate,
  onDraftUpdate,
  onDraftDelete,
}: {
  draftReason?: string;
  activeColumn?: RefObject<HTMLElement | null>;
  historyRevisions: Revision[];
  showHistory: boolean;
  onCloseHistory: () => void;
  selectedDate: string;
  currentRevision: Revision | null;
  savedRevision?: Revision;
  canEdit: boolean;
  isCommittingDraft: boolean;
  config?: ClientConfig;
  scrollPositions?: RefObject<Map<string, number>>;
  gridScale?: number;
  pendingEditRef?: PendingEdit;
  onDraftCreate: (input: DraftBlockInput) => Block;
  onDraftUpdate: (blockId: string, payload: Record<string, unknown>) => void;
  onDraftDelete: (blockId: string) => void;
}) {
  const { t } = useTranslation();
  const stripRef = useRef<HTMLElement>(null);
  const mirroredScrolls = useRef(new WeakMap<HTMLElement, number>());
  const [historyNavigation, setHistoryNavigation] = useState({
    overflow: false, earlier: false, current: false, start: 0, end: 0,
  });
  const historyVisible = showHistory && historyRevisions.length > 0;
  const currentRevisionId = currentRevision?.id;
  const showCurrentTimeLine =
    selectedDate === todayString() && Boolean(config?.show_current_time_line ?? true);

  const updateHistoryNavigation = useCallback((strip: HTMLElement) => {
    const scrollRange = strip.scrollWidth - strip.clientWidth;
    const next = {
      overflow: scrollRange > 1,
      earlier: scrollRange + strip.scrollLeft > 1,
      current: strip.scrollLeft < -1,
      ...historyWindow(strip),
    };
    setHistoryNavigation((previous) =>
      previous.overflow === next.overflow && previous.earlier === next.earlier &&
      previous.current === next.current && previous.start === next.start && previous.end === next.end
        ? previous : next,
    );
  }, []);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!historyVisible || !strip) return;
    strip.scrollLeft = 0;
    updateHistoryNavigation(strip);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => updateHistoryNavigation(strip));
    observer.observe(strip);
    return () => observer.disconnect();
  }, [currentRevisionId, historyRevisions.length, historyVisible, selectedDate, updateHistoryNavigation]);

  const scrollToEarlierRevision = () => {
    const strip = stripRef.current;
    if (!strip) return;
    const left = strip.getBoundingClientRect().left;
    const earlier = Array.from(strip.children).findLast((column) => column.getBoundingClientRect().left < left - 1);
    if (earlier) strip.scrollBy({ left: earlier.getBoundingClientRect().left - left });
  };

  const syncColumnScroll = useCallback((source: HTMLElement) => {
    const top = source.scrollTop;
    const mirrored = mirroredScrolls.current.get(source);
    mirroredScrolls.current.delete(source);
    // Assigning scrollTop dispatches another scroll event on the receiving column.
    if (top === mirrored) return;
    for (const column of stripRef.current?.querySelectorAll<HTMLElement>('.planner-calendar__column') ?? []) {
      if (column === source || column.scrollTop === top) continue;
      column.scrollTop = top;
      mirroredScrolls.current.set(column, column.scrollTop);
    }
  }, []);

  return (
    <div className="planner-calendar grid gap-4">
      {historyVisible && historyNavigation.overflow && (
        <div role="group" aria-label={t('planner.historyNavigation')} className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" disabled={!historyNavigation.earlier} onClick={scrollToEarlierRevision}>
            <ChevronLeft aria-hidden="true" className="size-4" />
            {t('planner.earlierRevision')}
          </Button>
          <Button variant="outline" size="sm" disabled={!historyNavigation.current} onClick={() => stripRef.current?.scrollTo({ left: 0 })}>
            {t('planner.currentPlan')}
            <ChevronsRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      )}
      <section
        ref={stripRef}
        aria-label={historyVisible ? t('planner.planRevisions') : undefined}
        tabIndex={historyVisible ? 0 : undefined}
        className={cn("grid min-w-0", historyVisible && "planner-calendar__revision-strip")}
        onScroll={historyVisible ? (event) => updateHistoryNavigation(event.currentTarget) : undefined}
        onKeyDown={(event) => {
          if (!historyVisible || event.key !== "Escape" || event.target !== event.currentTarget) return;
          event.preventDefault();
          onCloseHistory();
        }}
      >
        {historyVisible && historyRevisions.map((revision, index) => (
          <section
            key={revision.id}
            aria-label={`${t('planner.revision')} ${revision.id}`}
            className="planner-calendar__revision grid min-w-0 gap-3"
            style={{ gridColumn: historyRevisions.length - index + 1 }}
          >
            <RevisionHeader revision={revision} isActive={false} />
            {index >= historyNavigation.start && index < historyNavigation.end && (
              <RevisionCalendarColumn
                revision={revision}
                selectedDate={selectedDate}
                config={config}
                scrollPositions={scrollPositions}
                gridScale={gridScale}
                isEditable={false}
                isHistory
                showCurrentTimeLine={false}
                onColumnScroll={syncColumnScroll}
              />
            )}
          </section>
        ))}
        <section
          aria-label={draftReason !== undefined ? t('inspect.draft') : currentRevisionId ? `${t('planner.revision')} ${currentRevisionId}` : undefined}
          className="planner-calendar__revision grid min-w-0 gap-3"
          ref={activeColumn}
          data-testid="planner-calendar"
        >
          {currentRevision ? (
            <>
              <RevisionHeader revision={currentRevision} isActive draftReason={draftReason} />
              <RevisionCalendarColumn
                key={selectedDate}
                revision={currentRevision}
                savedRevision={savedRevision}
                selectedDate={selectedDate}
                config={config}
                scrollPositions={scrollPositions}
                gridScale={gridScale}
                isEditable={canEdit && !isCommittingDraft}
                showCurrentTimeLine={showCurrentTimeLine}
                showHistory={historyVisible}
                onColumnScroll={historyVisible ? syncColumnScroll : undefined}
                pendingEditRef={pendingEditRef}
                onDraftCreate={onDraftCreate}
                onDraftUpdate={onDraftUpdate}
                onDraftDelete={onDraftDelete}
              />
            </>
          ) : (
            <div className="rounded-[var(--db-radius)] border border-dashed border-line bg-raised p-8 text-sm text-muted">
              {t('planner.emptyCalendar')}
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
