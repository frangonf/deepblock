import type { components } from './contract';
import { translate, requestError, language, fetchLocal } from '@/i18n';
import { assertDataset, ensureDataset, retireDataset, checkDataset } from '@/lib/dataset';
import { invokeTauriCommand, isTauriRuntime } from '@/lib/runtime';

export type BlockType = components['schemas']['BlockType'];
export type BlockStatus = components['schemas']['BlockStatus'];
export type RevisionCopyMode = components['schemas']['RevisionCopyMode'];
export type InteractionMode = 'focus' | 'reflect';
export type BacklogStatus = 'todo' | 'inprogress' | 'done';
export type ModulesResponse = { api_version: number; modules: Array<{ module_id: string; state: string; provider_id: string | null; failures: number; queued: number }> };
export function getModules(): Promise<ModulesResponse> { return apiFetch('/modules'); }
export type ReviewTotals = {
  planned_minutes: number; reported_minutes: number | null; eligible_blocks: number;
  minutes_reported_blocks: number; focus_rated_blocks: number; focus_mean: number | null;
  completion_reported_blocks: number; completed_blocks: number;
};
export type RangeReview = {
  start: string; end: string; baseline: 'final_active_revision'; totals: ReviewTotals;
  days: Array<{ date: string; revision_id: string | null; totals: ReviewTotals; revision_reasons: string[] }>;
};
export function getRangeReview(start: string, end: string): Promise<RangeReview> {
  return apiFetch(`/review/range?${new URLSearchParams({ start, end })}`);
}
export type Project = { id: string; name: string; ownership: 'personal' | 'employer' | 'client' };
export type Goal = { id: string; label: string };
export type ContextCatalog = { schema_version: number; projects: Project[]; goals: Goal[] };

export function getContext(): Promise<ContextCatalog> { return apiFetch('/context'); }
export function saveContext(base: ContextCatalog, catalog: ContextCatalog): Promise<ContextCatalog> {
  return apiFetch('/context', { method: 'PUT', body: JSON.stringify({ base, catalog }) });
}

export type Block = components['schemas']['Block'];

export type Revision = components['schemas']['Revision'];

export type DayPlan = components['schemas']['DayPlan'];

export type BlockDiff = {
  block_id: string;
  label: string;
  change_type: 'added' | 'removed' | 'modified';
  details: Record<string, unknown>;
};

export type PlanComparison = {
  base_revision: string;
  compare_revision: string;
  added: BlockDiff[];
  removed: BlockDiff[];
  modified: BlockDiff[];
  change_log: Array<Record<string, unknown>>;
  summary: string;
};

export type VarianceType = 'duration_mismatch' | 'focus_mismatch' | 'start_time_drift' | 'overrun';

export type VarianceSeverity = 'low' | 'medium' | 'high';

export type VarianceReport = {
  block_id: string;
  block_label: string;
  variance_type: VarianceType;
  severity: VarianceSeverity;
  suggestion: string;
  suggestion_code?: string;
  data: Record<string, unknown>;
};

export type PlanReviewSummary = {
  reviewed_blocks: number;
  observed_blocks?: number;
  total_reports: number;
  high: number;
  medium: number;
  low: number;
};

export type PlanReviewResponse = {
  date: string;
  revision_id: string;
  summary: PlanReviewSummary;
  reports: VarianceReport[];
};


export type TaskDetails = {
  project_id: string | null;
  deadline: string | null;
  priority: number;
  estimate: number | null;
  waiting: boolean;
  after: string | null;
  repeat_days: number | null;
  steps: { label: string; done: boolean }[];
};

export type BacklogItem = {
  details?: TaskDetails;
  id: string;
  label: string;
  status: BacklogStatus;
};

export type EnsureNoteResponse = {
  path: string;
};

export type NoteContentResponse = {
  version: string;
  content: string;
};

export type ModeResponse = {
  mode: InteractionMode;
};

export type DesktopMetadata = {
  api_base_url: string;
  version: string;
};

