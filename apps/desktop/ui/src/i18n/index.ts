import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import es from './es.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
    strictKeyChecks: true;
  }
}

const preference = 'deepblock.language';
function supportedLanguage(value: string | null) {
  return value === 'es' ? 'es' : 'en';
}

function initialLanguage() {
  try {
    return supportedLanguage(localStorage.getItem(preference));
  } catch {
    return 'en';
  }
}

i18n.on('languageChanged', (language) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
});

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  supportedLngs: ['en', 'es'],
  initAsync: false,
  interpolation: { escapeValue: false },
});

export async function changeLanguage(value: string) {
  const language = supportedLanguage(value);
  await i18n.changeLanguage(language);
  try {
    localStorage.setItem(preference, language);
  } catch {
    // Storage may be disabled. Keep the selection for this session.
  }
}

export const language = () => supportedLanguage(i18n.language);
export const translate = i18n.t.bind(i18n);
// Preserve day-first plan headings and the English calendar's AM/PM labels.
export const locale = () => i18n.language === 'es' ? 'es-ES' : 'en-GB';
export const calendarLocale = () => i18n.language === 'es' ? 'es-ES' : 'en-US';

export function displayValue(value: string) {
  if (!Object.hasOwn(en.values, value)) return value.replaceAll('_', ' ');
  return translate(`values.${value as keyof typeof en.values}`);
}

export function suggestionText(code: string | undefined, fallback: string) {
  if (!code || !Object.hasOwn(en.suggestions, code)) return fallback;
  return translate(`suggestions.${code as keyof typeof en.suggestions}`);
}

export function revisionReason(reason: string | null, revisionId: string) {
  // The original revision uses a server sentinel also needed for draft comparisons.
  return revisionId === 'A' && reason === en.planner.initialPlan
    ? translate('planner.initialPlan') : reason;
}

export function desktopError(value: unknown): string {
  const detail = value instanceof Error ? value.message : String(value);
  if (Object.hasOwn(en.errors, detail) && detail !== 'withDetail') {
    return translate(`errors.${detail as keyof typeof en.errors}`);
  }
  if (detail.startsWith('{')) return requestError(detail);
  return translate('errors.withDetail', { message: translate('errors.desktopError'), detail });
}

export async function fetchLocal(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(translate('errors.network'), { cause: error });
    throw error;
  }
}

export function requestError(body: string, status?: number): string {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    if (status === 422 || (status === 400 && /^(Failed to deserialize|Failed to parse)/.test(body))) {
      return translate('errors.invalidInput');
    }
    return body;
  }
  if (!payload || typeof payload !== 'object' || !('detail' in payload) || typeof payload.detail !== 'string') {
    return body;
  }
  const { detail } = payload;
  if (!('code' in payload) || typeof payload.code !== 'string' || !Object.hasOwn(en.errors, payload.code) || payload.code === 'withDetail') {
    return detail;
  }
  const message = translate(`errors.${payload.code as keyof typeof en.errors}`);
  return payload.code === 'internal_error' ? message : translate('errors.withDetail', { message, detail });
}
