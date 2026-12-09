import { useState } from 'react';
import { useConfig } from '@/hooks/use-config';
import { Input } from '@/components/ui/input';
import { useQuery } from '@tanstack/react-query';
import { RefreshCcw } from 'lucide-react';

import { getActivityWatchSummary, type ActivityWatchRankedItem } from '@/lib/api';
import { formatMinutes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function formatDurationSeconds(seconds: number) {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return formatMinutes(Math.round(seconds / 60));
}

function formatTimestamp(value: string, timeFormat: '12h' | '24h') {
  return new Date(value).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
}

function statusTone(status: string) {
  if (status === 'not-afk') {
    return 'status-success';
  }
  if (status === 'afk') {
    return 'status-warning';
  }
  return 'border-line bg-raised text-muted';
}

function statusLabel(status: string) {
  if (status === 'not-afk') {
    return 'At computer';
  }
  if (status === 'afk') {
    return 'Away';
  }
  return status;
}

function RankedList({
  title,
  description,
  items,
  emptyLabel,
}: {
  title: string;
  description: string;
  items: ActivityWatchRankedItem[];
  emptyLabel: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <div className="rounded-[var(--db-radius)] border border-dashed border-line bg-raised p-4 text-sm text-muted">{emptyLabel}</div>
        ) : (
          items.map((item) => (
            <div key={item.label} className="space-y-2 rounded-[var(--db-radius)] border border-line bg-raised p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">{item.label}</div>
                  {item.detail ? <div className="truncate text-xs text-muted">{item.detail}</div> : null}
                </div>
                <div className="shrink-0 text-xs text-muted">{formatDurationSeconds(item.duration_seconds)}</div>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-raised">
                <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(item.percent, 4)}%` }} />
              </div>
              <div className="text-xs text-muted">{item.percent}% of active tracked time</div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function ActivityWatchPage({ available }: { available: boolean }) {
  const [filter, setFilter] = useState('');
  const configQuery = useConfig();
  const timestamp = (value: string) => formatTimestamp(value, configQuery.data?.time_format ?? '24h');
  const summaryQuery = useQuery({
    queryKey: ['activitywatch', 'summary'],
    queryFn: getActivityWatchSummary,
    enabled: available,
  });

  if (!available) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ActivityWatch</CardTitle>
          <CardDescription>ActivityWatch is not running, so there is no activity to show.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted">
          Start ActivityWatch and enable it in your configuration. This page then appears in the navigation.
        </CardContent>
      </Card>
    );
  }

  if (summaryQuery.isLoading) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted">Loading ActivityWatch context…</CardContent>
      </Card>
    );
  }

  if (summaryQuery.error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Today’s activity</CardTitle>
          <CardDescription>ActivityWatch activity could not be loaded right now.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-danger">{summaryQuery.error.message}</CardContent>
      </Card>
    );
  }

  const summary = summaryQuery.data;
  if (!summary) {
    return null;
  }

  const recentWindows = summary.today.recent_windows.filter((event) => `${event.app ?? ''} ${event.title ?? ''}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Today’s activity</CardTitle>
          <CardDescription>
            Computer activity recorded by ActivityWatch on {summary.hostname}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted">
            Always today’s activity, whichever plan date is selected elsewhere.
          </div>
          <Button variant="secondary" onClick={() => void summaryQuery.refetch()} disabled={summaryQuery.isFetching}>
            <RefreshCcw className="h-4 w-4" />
            Refresh snapshot
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">Active today</div>
            <div className="text-2xl font-semibold text-ink">{formatDurationSeconds(summary.today.active_seconds)}</div>
            <div className="text-xs text-muted">From periods when you were at the computer.</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">Current status</div>
            <div className={`inline-flex w-fit rounded-full border px-3 py-1 text-sm ${statusTone(summary.current_status)}`}>
              {statusLabel(summary.current_status)}
            </div>
            <div className="text-xs text-muted">
              {summary.current_window ? `Last window at ${timestamp(summary.current_window.timestamp)}` : 'No window recorded yet.'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">Current app</div>
            <div className="text-lg font-semibold text-ink">{summary.current_window?.app ?? 'Unavailable'}</div>
            <div className="line-clamp-2 text-xs text-muted">
              {summary.current_window?.title ?? 'No window data yet.'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col justify-between gap-2 p-5">
            <div className="text-sm text-muted">Current tab</div>
            <div className="text-lg font-semibold text-ink">{summary.current_web_tab?.domain ?? 'Unavailable'}</div>
            <div className="line-clamp-2 text-xs text-muted">
              {summary.current_web_tab?.title ?? 'No browser data yet.'}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <RankedList
          title="Top apps today"
          description="Time in each application, excluding time away from the computer."
          items={summary.today.top_apps}
          emptyLabel="No app activity has been recorded for today yet."
        />
        <RankedList
          title="Top sites today"
          description="Time on each site, from the browser watcher."
          items={summary.today.top_domains}
          emptyLabel="The browser watcher is not reporting data on this machine."
        />
      </div>

      <details className="rounded-[var(--db-radius)] border border-line bg-surface">
        <summary className="cursor-pointer p-5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">Recent active windows ({summary.today.recent_windows.length})</summary>
        <div className="space-y-3 p-5 pt-0">
          <label className="grid gap-2 text-sm text-muted">Filter by app or window title<Input value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
          {recentWindows.length === 0 && summary.today.recent_windows.length > 0 ? <p className="text-sm text-muted">No windows match this filter.</p> : null}
          {summary.today.recent_windows.length === 0 ? (
            <div className="rounded-[var(--db-radius)] border border-dashed border-line bg-raised p-4 text-sm text-muted">
              No recent active window data is available yet.
            </div>
          ) : (
            recentWindows.map((event, index) => (
              <div key={`${event.timestamp}-${index}`} className="flex flex-col gap-2 rounded-[var(--db-radius)] border border-line bg-raised p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink">{event.app ?? 'Unknown app'}</div>
                  <div className="truncate text-xs text-muted">{event.title ?? 'Untitled window'}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <div className="rounded-full border border-line bg-raised px-3 py-1">{timestamp(event.timestamp)}</div>
                  <div className="rounded-full border border-line bg-raised px-3 py-1">{formatDurationSeconds(event.duration_seconds)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </details>

      <Card>
        <CardHeader>
          <CardTitle>Watcher health</CardTitle>
          <CardDescription>The ActivityWatch watchers DeepBlock reads on this machine.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {summary.watchers.map((watcher) => (
            <div key={watcher.bucket_id} className="rounded-[var(--db-radius)] border border-line bg-raised p-4 text-sm">
              <div className="font-medium capitalize text-ink">{watcher.kind} watcher</div>
              <div className="mt-1 text-muted">{watcher.client}</div>
              <div className="mt-2 text-xs text-muted">
                {watcher.last_updated ? `Last update ${timestamp(watcher.last_updated)}` : 'No updates yet'}
              </div>
            </div>
          ))}
          <details className="text-xs text-muted md:col-span-2 xl:col-span-3">
            <summary className="cursor-pointer">Technical details</summary>
            <ul className="mt-2 grid gap-1">
              <li>ActivityWatch server {summary.server_version}</li>
              {summary.watchers.map((watcher) => (
                <li key={watcher.bucket_id}>
                  {watcher.bucket_id} · {watcher.event_type}
                </li>
              ))}
            </ul>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}
