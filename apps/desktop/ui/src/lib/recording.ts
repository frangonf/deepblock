import { useQuery } from '@tanstack/react-query';
import { datasetGeneration } from './dataset';
import { invokeTauriCommand, isTauriRuntime } from './runtime';
import { shiftDate } from './local-date';

export type RecordingStatus = { supported: boolean; state: 'off' | 'starting' | 'paused' | 'recording' | 'unavailable' };
export type RecordingAction = 'start' | 'pause' | 'resume' | 'stop' | 'erase';
export type Sample = { id: number; session: string; sequence: number; elapsed: number; at: number; app: string | null; workspace: number | null; project: string | null; mapped_at: number | null };

export function useRecordingStatus() {
  return useQuery({
    queryKey: ['recording'],
    queryFn: () => invokeTauriCommand<RecordingStatus>('recording_status'),
    enabled: isTauriRuntime(), retry: false, refetchInterval: 15000,
  });
}
export function changeRecording(action: RecordingAction, excluded: string[] = [], days = 7, contextual = '') {
  return invokeTauriCommand<RecordingStatus>('recording_control', {
    generation: datasetGeneration(), control: action === 'start' ? { action, excluded, days, contextual } : { action },
  });
}
export function forgetInterval(first:number,last:number) {
  return invokeTauriCommand<RecordingStatus>('recording_control', {
    generation:datasetGeneration(),control:{action:'forget',first,last},
  });
}
export function mapProject(sample: number, project: string | null) {
  return invokeTauriCommand<RecordingStatus>('recording_control', {
    generation: datasetGeneration(), control: { action: 'map', sample, project },
  });
}
export function useSamples(date: string) {
  const generation = datasetGeneration();
  return useQuery({
    queryKey: ['observations', generation, date], gcTime: 0, retry: false,
    enabled: isTauriRuntime() && !!generation, refetchInterval: 15000,
    queryFn: () => invokeTauriCommand<Sample[]>('recording_samples', {
      generation, from: new Date(date + 'T00:00:00').getTime(),
      until: new Date(shiftDate(date, 1) + 'T00:00:00').getTime(),
    }),
  });
}

// Only adjacent observations from the same clock epoch can bound an interval.
// A foreground window says nothing about whether the person was at the device.
export function intervals(rows: Sample[]) {
  return rows.slice(1).map((end, i) => {
    const start = rows[i];
    const duration = end.at - start.at;
    const known = start.app && start.app === end.app && start.workspace === end.workspace && start.session === end.session &&
      start.sequence + 1 === end.sequence && duration > 0 && duration <= 20000 &&
      Math.abs(duration - (end.elapsed - start.elapsed)) <= 1000;
    return { start, end, duration, app: known ? start.app : null };
  });
}
export function timeline(rows: Sample[]) {
  const entries: ReturnType<typeof intervals> = [];
  for (const interval of intervals(rows)) {
    const last = entries.at(-1);
    if (last && last.app === interval.app && (!last.app || last.start.workspace === interval.start.workspace)) {
      last.end = interval.end;
      last.duration += interval.duration;
    } else entries.push(interval);
  }
  return entries;
}