export type DesktopDistributionStatus = {
  supported: boolean;
  cli: {
    bundled_path: string | null;
    install_path: string | null;
    bundled_cli_present: boolean;
    installed: boolean;
    managed_by_deepblock: boolean;
    blocked_by_existing_entry: boolean;
    shell_path_directory: string | null;
  };
  activitywatch: {
    enabled: boolean;
    configured_url: string;
    configured_port: number | null;
    local_url: boolean;
    automatic_runtime_enabled: boolean;
    system_install_detected: boolean;
    system_install_path: string | null;
    server_reachable: boolean;
    bundled_binaries_present: boolean;
    bundled_processes_running: boolean;
    preferred_source: 'existing_server' | 'system_install' | 'bundled_fallback' | 'none' | 'unsupported';
  };
};

export type ActivityWatchContextEvent = {
  timestamp: string;
  duration_seconds: number;
  app: string | null;
  title: string | null;
  url: string | null;
  domain: string | null;
  status: string | null;
};

export type ActivityWatchRankedItem = {
  label: string;
  detail: string | null;
  duration_seconds: number;
  percent: number;
};

export type ActivityWatchSummary = {
  hostname: string;
  server_version: string;
  device_id: string | null;
  watchers: Array<{
    kind: string;
    bucket_id: string;
    event_type: string;
    client: string;
    last_updated: string | null;
  }>;
  current_status: string;
  current_window: ActivityWatchContextEvent | null;
  current_web_tab: ActivityWatchContextEvent | null;
  today: {
    active_seconds: number;
    top_apps: ActivityWatchRankedItem[];
    top_domains: ActivityWatchRankedItem[];
    recent_windows: ActivityWatchContextEvent[];
  };
};

export type ClientConfig = components['schemas']['ClientConfigResponse'];

const explicitApiBaseUrl = import.meta.env.VITE_API_BASE as string | undefined;
const fallbackWsUrl = import.meta.env.VITE_WS_URL as string | undefined;
let desktopMetadataPromise: Promise<DesktopMetadata> | undefined;

async function apiBaseUrl(): Promise<string> {
  const metadata = await getDesktopMetadata();
  return metadata.api_base_url.replace(/\/$/, '');
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await apiBaseUrl();
  const generation = await ensureDataset(baseUrl);
  assertDataset();
  const headers: Record<string, string> = {
    'x-deepblock-dataset-generation': generation,
    'Accept-Language': language(),
    ...(init?.headers as Record<string, string> ?? {}),
  };
  if (init?.body) {
    headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
  }
  const response = await fetchLocal(`${baseUrl}${path}`, {
    ...init,
    headers,
  });

  const returnedGeneration = response.headers?.get('x-deepblock-dataset-generation');
  if (returnedGeneration && returnedGeneration !== generation) retireDataset();
  assertDataset();
  if (!response.ok) {
    const message = await response.text();
    if (response.status === 409) await checkDataset(baseUrl);
    throw new Error(requestError(message || `${response.status} ${response.statusText}`, response.status));
  }

  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new Error(translate('errors.invalidResponse'), { cause: error });
  }
}

export async function getDesktopMetadata(): Promise<DesktopMetadata> {
  // A reachable server on a different port can own a different dataset.
  if (!isTauriRuntime()) {
    return { api_base_url: (explicitApiBaseUrl || '/api').replace(/\/$/, ''), version: 'web' };
  }
  // Share one lookup, but never keep a failed one: the next request asks again.
  desktopMetadataPromise ??= invokeTauriCommand<DesktopMetadata>('desktop_metadata').catch((error: unknown) => {
    desktopMetadataPromise = undefined;
    throw error;
  });
  return desktopMetadataPromise;
}

export async function getDesktopDistributionStatus(): Promise<DesktopDistributionStatus> {
  return invokeTauriCommand<DesktopDistributionStatus>('desktop_distribution_status').catch(async () => {
    const status = await apiFetch<{ enabled: boolean; url: string; available: boolean }>('/activitywatch/status');
    const url = new URL(status.url);
    return {
      supported: false,
      cli: {
        bundled_path: null,
        install_path: null,
        bundled_cli_present: false,
        installed: false,
        managed_by_deepblock: false,
        blocked_by_existing_entry: false,
        shell_path_directory: null,
      },
      activitywatch: {
        enabled: status.enabled,
        configured_url: status.url,
        configured_port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
        local_url: ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname),
        automatic_runtime_enabled: false,
        system_install_detected: false,
        system_install_path: null,
        server_reachable: status.available,
        bundled_binaries_present: false,
        bundled_processes_running: false,
        preferred_source: 'unsupported' as const,
      },
    };
  });
}

