import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';
import type { PlanProposal } from '@/lib/api';
import { draftNamespace } from '@/lib/dataset';
import { ProposalsPage } from './ProposalsPage';

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const first = '2098-05-01';
const last = '2098-05-03';
const sessions = [first, last].map(date => ({ date, start: '09:00', duration: 60 }));
const proposal = {
  first, last, sessions, submission_id: 'submission', agent: 'assistant',
  task: { id: 'task', label: 'Write a chapter', status: 'todo' as const, details: {
    estimate: 120, priority: 1, project_id: null, deadline: null, after: null, waiting: false, repeat_days: null, steps: [],
  } },
};
type Outcome = 'save' | 'stale' | 'lost' | 'other' | 'expired' | 'missed';

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
});

function setup(outcome: Outcome = 'save', withAlternatives = false) {
  const calls: { action: string; body: Record<string, unknown> }[] = [];
  let row: PlanProposal = {
    id: 'row', proposal, status: 'pending', fingerprint: 'sent', block_ids: { [first]: 'one', [last]: 'two' },
    created_at: '2026-03-01T10:00:00Z', expires_at: outcome === 'expired' ? '2000-01-01T00:00:00Z' : '2098-05-07T10:00:00Z',
  };
  const others: PlanProposal[] = withAlternatives ? ['later', 'shorter', 'unrelated', 'closed'].map(id => ({
    ...row, id, status: id === 'closed' ? 'rejected' : 'pending',
    proposal: {
      ...proposal, agent: id, submission_id: id,
      task: { ...proposal.task, id: id === 'unrelated' ? 'same-label' : proposal.task.id },
      sessions: [{ date: first, start: '13:00', duration: id === 'shorter' ? 45 : 90 }],
    },
  })) : [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/storage/status')) return Response.json({ generation: 'proposals' });
    if (url.endsWith('/config')) return Response.json({ time_format: '24h', min_duration: 15, max_duration: 480 });
    if (url.includes('/plan/calendar?')) {
      const changed = outcome === 'missed' && calls.some(call => call.action === 'review');
      return Response.json(changed ? {
        [first]: [{ start: '11:00', duration: 30, task_id: proposal.task.id, label: proposal.task.label, id: 'peer' }],
      } : {});
    }
    if (url.endsWith('/plan/proposals')) return Response.json([row, ...others]);
    if (url.endsWith('/plan/proposals/row')) return Response.json(row);
    const action = url.split('/').at(-1)!;
    const body = JSON.parse(String(init?.body));
    calls.push({ action, body });
    const checked = { fingerprint: 'checked', block_ids: { [first]: 'new-one', [last]: 'new-two' } };
    if (action === 'review') return Response.json(checked);
    if (action === 'approve') {
      if (outcome === 'stale') return new Response('Saved plan changed', { status: 409 });
      row = { ...row, ...checked, status: 'approved', proposal: { ...proposal, sessions: body.sessions } };
      if (outcome === 'other') row.block_ids = { [first]: 'peer-one', [last]: 'peer-two' };
      if (outcome === 'lost' || outcome === 'other') throw new TypeError('Disconnected');
      return Response.json(row);
    }
    if (action === 'reject') {
      row = { ...row, status: 'rejected' };
      return Response.json(row);
    }
    throw new Error('Unexpected request ' + url);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<ProposalsPage />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    ),
  });
  return { calls, client, closeElsewhere: () => { row = { ...row, status: 'rejected' }; } };
}

async function edit() {
  fireEvent.click(await screen.findByRole('button', { name: 'Review proposal' }));
  const dialog = within(screen.getByRole('dialog'));
  const check = dialog.getByRole('button', { name: 'Check times' });
  await waitFor(() => expect(check).toBeEnabled());
  return { check, dialog };
}

async function preview() {
  const { check, dialog } = await edit();
  fireEvent.click(check);
  const save = await dialog.findByRole('button', { name: 'Approve and save' });
  await waitFor(() => expect(save).toBeEnabled());
  return { save, dialog };
}

