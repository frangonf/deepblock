import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { getNote } from '@/lib/api';
import { invokeTauriCommand } from '@/lib/runtime';
import { WorkContext } from './WorkContext';

vi.mock('@/lib/runtime', () => ({ isTauriRuntime: () => true, invokeTauriCommand: vi.fn() }));
vi.mock('@/lib/dataset', () => ({ datasetGeneration: () => 'fixture' }));
vi.mock('@/lib/api', () => ({
  getPlan: async () => ({ revisions: [{ blocks: [] }] }),
  getContext: async () => ({ projects: [{ id: 'notes', name: 'Documentation' }] }),
  getNote: vi.fn(async () => ({ content: 'Private line\n## Draft [[project:notes]]' })),
}));

it('only reads retained samples and removes their note matches after observation deletion', async () => {
  const date = '2092-01-08';
  const client = new QueryClient();
  vi.mocked(invokeTauriCommand).mockResolvedValue([1, 2].map(id => ({
    id, sequence: id, elapsed: id * 15000, at: new Date(date + 'T09:00:00').getTime() + id * 15000,
    session: 'fixture', app: 'kitty · git · main · docs', workspace: 0, project: 'notes', mapped_at: null,
  })));
  render(<QueryClientProvider client={client}><MemoryRouter><WorkContext date={date} /></MemoryRouter></QueryClientProvider>);
  expect(invokeTauriCommand).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Review work context'));
  expect(await screen.findByText(/kitty · git · main · docs/)).toBeVisible();
  expect(await screen.findByText('Mapped to Documentation')).toBeVisible();
  expect(screen.getByText(/Samples 1–2/)).toBeVisible();
  expect(getNote).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(await screen.findByText(/## Draft/)).toBeVisible();
  expect(screen.queryByText('Private line')).toBeNull();
  client.setQueryData(['observations', 'fixture', date], []);
  await waitFor(() => expect(screen.queryByText(/## Draft/)).toBeNull());
  expect(screen.queryByText(/kitty/)).toBeNull();
  expect(screen.getByText(/No stable foreground samples/)).toBeVisible();
  expect(vi.mocked(invokeTauriCommand).mock.calls.map(call => call[0])).toEqual(['recording_samples']);
});
