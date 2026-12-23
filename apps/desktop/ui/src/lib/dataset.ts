import type { QueryClient } from '@tanstack/react-query';
import { translate, fetchLocal } from '@/i18n';
// A browser session stays bound to the dataset it opened. Replacement never
// upgrades queued writes; reload starts a new session and preserves old drafts.
let generation = "";
let retired = false;
let initialized: Promise<string> | null = null;
export const datasetChangedEvent = "deepblock:dataset-replaced";
export function datasetGeneration() {
  return generation;
}
export function draftNamespace() {
  return generation || "unscoped";
}
export function retireDataset() {
  if (retired) return;
  retired = true;
  window.dispatchEvent(new Event(datasetChangedEvent));
}
export function assertDataset() {
  if (retired)
    throw new Error(
      translate('dataset.replaced'),
    );
}
export function ensureDataset(baseUrl: string): Promise<string> {
  initialized ??= fetchLocal(`${baseUrl}/storage/status`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok)
        throw new Error(translate('dataset.connectionFailed'));
      const status = (await response.json()) as {
        generation: string;
        unavailable: boolean;
      };
      if (status.unavailable)
        throw new Error(translate('dataset.recoveryRequired'));
      generation = status.generation;
      return generation;
    })
    .catch((error: unknown) => {
      initialized = null;
      throw error;
    });
  return initialized;
}
export async function checkDataset(baseUrl: string) {
  const expected = await ensureDataset(baseUrl);
  const response = await fetchLocal(`${baseUrl}/storage/status`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error(translate('dataset.checkFailed'));
  const status = (await response.json()) as { generation: string };
  if (status.generation !== expected) retireDataset();
}
export function pendingDrafts(): boolean {
  try {
    const planner = sessionStorage.getItem(
      `deepblock.planner-draft.v2:${draftNamespace()}`,
    );
    if (
      planner &&
      Object.values(
        JSON.parse(planner) as Record<string, { operations?: unknown[] }>,
      ).some((draft) => draft.operations?.length)
    )
      return true;
    const prefixes = ['planner-draft.edit.v1', 'note-draft.v2', 'note-draft.v3']
      .map(name => `deepblock.${name}:${draftNamespace()}:`);
    for (let i = 0; i < sessionStorage.length; i++)
      if (prefixes.some(prefix => sessionStorage.key(i)?.startsWith(prefix))) return true;
  } catch {
    /* Query-cache checks supplement storage when it is unavailable. */
  }
  return false;
}
const dirtyForms = new Set<string>();
export function setFormDirty(name: string, dirty: boolean) {
  if (dirty) dirtyForms.add(name);
  else dirtyForms.delete(name);
}
export function hasDirtyForms() {
  return dirtyForms.size > 0;
}
/** Call from a running mutation, which counts as one of the pending changes. */
export function hasUnsavedWork(client: QueryClient) {
  const noteDrafts = client
    .getQueryCache()
    .findAll({ queryKey: ["note-draft", draftNamespace()] })
    .some((query) => query.state.data != null);
  return pendingDrafts() || noteDrafts || hasDirtyForms() || client.isMutating() > 1;
}
