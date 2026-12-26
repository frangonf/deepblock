import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';
import type { BacklogItem, SessionProposal } from '@/lib/api';
import { WeeklySessions } from './WeeklySessions';

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const monday = '2088-04-05';
const tuesday = '2088-04-06';
const task: BacklogItem = { id: 'task', label: 'Write', status: 'todo' };
const props = {
  first: monday, last: '2088-04-11', task, estimate: 150, linked: 30,
  sessions: [monday, tuesday].map(date => ({ date, start: 540, duration: 60 })),
  overlay: { first: monday, last: '2088-04-11', events: [] },
  dayFormat: new Intl.DateTimeFormat('en-GB', { weekday: 'long' }),
  timeFormat: '24h' as const,
  calendar: {},
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(outcome: 'saved' | 'stale' | 'lost' | 'peer' = 'saved') {
  const calls: { mode: string; proposal: SessionProposal; fingerprint?: string }[] = [];
  const checked: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/storage/status')) return Response.json({ generation: 'sessions' });
    if (url.endsWith('/plan/sessions')) {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      if (body.mode === 'commit') {
        if (outcome === 'stale') return new Response('Meeting added', { status: 409 });
        if (outcome !== 'saved') throw new TypeError('Disconnected');
      }
      return Response.json({ fingerprint: 'reviewed', block_ids: { [monday]: 'one', [tuesday]: 'two' } });
    }
    const date = url.split('/plan/')[1].split('?')[0];
    checked.push(date);
    if (outcome === 'stale') return Response.json({ revisions: [{ blocks: [] }] });
    const id = date === monday ? 'one' : outcome === 'peer' ? 'someone-else' : 'two';
    return Response.json({ revisions: [{ blocks: [{ id, metadata: { backlog_task_id: task.id } }] }] });
  });
  const client = new QueryClient();
  const view = render(<WeeklySessions {...props} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    ),
  });
  fireEvent.click(screen.getByText('Preview sessions across days'));
  return { calls, checked, rerender: view.rerender };
}

async function review() {
  fireEvent.click(screen.getByRole('button', { name: 'Review selected sessions' }));
  const save = await screen.findByRole('button', { name: 'Save all sessions' });
  await waitFor(() => expect(save).toBeEnabled());
  return save;
}

it('counts only checked sessions and commits the exact reviewed selection once', async () => {
  const { calls } = setup();
  const [first, second] = screen.getAllByRole('checkbox');
  fireEvent.click(first);
  expect(screen.getByRole('status')).toHaveTextContent('1h selected · 1h remaining');
  fireEvent.click(second);
  expect(screen.getByRole('button', { name: 'Review selected sessions' })).toBeDisabled();
  fireEvent.click(second);
  expect(calls).toHaveLength(0);
  const save = await review();
  expect(calls).toEqual([{ mode: 'preview', proposal: {
    task, first: monday, last: props.last, submission_id: expect.any(String),
    sessions: [{ date: tuesday, start: '09:00', duration: 60 }],
  } }]);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual({ mode: 'commit', proposal: calls[0].proposal, fingerprint: 'reviewed' });
});

it('lets the user back out and get a new preview without silently changing the selection', async () => {
  const { calls } = setup();
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  await review();
  fireEvent.click(screen.getByRole('button', { name: 'Edit selection' }));
  expect(screen.getAllByRole('checkbox')[1]).not.toBeChecked();
  await review();
  expect(calls.map(call => call.mode)).toEqual(['preview', 'preview']);
  expect(calls[0].proposal.sessions).toEqual(calls[1].proposal.sessions);
  expect(calls[0].proposal.submission_id).not.toBe(calls[1].proposal.submission_id);
});

it.each([
  ['calendar refresh', { overlay: { ...props.overlay } }],
  ['modified plan', { calendar: { [monday]: [] } }],
  ['change to linked work outside this week', { progress_fingerprint: 'changed' }],
  ['changed task', { task: { ...task, label: 'Revised' } }],
] satisfies [string, Partial<React.ComponentProps<typeof WeeklySessions>>][])('requires another review after a %s', async (_, changed) => {
  const { calls, rerender } = setup();
  const save = await review();
  rerender(<WeeklySessions {...props} {...changed} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Review the latest available times.');
  expect(save).toBeDisabled();
  expect(calls).toHaveLength(1);
});

it('rejects a review left open overnight even before the next clock update', async () => {
  const { calls } = setup();
  const save = await review();
  vi.setSystemTime(new Date('2088-04-07T10:00:00'));
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the latest available times.');
  expect(calls).toHaveLength(1);
});

it.each(['lost', 'peer', 'stale'] as const)('checks every date before claiming a failed save landed (%s)', async outcome => {
  const { calls, checked } = setup(outcome);
  const save = await review();
  fireEvent.click(save);
  if (outcome === 'lost') {
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('These changes did go through. Only the reply was lost.'));
  } else {
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the selected days before trying again.');
    expect(toast.success).not.toHaveBeenCalled();
    expect(save).toBeDisabled();
  }
  expect(checked).toEqual([monday, tuesday]);
  expect(calls.map(call => call.mode)).toEqual(['preview', 'commit']);
});
