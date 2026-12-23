import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as api from '@/lib/api';
import { setFormDirty } from '@/lib/dataset';
import { AppUpdate } from './AppUpdate';

vi.mock('@/lib/api', async (original) => ({
  ...await original<typeof api>(), checkForUpdate: vi.fn(), downloadUpdate: vi.fn(), installUpdate: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.checkForUpdate).mockResolvedValue({ version: '1.0.0', notes: '- Faster' });
  vi.mocked(api.downloadUpdate).mockResolvedValue();
  vi.mocked(api.installUpdate).mockResolvedValue();
  render(<QueryClientProvider client={new QueryClient()}><AppUpdate /></QueryClientProvider>);
});
afterEach(() => setFormDirty('test', false));

const check = () => fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
const install = async () => fireEvent.click(await screen.findByRole('button', { name: 'Back up, update and restart' }));

it('contacts GitHub only after a click', async () => {
  expect(api.checkForUpdate).not.toHaveBeenCalled();
  vi.mocked(api.checkForUpdate).mockResolvedValue(null);
  check();
  expect(await screen.findByText('You have the latest published version.')).toBeInTheDocument();
});

it('shows the version and notes, then downloads and installs', async () => {
  check();
  expect(await screen.findByText('Version 1.0.0 is available.')).toBeInTheDocument();
  expect(screen.getByText('- Faster')).toBeInTheDocument();
  expect(api.downloadUpdate).not.toHaveBeenCalled();
  await install();
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
});

it('keeps unsaved work by refusing to download', async () => {
  setFormDirty('test', true);
  check();
  await install();
  expect(await screen.findByRole('alert')).toHaveTextContent('Save or discard');
  expect(api.downloadUpdate).not.toHaveBeenCalled();
});

it('does not install over work typed during the download', async () => {
  let finish = () => {};
  vi.mocked(api.downloadUpdate).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  check();
  await install();
  await waitFor(() => expect(api.downloadUpdate).toHaveBeenCalledOnce());
  setFormDirty('test', true);
  act(() => finish());
  expect(await screen.findByRole('alert')).toHaveTextContent('Save or discard');
  expect(api.installUpdate).not.toHaveBeenCalled();
});

it('lets a failed install be retried', async () => {
  vi.mocked(api.installUpdate).mockRejectedValueOnce(new Error('No backup'));
  check();
  await install();
  expect(await screen.findByRole('alert')).toHaveTextContent('No backup');
  await install();
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(2));
});
