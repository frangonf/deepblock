import { affectedByDay, type LocalEvent, missedChange } from '@/lib/local-events';
import { QuickCapture } from '@/components/QuickCapture';
import { Commands } from '@/components/Commands';
import { isTauriRuntime } from '@/lib/runtime';
import { useRecordingStatus, changeRecording } from '@/lib/recording';
import { useLocalClock } from '@/hooks/use-local-clock';
import { useTranslation } from 'react-i18next';
import { displayValue, translate } from '@/i18n';
import { datasetChangedEvent } from '@/lib/dataset';
import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeftRight,
  BarChart4,
  Radio,
  CalendarDays,
  Inbox,
  BookOpenText,
  KanbanSquare,
  LayoutGrid,
  type LucideIcon,
  Monitor,
  NotebookPen,
  Settings2,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  initializeDataset,
  refreshDatasetIdentity,
  getMode,
  getProposalCount,
  getWsUrl,
  setMode,
  type InteractionMode,
} from '@/lib/api';
import { useNoteUnloadWarning } from '@/hooks/use-note-autosave';
import { useBlockNotifications } from '@/hooks/use-block-notifications';
import { useConfig } from '@/hooks/use-config';
import { useDayPlan } from '@/hooks/use-day-plan';
import { useDesktopDistribution } from '@/hooks/use-desktop-distribution';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
const ActivityWatchPage = lazy(() => import('@/pages/ActivityWatchPage').then((module) => ({ default: module.ActivityWatchPage })));
const loadPlanner = () => import('@/pages/PlannerPage').then((module) => ({ default: module.PlannerPage }));
const PlannerPage = lazy(loadPlanner);
const RecordingPage = lazy(() => import('@/pages/RecordingPage').then(module => ({ default: module.RecordingPage })));
const WeekPage = lazy(() => import('@/pages/WeekPage').then(module => ({ default: module.WeekPage })));
const ProposalsPage = lazy(() => import('@/pages/ProposalsPage').then(module => ({ default: module.ProposalsPage })));
const ComparePage = lazy(() => import('@/pages/ComparePage').then((module) => ({ default: module.ComparePage })));
const RealityPage = lazy(() => import('@/pages/RealityPage').then((module) => ({ default: module.RealityPage })));
const ReviewPage = lazy(() => import('@/pages/ReviewPage').then((module) => ({ default: module.ReviewPage })));
const NotesPage = lazy(() => import('@/pages/NotesPage').then((module) => ({ default: module.NotesPage })));
const BacklogPage = lazy(() => import('@/pages/BacklogPage').then((module) => ({ default: module.BacklogPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((module) => ({ default: module.SettingsPage })));
const HelpPage = lazy(() => import('@/pages/HelpPage').then((module) => ({ default: module.HelpPage })));

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
};


function routeTitle(pathname: string) {
  switch (pathname) {
    case '/recording': return translate('record.title');
    case '/week': return translate('week.title');
    case '/proposals': return translate('proposals.title');
    case '/compare':
      return translate('app.compareRevisions');
    case '/reality':
      return translate('app.reality');
    case '/review':
      return translate('app.dayReview');
    case '/activitywatch':
      return translate('app.activitywatchExplorer');
    case '/notes':
      return translate('app.dailyNotes');
    case '/backlog':
      return translate('app.backlog');
    case '/settings':
      return translate('app.settings');
    case '/help':
      return translate('app.help');
    default:
      return translate('app.planner');
  }
}

function DatasetApp() {
  const now = useLocalClock();
  const { t } = useTranslation();
  const navItems: NavItem[] = [
    { to: '/planner', label: t('app.planner'), icon: LayoutGrid },
    { to: '/week', label: t('week.title'), icon: CalendarDays },
    { to: '/proposals', label: t('proposals.title'), icon: Inbox },
    { to: '/compare', label: t('app.compare'), icon: ArrowLeftRight },
    { to: '/reality', label: t('app.reality'), icon: Activity },
    { to: '/review', label: t('app.review'), icon: BarChart4 },
    { to: '/notes', label: t('app.notes'), icon: NotebookPen },
    { to: '/backlog', label: t('app.backlog'), icon: KanbanSquare },
    { to: '/settings', label: t('app.settings'), icon: Settings2 },
    { to: '/help', label: t('app.help'), icon: BookOpenText },
  ];
  const recorder = useRecordingStatus();
  if (isTauriRuntime()) navItems.push({ to: '/recording', label: t('record.title'), icon: Radio });
  useNoteUnloadWarning();
  const location = useLocation();
  const [selectedDate] = useSelectedDate();
  const queryClient = useQueryClient();
  // Only request the count here. The private task and schedule details stay on the review page.
  const proposalCount = useQuery({
    queryKey: ['proposals', 'count'], queryFn: ({ signal }) => getProposalCount(signal),
    retry: false, refetchOnWindowFocus: true, refetchInterval: query => query.state.data?.pending ? 60_000 : false,
  });
  const modeQuery = useQuery({ queryKey: ['mode'], queryFn: getMode });
  const configQuery = useConfig();
  const distributionQuery = useDesktopDistribution();
  const todayPlanQuery = useDayPlan(undefined, { active: true });
  const modeMutation = useMutation({
    mutationFn: (mode: InteractionMode) => setMode(mode),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['mode'] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  useEffect(() => {
    let socket: WebSocket | null = null;
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof window.setTimeout> | null = null;
    let hasConnectedOnce = false;
    let disconnectToastShown = false;
    let reconnectDelayMs = 250;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer !== null) {
        return;
      }

      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, reconnectDelayMs);
      reconnectDelayMs = Math.min(reconnectDelayMs * 2, 5_000);
    };

    const connect = async () => {
      try {
        const wsUrl = await getWsUrl();
        if (cancelled) return;

        const currentSocket = new WebSocket(wsUrl);
        socket = currentSocket;

        currentSocket.onopen = () => {
          const isReconnect = hasConnectedOnce;
          hasConnectedOnce = true;
          disconnectToastShown = false;
          reconnectDelayMs = 250;
          if (!isReconnect) {
            void queryClient.invalidateQueries({ queryKey: ['proposals'] });
          } else {
            void refreshDatasetIdentity().then(() => queryClient.invalidateQueries()).catch(() => currentSocket.close());
          }
        };
        let lastSequence: number | undefined;
        currentSocket.onmessage = (event) => {
          if (cancelled || socket !== currentSocket) return;
          const payload = JSON.parse(event.data) as LocalEvent;
          const gap = missedChange(lastSequence, payload.sequence);
          lastSequence = payload.sequence;
          if (gap) {
            void refreshDatasetIdentity().then(() => queryClient.invalidateQueries()).catch(() => currentSocket.close());
            return;
          }
          if (payload.event === 'dataset_replaced') void refreshDatasetIdentity().catch(() => {});
          if (payload.event === 'refresh') {
            const date = payload.date;
            if (payload.type === 'proposals_changed') {
              void queryClient.invalidateQueries({ queryKey: ['proposals'] });
            } else if (date) {
              void queryClient.invalidateQueries({ predicate: q => affectedByDay(q.queryKey, date) });
            } else if (payload.type?.startsWith('backlog_')) {
              void queryClient.invalidateQueries({ queryKey: ['backlog'] });
            } else {
              void queryClient.invalidateQueries();
            }
          }
          if (payload.event === 'mode_changed') {
            void queryClient.invalidateQueries({ queryKey: ['mode'] });
          }
        };
        currentSocket.onerror = () => {
          currentSocket.close();
        };
        currentSocket.onclose = () => {
          if (socket === currentSocket) {
            socket = null;
          }
          if (cancelled) {
            return;
          }
          if (hasConnectedOnce && !disconnectToastShown) {
            disconnectToastShown = true;
            toast.warning(translate('app.reconnecting'));
          }
          scheduleReconnect();
        };
      } catch {
        if (!cancelled) {
          scheduleReconnect();
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      clearReconnectTimer();
      socket?.close();
    };
  }, [queryClient]);

  useBlockNotifications(configQuery.data, todayPlanQuery.data);

  const currentMode = modeQuery.data?.mode ?? 'reflect';
  const nextMode: InteractionMode = currentMode === 'focus' ? 'reflect' : 'focus';
  const title = routeTitle(location.pathname);
  const activityWatchAvailable = Boolean(
    distributionQuery.data?.activitywatch.enabled && distributionQuery.data?.activitywatch.server_reachable,
  );
  if (activityWatchAvailable) {
    navItems.splice(4, 0, { to: '/activitywatch', label: 'ActivityWatch', icon: Monitor });
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">{t('app.skipToContent')}</a>
      <header className="app-header">
        <span className="min-w-0 truncate text-sm text-muted">{t('app.workspace')} {title}</span>
        {recorder.data && recorder.data.state !== 'off' && <NavLink to="/recording" title={t(`record.${recorder.data.state}`)}
          aria-label={t(`record.${recorder.data.state}`)} className="shrink-0 text-danger"><Radio className="size-5" /></NavLink>}
        <Commands date={selectedDate} />
        <QuickCapture />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => modeMutation.mutate(nextMode)}
          disabled={modeMutation.isPending || modeQuery.isLoading}
          title={t('app.intentHint')}
          aria-label={t('app.switchIntent', { current: displayValue(currentMode), next: displayValue(nextMode) })}
        >
          {t('app.intent')} {displayValue(currentMode)}
        </Button>
      </header>
      <div className="app-workspace">
        <aside className="app-sidebar">
          <NavLink to="/planner" className="app-brand" aria-label={t('app.deepblockPlanner')}>
            <span className="app-brand-mark" aria-hidden="true" />
            DeepBlock
          </NavLink>
          <nav aria-label={t('app.primary')} className="flex flex-col gap-1">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={`${to}?date=${selectedDate}`}
                className={({ isActive }) => cn('app-nav-item', isActive && 'app-nav-item--active')}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
                {to === '/proposals' && !proposalCount.error && !!proposalCount.data?.pending && (
                  <span className="relative ml-auto rounded-full bg-accent px-2 py-0.5 text-xs font-medium tabular-nums text-on-action">
                    <span aria-hidden="true">{proposalCount.data.pending}</span>
                    <span className="sr-only">{t('proposals.pendingCount', { count: proposalCount.data.pending })}</span>
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main id="main-content" tabIndex={-1} className="min-w-0">
          <h1 className="db-page-title">{title}</h1>
          <Suspense fallback={<div role="status" className="p-6 text-sm text-muted">{t('app.loadingPage')}</div>}>
            <Routes>
              <Route path="/" element={<PlannerPage focusTime={currentMode === 'focus' ? now : undefined} />} />
              <Route path="/planner" element={<PlannerPage focusTime={currentMode === 'focus' ? now : undefined} />} />
              {isTauriRuntime() && <Route path="/recording" element={<RecordingPage />} />}
              <Route path="/week" element={<WeekPage />} />
              <Route path="/proposals" element={<ProposalsPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/reality" element={<RealityPage />} />
              <Route path="/review" element={<ReviewPage />} />
              <Route path="/activitywatch" element={<ActivityWatchPage available={activityWatchAvailable} />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/backlog" element={<BacklogPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/help" element={<HelpPage />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    // Fetch the route chunk during discovery. Data requests still wait for
    // the generation check. Other routes don't pay for the calendar.
    if (['/', '/planner'].includes(window.location.pathname)) void loadPlanner().catch(() => {});
    void initializeDataset().then(() => { if (active) setReady(true); }).catch((error: unknown) => { if (active) setError(String(error)); });
    const replaced = () => {
      if (isTauriRuntime()) void changeRecording('stop').catch(() => {});
      setChanged(true);
    };
    window.addEventListener(datasetChangedEvent, replaced);
    return () => { active = false; window.removeEventListener(datasetChangedEvent, replaced); };
  }, []);
  if (changed) return <main className="p-8"><h1>{t('app.datasetReplaced')}</h1><p>{t('app.restoreHint')}</p><Button onClick={() => window.location.reload()}>{t('app.reloadRestoredData')}</Button></main>;
  if (!ready) return <main className="p-8"><p role={error ? 'alert' : undefined}>{error || t('app.connectingToStorage')}</p>{error && <Button onClick={() => window.location.reload()}>{t('app.retry')}</Button>}</main>;
  return <DatasetApp />;
}
