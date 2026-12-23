import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as api from '@/lib/api';
import { setFormDirty } from '@/lib/dataset';
import { AppUpdate } from './AppUpdate';

vi.mock('@/lib/api', async (original) => ({
  ...await original<typeof api>(), checkForUpdate: vi.fn(), downloadUpdate: vi.fn(), installUpdate: vi.fn(),
}));

let client: QueryClient;
const settings = () => render(<QueryClientProvider client={client}><AppUpdate /></QueryClientProvider>);
beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  vi.mocked(api.checkForUpdate).mockResolvedValue({ version: '1.0.0', notes: '- Faster' });
  vi.mocked(api.downloadUpdate).mockResolvedValue();
  vi.mocked(api.installUpdate).mockResolvedValue();
});
afterEach(() => setFormDirty('test', false));

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

it('contacts GitHub only after a click', async () => {
  vi.mocked(api.checkForUpdate).mockResolvedValue(null);
  settings();
  expect(api.checkForUpdate).not.toHaveBeenCalled();
  await press('Check for updates');
  expect(await screen.findByText('You have the latest published version.')).toBeInTheDocument();
});

it('checks, downloads and restarts as three separate choices', async () => {
  settings();
  await press('Check for updates');
  expect(await screen.findByText('Version 1.0.0 is available.')).toBeInTheDocument();
  expect(screen.getByText('- Faster')).toBeInTheDocument();
  expect(api.downloadUpdate).not.toHaveBeenCalled();
  await press('Download');
  expect(await screen.findByText('Version 1.0.0 is ready.')).toBeInTheDocument();
  expect(api.installUpdate).not.toHaveBeenCalled();
  await press('Restart to update');
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Restarting…' })).toBeDisabled();
});

it('finishes the download while another page is open', async () => {
  let finish = () => {};
  vi.mocked(api.downloadUpdate).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const { unmount } = settings();
  await press('Check for updates');
  await press('Download');
  expect(await screen.findByRole('button', { name: 'Downloading…' })).toBeDisabled();
  unmount();
  await act(async () => finish());
  settings();
  expect(await screen.findByRole('button', { name: 'Restart to update' })).toBeEnabled();
  expect(api.downloadUpdate).toHaveBeenCalledOnce();
});

it('does not restart over unsaved work', async () => {
  settings();
  await press('Check for updates');
  await press('Download');
  setFormDirty('test', true);
  await press('Restart to update');
  expect(await screen.findByRole('alert')).toHaveTextContent('Save or discard');
  expect(api.installUpdate).not.toHaveBeenCalled();
  setFormDirty('test', false);
  await press('Restart to update');
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledOnce());
});

it('lets a failed download be retried', async () => {
  vi.mocked(api.downloadUpdate).mockRejectedValueOnce(new Error('Bad signature'));
  settings();
  await press('Check for updates');
  await press('Download');
  expect(await screen.findByRole('alert')).toHaveTextContent('Bad signature');
  await press('Download');
  expect(await screen.findByRole('button', { name: 'Restart to update' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
