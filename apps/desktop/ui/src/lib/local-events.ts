export interface LocalEvent {
  event: string;
  type?: string;
  date?: string;
  sequence?: number;
}

// The server owns the sequence for its lifetime. Each socket starts a new baseline.
export function missedChange(previous: number | undefined, current: number | undefined) {
  return previous !== undefined && current !== previous + 1;
}

export function affectedByDay(key: readonly unknown[], date: string) {
  const [kind, scope, start, end] = key;
  if (kind === 'plan') {
    if (scope === 'task-progress') return true;
    if (scope === 'estimate') return typeof start === 'string' && date < start;
    if (scope === 'review' || scope === 'transactions') return start === date;
    if (scope === 'range-review' || scope === 'week' || scope === 'calendar') {
      return typeof start === 'string' && typeof end === 'string' && start <= date && date <= end;
    }
    return scope === date;
  }
  if (kind === 'compare' || kind === 'notes' || kind === 'intent-history') return scope === date;
  return kind === 'storage-status' || kind === 'focus-card';
}
