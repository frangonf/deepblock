import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Block, ClientConfig, Revision } from '@/lib/api';
import { PlannerDraftControls } from './PlannerDraftControls';
import { canPositionDirectly, PlannerCalendarView, plannerBlockAnchor, revisionTimeWindow } from './PlannerCalendarView';

const setEvents = vi.fn();
const updateEvent = vi.fn();
const getEvent = vi.fn();
let calendarReady: () => void;

vi.mock('@schedule-x/calendar', () => ({
  createViewDay: () => ({ name: 'day' }),
}));

vi.mock('@schedule-x/current-time', () => ({
  createCurrentTimePlugin: () => ({ name: 'current-time' }),
}));

vi.mock('@schedule-x/events-service', () => ({
  createEventsServicePlugin: () => ({ set: setEvents, get: getEvent, update: updateEvent }),
}));

vi.mock('@schedule-x/react', () => ({
  ScheduleXCalendar: () => <div data-testid="schedule-x-calendar" />,
  useCalendarApp: (config: { callbacks: { onRender: () => void } }) => {
    calendarReady = config.callbacks.onRender;
    return { name: 'calendar-app' };
  },
}));

function makeBlock(overrides: Partial<Block> = {}): Block {
  return {
    id: 'block-1',
    label: 'Deep work',
    start: '09:00',
    duration: 60,
    type: 'focus',
    status: 'proposed',
    created_at: '2026-04-20T09:00:00Z',
    metadata: {},
    content_path: null,
    focus_rating: null,
    actual_duration: null,
    next_action: null,
    artifacts: [],
    reality: null,
    ...overrides,
  };
}

function makeRevision(id: string, blocks: Block[]): Revision {
  return {
    id,
    created_at: `2026-04-20T0${id}:00:00Z`,
    reason: id === 'A' ? 'Initial plan' : `Revision ${id}`,
    blocks,
  };
}

function renderPlannerCalendarView({
  historyRevisions = [makeRevision('A', [makeBlock()])],
  currentRevision = makeRevision('B', [makeBlock({ id: 'block-2', label: 'Review draft' })]),
  showHistory = false,
  isDraftDirty = true,
  isCommittingDraft = false,
  config = undefined,
}: {
  historyRevisions?: Revision[];
  currentRevision?: Revision | null;
  showHistory?: boolean;
  isDraftDirty?: boolean;
  isCommittingDraft?: boolean;
  config?: ClientConfig;
} = {}) {
  const onDraftCreate = vi.fn(() => makeBlock({ id: 'draft-1' }));
  const onDraftUpdate = vi.fn();
  const onDraftDelete = vi.fn();
  const onCommitDraft = vi.fn(async () => {});
  const onDiscardDraft = vi.fn();

  render(
    <>
    <PlannerDraftControls onInspect={vi.fn()} dirty={isDraftDirty} saving={isCommittingDraft} conflict={false} changeCount={1} reason="" onReasonChange={vi.fn()} onSave={onCommitDraft} onDiscard={onDiscardDraft} onRebase={() => {}} />
    <PlannerCalendarView
      historyRevisions={historyRevisions}
      showHistory={showHistory}
      onCloseHistory={vi.fn()}
      selectedDate="2026-04-20"
      currentRevision={currentRevision}
      canEdit
      config={config}
      isCommittingDraft={isCommittingDraft}
      onDraftCreate={onDraftCreate}
      onDraftUpdate={onDraftUpdate}
      onDraftDelete={onDraftDelete}
    />
    </>,
  );

  return {
    onDraftCreate,
    onDraftUpdate,
    onDraftDelete,
    onCommitDraft,
    onDiscardDraft,
  };
}

