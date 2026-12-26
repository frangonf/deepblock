import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { restoreRevision } from '@/lib/api';
import { createDraftBlock } from './calendarDraft';
import { RevisionInspector } from './RevisionInspector';

vi.mock('@/lib/api', () => ({ restoreRevision: vi.fn() }));

it('requires a new preview after an edit under the same revision letter and uses the reviewed snapshots', async () => {
  const date = '2060-01-03';
  const block = createDraftBlock({ label: 'Lunch', start: '12:00', duration: 30, type: 'break' });
  const a = { id: 'A', reason: 'Morning', created_at: '2060-01-03T08:00:00', blocks: [block] };
  const b = { ...a, id: 'B', blocks: [{ ...block, start: '13:00' }] };
  const c = { ...a, id: 'C', reason: 'Restored from revision A' };
  const changed = { ...b, blocks: [{ ...b.blocks[0], focus_rating: 3 }] };
  const close = vi.fn();
  const onRestored = vi.fn().mockResolvedValue(undefined);
  const client = new QueryClient();
  vi.mocked(restoreRevision).mockResolvedValue(c);
  const view = (head: typeof b) => (
    <QueryClientProvider client={client}>
      <RevisionInspector
        date={date}
        revisions={[a, head]}
        editable
        timeFormat="24h"
        reason=""
        close={close}
        onRestored={onRestored}
      />
    </QueryClientProvider>
  );
  const button = (name: string) => screen.getByRole('button', { name });
  const { rerender } = render(view(b));
  fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
  expect(restoreRevision).not.toHaveBeenCalled();
  fireEvent.click(button('Preview restore'));
  const submit = await screen.findByRole('button', { name: 'Save as new revision' });
  expect(restoreRevision).toHaveBeenCalledWith(
    { source_revision: a, base_revision: b, mode: 'preview' },
    date,
  );
  rerender(view(changed));
  expect(submit).toBeDisabled();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(button('Back to history'));
  fireEvent.click(button('Preview restore'));
  fireEvent.click(await screen.findByRole('button', { name: 'Save as new revision' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(restoreRevision).toHaveBeenCalledTimes(3);
  expect(restoreRevision).toHaveBeenLastCalledWith(
    { source_revision: a, base_revision: changed, mode: 'commit' },
    date,
  );
  expect(onRestored).toHaveBeenCalledOnce();
});

it('shows the retained draft without a misleading diff when the edits cannot be applied', () => {
  const write = createDraftBlock({ label: 'Write', start: '09:15', duration: 30, type: 'focus' });
  const lunch = createDraftBlock({ label: 'Lunch', start: '12:00', duration: 30, type: 'break' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RevisionInspector
        date="2060-01-03"
        revisions={[{ id: 'B', reason: 'Moved', created_at: '2060-01-03T08:00:00', blocks: [lunch] }]}
        draft={[write]}
        rebasePreview={{ kind: 'blocked', message: 'Write was removed elsewhere' }}
        reason="Protect writing time"
        editable
        timeFormat="24h"
        close={vi.fn()}
        onRestored={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Write was removed elsewhere');
  expect(screen.getByRole('combobox', { name: 'Base revision' })).toBeDisabled();
  expect(screen.getByText('Write')).toBeVisible();
  expect(screen.getByText('Protect writing time')).toBeVisible();
  expect(screen.queryByText('Removed')).not.toBeInTheDocument();
});