it('previews the edited times and selection and submits the reviewed fingerprint exactly once', async () => {
  const { calls } = setup();
  const { check, dialog } = await edit();
  fireEvent.click(dialog.getAllByRole('checkbox')[1]);
  fireEvent.change(dialog.getByLabelText('Start time'), { target: { value: '11:30' } });
  fireEvent.change(dialog.getByLabelText('Duration (minutes)'), { target: { value: '45' } });
  expect(calls).toEqual([]);
  fireEvent.click(check);
  const save = await dialog.findByRole('button', { name: 'Approve and save' });
  expect(dialog.getByText(/11:30 – 12:15/)).toBeVisible();
  expect(dialog.getByText(/Omitted/)).toBeVisible();
  const selected = [{ date: first, start: '11:30', duration: 45 }];
  expect(calls).toEqual([{ action: 'review', body: { sessions: selected } }]);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(calls[1]).toEqual({ action: 'approve', body: { sessions: selected, fingerprint: 'checked' } });
  expect(calls).toHaveLength(2);
  expect(await screen.findByText('No proposals awaiting review')).toBeVisible();
});

it('cancels a rejection without a write, then rejects without touching a plan', async () => {
  const { calls } = setup();
  const reject = await screen.findByRole('button', { name: 'Reject' });
  fireEvent.click(reject);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls).toEqual([]);
  fireEvent.click(reject);
  fireEvent.click(screen.getByRole('button', { name: 'Reject proposal' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(calls).toEqual([{ action: 'reject', body: {} }]);
  expect(toast.success).toHaveBeenCalledWith('Proposal rejected. Your plans are unchanged.');
});

it('blocks a draft stored only in this tab until the reviewer omits that day', async () => {
  const { calls } = setup();
  const { check, dialog } = await edit();
  sessionStorage.setItem('deepblock.planner-draft.v2:' + draftNamespace(), JSON.stringify({
    [last]: {
      date: last, baseRevision: { blocks: [{ id: 'existing' }] }, blocks: [],
      operations: [{ type: 'delete', blockId: 'existing' }],
    },
  }));
  fireEvent.click(check);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Save or discard the draft');
  expect(calls).toEqual([]);
  fireEvent.click(dialog.getAllByRole('checkbox')[1]);
  fireEvent.click(check);
  expect(await dialog.findByRole('button', { name: 'Approve and save' })).toBeVisible();
  expect(calls).toEqual([{ action: 'review', body: { sessions: [sessions[0]] } }]);
});

it('blocks an edit left in the calendar editor after the server review', async () => {
  const { calls } = setup();
  const { save, dialog } = await preview();
  sessionStorage.setItem('deepblock.planner-draft.edit.v1:' + draftNamespace() + ':' + last, '{"initial":{}}');
  fireEvent.click(save);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Save or discard the draft');
  expect(calls.map(c => c.action)).toEqual(['review']);
});

it('shows a change since submission and requires a fresh review after a failed commit', async () => {
  const { calls } = setup('stale');
  const { save, dialog } = await preview();
  expect(dialog.getByText(/schedule changed since/)).toBeVisible();
  fireEvent.click(save);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Saved plan changed');
  expect(save).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Edit selection' }));
  expect(await dialog.findByRole('button', { name: 'Check times' })).toBeVisible();
  expect(calls.map(c => c.action)).toEqual(['review', 'approve']);
});

it('prevents approval once another reviewer has closed the proposal', async () => {
  const { calls, client, closeElsewhere } = setup();
  const { dialog } = await preview();
  closeElsewhere();
  await client.invalidateQueries({ queryKey: ['proposals'] });
  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('no longer pending'));
  expect(dialog.queryByRole('button', { name: 'Approve and save' })).not.toBeInTheDocument();
  expect(calls).toHaveLength(1);
});

it.each(['lost', 'other'] as const)('checks the exact stored choice after a lost response (%s)', async outcome => {
  const { calls } = setup(outcome);
  const { save, dialog } = await preview();
  fireEvent.click(save);
  if (outcome === 'lost') {
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The saved decision matches your request.'));
  } else {
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('no longer pending'));
    expect(toast.success).not.toHaveBeenCalled();
  }
  expect(calls.map(c => c.action)).toEqual(['review', 'approve']);
});