describe('PlannerCalendarView', () => {
  it('patches one event, skips equivalent copies and publishes ripples and reorders atomically', () => {
    const first = makeBlock();
    const second = makeBlock({ id: 'other', start: '10:00' });
    const saved = makeRevision('A', [first, second]);
    const view = (blocks: Block[]) => (
      <PlannerCalendarView
        selectedDate="2026-04-20"
        currentRevision={makeRevision('A', blocks)}
        savedRevision={saved}
        historyRevisions={[]}
        showHistory={false}
        canEdit
        isCommittingDraft={false}
        onCloseHistory={vi.fn()}
        onDraftCreate={vi.fn()}
        onDraftUpdate={vi.fn()}
        onDraftDelete={vi.fn()}
      />
    );
    const { rerender } = render(view(saved.blocks));
    calendarReady();
    setEvents.mockClear();
    getEvent.mockReturnValue(first);
    rerender(view(structuredClone(saved.blocks)));
    expect(setEvents).not.toHaveBeenCalled();
    expect(updateEvent).not.toHaveBeenCalled();
    const edited = { ...first, metadata: { fixed_time: true } };
    rerender(view([edited, second]));
    expect(updateEvent).toHaveBeenCalledWith(expect.objectContaining({ block: edited, isUnsaved: true }));
    expect(setEvents).not.toHaveBeenCalled();

    const shifted = [{ ...first, duration: 75 }, { ...second, start: '10:15' }];
    rerender(view(shifted));
    expect(setEvents).toHaveBeenCalledTimes(1);
    expect(setEvents.mock.lastCall?.[0].map((event: { block: Block }) => event.block)).toEqual(shifted);
    rerender(view(shifted.toReversed()));
    expect(setEvents).toHaveBeenCalledTimes(2);
    rerender(view([second]));
    expect(setEvents).toHaveBeenCalledTimes(3);
    getEvent.mockReturnValue(undefined);
    rerender(view([{ ...second, label: 'Recover a missing event' }]));
    expect(setEvents).toHaveBeenCalledTimes(4);
    expect(updateEvent).toHaveBeenCalledTimes(1);
  });

  describe('plannerBlockAnchor', () => {
    it('positions the inline editor to the left of the block when history is visible', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });

      const position = plannerBlockAnchor({ left: 400, top: 200, width: 100, height: 100 }, true, { width: 352, height: 560 });

      expect(position).toEqual({ left: 32, top: 200 });
    });

    it('clamps the inline editor inside the right viewport edge when history is hidden', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });

      const position = plannerBlockAnchor({ left: 1000, top: 200, width: 100, height: 100 }, false, { width: 352, height: 560 });

      expect(position).toEqual({ left: 912, top: 200 });
    });

    it.each([false, true])('clamps using the measured panel dimensions (history: %s)', (showHistory) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });

      const position = plannerBlockAnchor({ left: 1600, top: 650, width: 100, height: 100 }, showHistory, { width: 588, height: 432 });

      expect(position).toEqual({ left: 420, top: 272 });
    });
  });

  describe('revisionTimeWindow', () => {
    it('uses full-day boundaries for revision columns by default', () => {
      const result = revisionTimeWindow({});

      expect(result).toEqual({
        startBoundary: 0,
        endBoundary: 1440,
        gridHeight: 1440,
      });
    });

    it('scales the grid without changing the time boundaries', () => {
      const result = revisionTimeWindow({ gridScale: 1.25 });

      expect(result).toEqual({
        startBoundary: 0,
        endBoundary: 1440,
        gridHeight: 1800,
      });
    });
  });

  describe('draft controls', () => {
    it('shows requested history and triggers draft actions', () => {
      const { onCommitDraft, onDiscardDraft } = renderPlannerCalendarView({ showHistory: true });
      expect(screen.getByRole('region', { name: 'Plan revisions' })).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('planner-discard-draft'));
      fireEvent.click(screen.getByTestId('planner-commit-replan'));

      expect(onDiscardDraft).toHaveBeenCalledTimes(1);
      expect(onCommitDraft).toHaveBeenCalledTimes(1);
    });

    it('shows the saved state and disables draft actions when nothing is staged', () => {
      renderPlannerCalendarView({ isDraftDirty: false });

      expect(screen.queryByRole('region', { name: 'Plan revisions' })).not.toBeInTheDocument();
      expect(screen.getByText('All changes saved')).toBeInTheDocument();
      expect(screen.queryByTestId('planner-discard-draft')).not.toBeInTheDocument();
      expect(screen.getByTestId('planner-commit-replan')).toBeDisabled();
    });
  });
});

it('positions all dense blocks up to midnight and defers collisions and clipping to Schedule-X', () => {
  const blocks = Array.from({ length: 48 }, (_, index) => makeBlock({
    id: 'item-' + index,
    start: String(Math.floor(index / 2)).padStart(2, '0') + (index % 2 ? ':30' : ':00'),
    duration: 30,
  }));
  expect(canPositionDirectly(blocks, 0, 1440)).toBe(true);
  expect(canPositionDirectly(blocks, 60, 1440)).toBe(false);
  expect(canPositionDirectly(blocks, 0, 1380)).toBe(false);
  expect(canPositionDirectly(blocks.toReversed(), 0, 1440)).toBe(false);
  renderPlannerCalendarView({ currentRevision: makeRevision('B', blocks) });
  expect(screen.getAllByTestId('calendar-event')).toHaveLength(48);
  expect(screen.getAllByRole('button', { name: /Deep work/ }).at(-1)).toHaveAccessibleName(/23:30.*24:00/);
  blocks[0].duration++;
  expect(canPositionDirectly(blocks, 0, 1440)).toBe(false);
});