export async function installBundledDesktopCli(): Promise<DesktopDistributionStatus> {
  if (!isTauriRuntime()) {
    throw new Error(translate('api.desktopOnly'));
  }

  return invokeTauriCommand<DesktopDistributionStatus>('desktop_install_bundled_cli');
}

export async function launchBundledActivityWatch(): Promise<DesktopDistributionStatus> {
  if (!isTauriRuntime()) {
    throw new Error(translate('api.activityWatchDesktopOnly'));
  }

  return invokeTauriCommand<DesktopDistributionStatus>('desktop_launch_bundled_activitywatch');
}

export interface AvailableUpdate {
  version: string;
  notes: string | null;
}

/** Contacts GitHub. Call it only when the person asks. */
export function checkForUpdate(): Promise<AvailableUpdate | null> {
  return invokeTauriCommand<AvailableUpdate | null>('update_check');
}

export function downloadUpdate(): Promise<void> {
  return invokeTauriCommand<void>('update_download');
}

/** Saves a backup, replaces the app and restarts it. */
export function installUpdate(): Promise<void> {
  return invokeTauriCommand<void>('update_install');
}

export async function getWsUrl(): Promise<string> {
  if (fallbackWsUrl) {
    return fallbackWsUrl;
  }
  const metadata = await getDesktopMetadata();
  const base = metadata.api_base_url.replace(/\/$/, '');
  if (base.startsWith('/')) {
    // Same-origin base (dev proxy): derive the WebSocket URL from the page
    // location so the socket goes through the same /api proxy.
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${base}/ws/events`;
  }
  if (base.startsWith('https://')) {
    return `${base.replace(/^https/, 'wss')}/ws/events`;
  }
  return `${base.replace(/^http/, 'ws')}/ws/events`;
}

export async function getActivityWatchSummary(): Promise<ActivityWatchSummary> {
  return apiFetch<ActivityWatchSummary>('/activitywatch/summary');
}

export async function getMode(): Promise<ModeResponse> {
  return apiFetch<ModeResponse>('/mode');
}

export async function setMode(mode: InteractionMode): Promise<ModeResponse> {
  return apiFetch<ModeResponse>('/mode', {
    method: 'POST',
    body: JSON.stringify({ mode }),
  });
}

export type Calibration = {
  reported: number;
  days: number;
  median_ratio: number | null;
  suggested_minutes: number | null;
};

export type ProjectEstimate = Calibration & {
  start: string;
  end: string;
  eligible: number;
  finished?: Calibration;
  with_interruptions?: Calibration;
};

export function getProjectEstimate(project: string | null | undefined, minutes: number, signal: AbortSignal) {
  const params = new URLSearchParams({ minutes: String(minutes) });
  if (project) params.set('project', project);
  return apiFetch<ProjectEstimate>(`/review/estimate?${params}`, { signal });
}

export type LinkedSession = {
  id: string;
  date: string;
  start: string;
  duration: number;
  actual_duration: number | null;
  completed: boolean | null;
};

export function getDeadlineProgress(through: string, signal: AbortSignal) {
  return apiFetch<Record<string, LinkedSession[]>>('/plan/deadline-progress?' + new URLSearchParams({ through }), { signal });
}

export function getTaskProgress(task: string, signal: AbortSignal) {
  const params = new URLSearchParams({ task_id: task });
  return apiFetch<{ sessions: LinkedSession[]; fingerprint: string }>('/plan/task-progress?' + params, { signal });
}

type CalendarBlock = Pick<Block, 'id' | 'label' | 'start' | 'duration'> & { task_id?: string };
export function getCalendar(start: string, end: string, signal: AbortSignal) {
  return apiFetch<Record<string, CalendarBlock[]>>(`/plan/calendar?${new URLSearchParams({ start, end })}`, { signal });
}

export async function getPlan(date?: string, signal?: AbortSignal, active = false): Promise<DayPlan> {
  return apiFetch<DayPlan>(`/plan/${date ?? 'today'}${active ? '?active=true' : ''}`, { signal });
}

function withDate(path: string, date?: string): string {
  if (!date) return path;
  return `${path}${path.includes('?') ? '&' : '?'}date=${date}`;
}

export type BlockOutcome = {
  interruption_minutes?: number | null;
  actual_duration?: number | null;
  focus_rating?: number | null;
  completed?: boolean | null;
};

export async function saveBlockOutcome(blockId: string, payload: BlockOutcome, date: string): Promise<DayPlan> {
  return apiFetch<DayPlan>(withDate(`/blocks/${blockId}/outcome`, date), {
    method: 'PATCH', body: JSON.stringify(payload),
  });
}

export async function revisePlan(payload: { reason?: string; copy_mode?: RevisionCopyMode }): Promise<DayPlan> {
  return apiFetch<DayPlan>('/plan/revise', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export type Transaction = {
  id: string;
  sequence: number;
  kind: 'move' | 'repeat' | 'sessions' | 'reversal';
  created_at: string;
  dates: string[];
  agent: string | null;
  submission_id: string | null;
  reverses: string | null;
  reversed_by: string | null;
};

type DayChange = { date: string; before_id: string; after_id: string; added: Block[]; removed: Block[] };

export function getTransactions(date: string, before?: number) {
  const params = new URLSearchParams({ date });
  if (before !== undefined) params.set('before', String(before));
  return apiFetch<Transaction[]>('/plan/transactions?' + params);
}

export function getTransaction(id: string) {
  return apiFetch<Transaction & { changes: DayChange[] }>('/plan/transactions/' + encodeURIComponent(id));
}

export function reverseTransaction(id: string, fingerprint?: string) {
  return apiFetch<{ fingerprint: string; changes: { date: string; added: Block[]; removed: Block[] }[] }>(
    '/plan/transactions/' + encodeURIComponent(id) + '/undo',
    { method: 'POST', body: JSON.stringify({ mode: fingerprint ? 'commit' : 'preview', fingerprint }) },
  );
}

export type WeekSlot = {
  key: string;
  date: string;
  start: string;
  label: string;
  duration: number;
  flexible: boolean;
};
export type WeekMove = Pick<WeekSlot, 'key' | 'date' | 'start'>;
export function getWeek(first: string, signal: AbortSignal) {
  return apiFetch<{ base: string; blocks: WeekSlot[] }>('/plan/week?' + new URLSearchParams({ first }), { signal });
}
export function mergeWeek(proposal: { first: string; base: string; moves: WeekMove[] }, fingerprint?: string) {
  return apiFetch<{ fingerprint: string }>('/plan/week', {
    method: 'POST', body: JSON.stringify({ proposal, mode: fingerprint ? 'commit' : 'preview', fingerprint }),
  });
}

export type ScheduleProposal = {
  source: string;
  block: Block;
  dates: string[];
  kind: 'move' | 'repeat';
  start: string;
  latest: string | null;
};

export function scheduleBlock(proposal: ScheduleProposal, fingerprint?: string) {
  return apiFetch<{ slots: Record<string, string | null>; repeated: Record<string, string>; fingerprint: string }>('/plan/schedule', {
    method: 'POST',
    body: JSON.stringify({ proposal, mode: fingerprint ? 'commit' : 'preview', fingerprint }),
  });
}

export type SessionProposal = {
  progress_fingerprint?: string;
  submission_id: string;
  task: BacklogItem;
  first: string;
  last: string;
  sessions: { date: string; start: string; duration: number }[];
};

export function scheduleSessions(proposal: SessionProposal, fingerprint?: string) {
  return apiFetch<{ fingerprint: string; block_ids: Record<string, string> }>('/plan/sessions', {
    method: 'POST',
    body: JSON.stringify({ proposal, mode: fingerprint === undefined ? 'preview' : 'commit', fingerprint }),
  });
}

export type SessionReview = { fingerprint: string; block_ids: Record<string, string> };
export type PlanProposal = SessionReview & {
  id: string;
  proposal: SessionProposal & { agent: string };
  created_at: string;
  expires_at: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
};

export function getProposalCount(signal: AbortSignal) {
  return apiFetch<{ pending: number }>('/plan/proposals/count', { signal });
}

export function getProposals(signal: AbortSignal) {
  return apiFetch<PlanProposal[]>('/plan/proposals', { signal });
}

export function getProposal(id: string) {
  return apiFetch<PlanProposal>('/plan/proposals/' + encodeURIComponent(id));
}

export function reviewProposal(id: string, sessions: SessionProposal['sessions']) {
  return apiFetch<SessionReview>('/plan/proposals/' + encodeURIComponent(id) + '/review', {
    method: 'POST', body: JSON.stringify({ sessions }),
  });
}

export function decideProposal(id: string, approval: { sessions: SessionProposal['sessions']; fingerprint: string } | null) {
  return apiFetch<PlanProposal>('/plan/proposals/' + encodeURIComponent(id) + (approval ? '/approve' : '/reject'), {
    method: 'POST', body: JSON.stringify(approval ?? {}),
  });
}

export type RestoreRequest = {
  block_ids?: string[];
  base_revision: Revision;
  source_revision: Revision;
  mode: 'preview' | 'commit';
};

export async function restoreRevision(payload: RestoreRequest, date: string): Promise<Revision> {
  return apiFetch<Revision>(withDate('/plan/restore-revision', date), {
    method: 'POST',
    // Older servers ignore unknown fields. Use an explicit selective mode
    // so they reject the request before performing a whole-day restore.
    body: JSON.stringify(payload.block_ids
      ? { ...payload, mode: payload.mode + '_selected' }
      : payload),
  });
}

export type ReplanBatchOperation = components['schemas']['ReplanOperation'];

export async function replanBatch(
  payload: components['schemas']['ReplanRequest'],
  date?: string,
  active = false,
): Promise<DayPlan> {
  return apiFetch<DayPlan>(withDate(active ? '/plan/replan?active=true' : '/plan/replan', date), {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function auditPlan(): Promise<DayPlan> {
  return apiFetch<DayPlan>('/plan/audit', {
    method: 'POST',
  });
}

export async function undoPlan(): Promise<DayPlan> {
  return apiFetch<DayPlan>('/plan/undo', {
    method: 'POST',
  });
}

export async function redoPlan(): Promise<DayPlan> {
  return apiFetch<DayPlan>('/plan/redo', {
    method: 'POST',
  });
}

export async function addArtifact(blockId: string, artifact: string, date?: string): Promise<DayPlan> {
  return apiFetch<DayPlan>(withDate(`/blocks/${blockId}/artifacts`, date), {
    method: 'POST',
    body: JSON.stringify({ artifact }),
  });
}

export async function removeArtifact(blockId: string, artifact: string, date?: string): Promise<DayPlan> {
  const query = new URLSearchParams({ artifact }).toString();
  return apiFetch<DayPlan>(withDate(`/blocks/${blockId}/artifacts?${query}`, date), {
    method: 'DELETE',
  });
}

export async function comparePlan(base?: string, compare?: string, date?: string): Promise<PlanComparison> {
  const query = new URLSearchParams();
  if (date) query.set('date', date);
  if (base) query.set('base', base);
  if (compare) query.set('compare', compare);
  const suffix = query.toString();
  return apiFetch<PlanComparison>(`/plan/compare${suffix ? `?${suffix}` : ''}`);
}

export async function getPlanReview(date?: string): Promise<PlanReviewResponse> {
  // Without a date the server reviews today's plan.
  return apiFetch<PlanReviewResponse>(date ? `/plan/review?date=${date}` : '/plan/review');
}


export async function getBacklog(): Promise<BacklogItem[]> {
  return apiFetch<BacklogItem[]>('/backlog');
}

export async function createBacklogTask(label: string): Promise<BacklogItem[]> {
  return apiFetch<BacklogItem[]>('/backlog', {
    method: 'POST',
    body: JSON.stringify({ label }),
  });
}

export async function updateBacklogTask(taskId: string, status: BacklogStatus): Promise<BacklogItem[]> {
  return apiFetch<BacklogItem[]>(`/backlog/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function saveTaskDetails(base: BacklogItem, details: TaskDetails) {
  return apiFetch<BacklogItem[]>('/backlog/' + encodeURIComponent(base.id), {
    method: 'PATCH', body: JSON.stringify({ base, details, status: base.status }),
  });
}

export async function deleteBacklogTask(taskId: string): Promise<BacklogItem[]> {
  return apiFetch<BacklogItem[]>(`/backlog/${taskId}`, {
    method: 'DELETE',
  });
}

export async function ensureNote(): Promise<EnsureNoteResponse> {
  return apiFetch<EnsureNoteResponse>('/notes/ensure', {
    method: 'POST',
  });
}

export async function getNote(date: string): Promise<NoteContentResponse> {
  return apiFetch<NoteContentResponse>(`/notes/${date}`);
}

export async function saveNote(date: string, content: string, baseVersion: string): Promise<NoteContentResponse> {
  return apiFetch<NoteContentResponse>(`/notes/${date}`, {
    method: 'PUT',
    body: JSON.stringify({ content, base_version: baseVersion }),
  });
}

export async function getConfig(): Promise<ClientConfig> {
  return apiFetch<ClientConfig>('/config');
}

export async function patchConfig(payload: components['schemas']['ClientConfigUpdate']): Promise<ClientConfig> {
  return apiFetch<ClientConfig>('/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function initializeDataset() { return ensureDataset(await apiBaseUrl()); }
export async function refreshDatasetIdentity() { return checkDataset(await apiBaseUrl()); }
export type StorageStatus = components['schemas']['StorageStatus'];
export type StorageCounts = { days: number; revisions: number; intent_snapshots: number; backlog_items: number; projects: number; goals: number; notes: number; first_date: string | null; last_date: string | null };
export type ImportPreview = { preview_id: string; current: StorageCounts; incoming: StorageCounts; notes_added: string[]; notes_overwritten: string[]; notes_removed: string[]; configuration_included: boolean };
export type SearchHit = {kind: 'note' | 'block' | 'task'; date: string | null; id: string | null; text:string};
export function searchJournal(query:string) {
  return apiFetch<SearchHit[]>('/search',{method:'POST',body:JSON.stringify({query})});
}

export function getStorageStatus(): Promise<StorageStatus> { return apiFetch('/storage/status'); }
export function previewRecovery(): Promise<ImportPreview> { return apiFetch('/storage/recovery/preview', { method: 'POST' }); }
export async function previewImport(file: File): Promise<ImportPreview | null> {
  if (isTauriRuntime()) return invokeTauriCommand<ImportPreview | null>('desktop_import_preview', { language: language() });
  if (file.size > 1024 * 1024 * 1024) throw new Error(translate('api.importExceeds1GiB'));
  return apiFetch('/storage/import/preview', { method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: file });
}
export async function nativeImportPreview(): Promise<ImportPreview | null> { return invokeTauriCommand('desktop_import_preview', { language: language() }); }
export async function commitImport(previewId: string) {
  const result = await apiFetch<{ generation: string }>('/storage/import/commit', { method: 'POST', body: JSON.stringify({preview_id: previewId}) });
  retireDataset();
  return result;
}
export function acceptCapture(id:string,label:string) {
  return apiFetch<BacklogItem>('/capture',{method:'POST',body:JSON.stringify({id,label})});
}
export function previewSnapshot(bytes:ArrayBuffer) {
  return apiFetch<ImportPreview>('/storage/import/preview',{method:'POST', headers:{'Content-Type':'application/octet-stream'},body:bytes});
}
export async function snapshotBytes() {
  const base=await apiBaseUrl();
  await checkDataset(base);
  assertDataset();
  const response=await fetchLocal(base+'/storage/export',{cache:'no-store'});
  if(!response.ok || !response.body) throw new TypeError();
  const reader=response.body.getReader();
  const chunks:BlobPart[]=[];
  let size=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done) {await checkDataset(base);assertDataset();return new Blob(chunks).arrayBuffer();}
    size+=value.length;
    if(size>10*1024*1024){await reader.cancel();throw new RangeError();}
    chunks.push(value);
  }
}

export async function downloadBundle(recovery = false): Promise<boolean> {
  if (isTauriRuntime()) return invokeTauriCommand<boolean>('desktop_export_bundle', { recovery, language: language() });
  const base = await apiBaseUrl();
  assertDataset();
  const response = await fetchLocal(`${base}/storage/${recovery ? 'recovery' : 'export'}`, { headers: { 'Accept-Language': language() } });
  if (!response.ok) throw new Error(requestError(await response.text()));
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = recovery ? 'deepblock-recovery.zip' : 'deepblock-export.zip';
  anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
export type IntentSnapshot = {version: string; recorded_at: string; date: string; revision_id: string; blocks: Array<{block_id: string; label: string; start: string; duration: number; status: string; next_action: string | null; project: Project | null; goal: Goal | null}>};
export function getIntentHistory(date: string): Promise<IntentSnapshot[]> { return apiFetch(`/intent/${date}/history`); }
