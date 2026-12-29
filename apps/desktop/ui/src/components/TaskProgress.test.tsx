import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { test, expect } from 'vitest';
import { taskProgress } from '@/lib/task-progress';
import { TaskProgress } from './TaskProgress';

test('a missed session needs a decision and a later commitment reduces the shortfall', () => {
  const block = { date: '2090-03-04', id: 'm', start: '09:00', duration: 120, actual_duration: null, completed: null };
  const progress = taskProgress([
    { ...block, actual_duration: 60 },
    { ...block, id: 't', date: '2090-03-05' },
    { ...block, id: 'n', date: '2090-04-04' },
  ], '2090-03-06', 540);
  render(<MemoryRouter><TaskProgress progress={progress} estimate={360} timeFormat="24h" /></MemoryRouter>);
  expect(screen.getByText('1h')).toBeInTheDocument();
  expect(screen.getByText('2h')).toBeInTheDocument();
  expect(screen.getByText('1')).toBeInTheDocument();
  const effort = screen.getByRole('spinbutton', { name: 'Remaining effort in minutes' });
  expect(effort).toHaveValue(300);
  expect(screen.queryByRole('status')).toBeNull();
  const confirm = screen.getByRole('button', { name: 'Confirm remaining effort' });
  fireEvent.change(effort, { target: { value: '240' } });
  fireEvent.click(confirm);
  expect(screen.getByRole('status')).toHaveTextContent('Still to schedule · 2h');
  fireEvent.change(effort, { target: { value: '' } });
  expect(screen.queryByRole('status')).toBeNull();
  expect(confirm).toBeDisabled();
  fireEvent.change(effort, { target: { value: '0' } });
  fireEvent.click(confirm);
  expect(screen.getByRole('status')).toHaveTextContent('0 min');
});

test('a session starting keeps the confirmed answer and does not count its time again', () => {
  const block = { date: '2090-03-06', id: 'm', start: '08:00', duration: 60, actual_duration: null, completed: null };
  const sessions = [{ ...block, actual_duration: 60 }, { ...block, id: 'n', start: '10:00' }];
  const view = (minute: number) => (
    <MemoryRouter>
      <TaskProgress progress={taskProgress(sessions, '2090-03-06', minute)} estimate={240} timeFormat="24h">
        {(remaining, scheduled) => <output>{remaining} − {scheduled}</output>}
      </TaskProgress>
    </MemoryRouter>
  );
  const { rerender } = render(view(599));
  const effort = screen.getByRole('spinbutton', { name: 'Remaining effort in minutes' });
  fireEvent.change(effort, { target: { value: '150' } });
  rerender(view(600));
  expect(effort).toHaveValue(150);
  rerender(view(599));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm remaining effort' }));
  expect(screen.getByText('150 − 60')).toBeInTheDocument();
  for (const minute of [600, 661]) {
    rerender(view(minute));
    expect(screen.getByText('150 − 60')).toBeInTheDocument();
    expect(screen.getByText('Still to schedule · 1h 30m')).toBeInTheDocument();
  }
});
