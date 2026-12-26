import { translate, desktopError } from '@/i18n';
export type ClientRuntime = 'desktop' | 'web';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

function hasWindowObject() {
  return typeof window !== 'undefined';
}

export function getClientRuntime(): ClientRuntime {
  if (hasWindowObject() && window.__TAURI_INTERNALS__) {
    return 'desktop';
  }

  return 'web';
}

export function isTauriRuntime() {
  return getClientRuntime() === 'desktop';
}

export async function invokeTauriCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(translate('runtime.desktopOnly'));
  }

  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new Error(desktopError(error), { cause: error });
  }
}

export async function isNotificationPermissionGranted() {
  if (isTauriRuntime()) {
    const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
    return isPermissionGranted();
  }

  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

export async function requestNotificationPermission() {
  if (isTauriRuntime()) {
    const { requestPermission } = await import('@tauri-apps/plugin-notification');
    return (await requestPermission()) === 'granted';
  }

  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    return false;
  }

  return (await Notification.requestPermission()) === 'granted';
}

export async function sendRuntimeNotification(payload: { title: string; body: string }) {
  if (isTauriRuntime()) {
    const { sendNotification } = await import('@tauri-apps/plugin-notification');
    await sendNotification(payload);
    return;
  }

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }

  new Notification(payload.title, { body: payload.body });
}