it('moves elapsed proposals to history without offering a decision', async () => {
  setup('expired');
  expect(await screen.findByText('No proposals awaiting review')).toBeVisible();
  fireEvent.click(screen.getByText(/Recent decisions/));
  expect(screen.getByText('Expired')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
});

it('shows existing task-linked time and invalidates the review when a day changes', async () => {
  const { calls, client } = setup();
  const { save, dialog } = await preview();
  client.setQueryData(['plan', 'calendar', first, last], {
    [last]: [{ start: '11:00', duration: 45, task_id: proposal.task.id, label: proposal.task.label, id: 'peer' }],
  });
  expect(await dialog.findByText(/45 min beyond the task estimate/)).toBeVisible();
  expect(dialog.getByRole('alert')).toHaveTextContent('Review the latest available times.');
  expect(save).toBeDisabled();
  expect(calls.map(c => c.action)).toEqual(['review']);
});

it('refreshes commitments in the proposed period even if a socket update was missed', async () => {
  setup('missed');
  const { save, dialog } = await preview();
  expect(dialog.getByText(/scheduled in this period 30 min/)).toBeVisible();
  expect(dialog.getByText(/30 min beyond the task estimate/)).toBeVisible();
  expect(save).toBeEnabled();
});

async function compare() {
  const buttons = await screen.findAllByRole('button', { name: 'Compare proposals' });
  expect(buttons).toHaveLength(3);
  fireEvent.click(buttons[0]);
  return within(screen.getByRole('region', { name: 'Compare proposals' }));
}

it('compares only live alternatives for the same task and never substitutes another after a peer decision', async () => {
  const { calls, closeElsewhere, client } = setup('save', true);
  const panel = await compare();
  expect(await panel.findByText('Longest session · 1h 30m')).toBeVisible();
  expect(panel.getAllByRole('option')).toHaveLength(2);
  fireEvent.change(panel.getByLabelText('Compare with'), { target: { value: 'shorter' } });
  expect(await panel.findByText('Longest session · 45 min')).toBeVisible();
  fireEvent.change(panel.getByLabelText('Latest end'), { target: { value: '08:00' } });
  expect(panel.getByRole('alert')).toHaveTextContent('Choose a start time');
  expect(panel.queryByRole('article')).not.toBeInTheDocument();
  closeElsewhere();
  await client.invalidateQueries({ queryKey: ['proposals'] });
  await waitFor(() => expect(panel.getByRole('alert')).toHaveTextContent('One of these proposals has closed'));
  expect(calls).toEqual([]);
});

it('carries the limits into the editor and saves only the checked counteroffer', async () => {
  const { calls } = setup('save', true);
  const panel = await compare();
  fireEvent.change(panel.getByLabelText('Earliest start'), { target: { value: '10:00' } });
  const primary = within(panel.getByRole('article', { name: 'assistant' }));
  const adjust = await primary.findByRole('button', { name: 'Try adjusted times' });
  await waitFor(() => expect(adjust).toBeEnabled());
  expect(primary.getAllByText('Available · 10:00 – 11:00')).toHaveLength(2);
  fireEvent.click(adjust);
  const dialog = within(screen.getByRole('dialog'));
  const check = dialog.getByRole('button', { name: 'Check times' });
  await waitFor(() => expect(check).toBeEnabled());
  expect(dialog.getByText('Keep sessions between 10:00 and 17:00')).toBeVisible();
  const start = dialog.getAllByLabelText('Start time')[0];
  expect(start).toHaveValue('10:00');
  fireEvent.change(start, { target: { value: '09:59' } });
  fireEvent.click(check);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Adjust or omit');
  expect(calls).toEqual([]);
  fireEvent.change(start, { target: { value: '10:30' } });
  fireEvent.click(check);
  const save = await dialog.findByRole('button', { name: 'Approve and save' });
  const adjusted = [{ ...sessions[0], start: '10:30' }, { ...sessions[1], start: '10:00' }];
  expect(calls).toEqual([{ action: 'review', body: { sessions: adjusted } }]);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(calls[1]).toEqual({ action: 'approve', body: { sessions: adjusted, fingerprint: 'checked' } });
  expect(calls).toHaveLength(2);
  expect(screen.getByText('3 awaiting review')).toBeVisible();
});

it('blocks a checked choice if the competing proposal closes in another client', async () => {
  const { calls, closeElsewhere, client } = setup('save', true);
  const panel = await compare();
  const review = await within(panel.getByRole('article', { name: 'later' })).findByRole('button', { name: 'Review proposal' });
  await waitFor(() => expect(review).toBeEnabled());
  fireEvent.click(review);
  const dialog = within(screen.getByRole('dialog'));
  const check = dialog.getByRole('button', { name: 'Check times' });
  await waitFor(() => expect(check).toBeEnabled());
  fireEvent.click(check);
  expect(await dialog.findByRole('button', { name: 'Approve and save' })).toBeVisible();
  closeElsewhere();
  await client.invalidateQueries({ queryKey: ['proposals'] });
  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('One of these proposals has closed'));
  expect(dialog.queryByRole('button', { name: 'Approve and save' })).not.toBeInTheDocument();
  expect(calls.map(call => call.action)).toEqual(['review']);
});
