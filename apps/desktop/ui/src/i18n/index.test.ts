import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMinutes, formatNumber, formatPlanDate, formatClock } from '@/lib/utils';
import { changeLanguage, desktopError, revisionReason, displayValue, requestError, suggestionText, translate } from './index';
import en from './en.json';
import es from './es.json';

afterEach(async () => {
  vi.restoreAllMocks();
  await changeLanguage('en');
  localStorage.removeItem('deepblock.language');
});

describe('bundled languages', () => {
  it('keeps Spanish keys and interpolation variables in sync with English', () => {
    function variables(catalog: Record<string, Record<string, string>>) {
      return Object.fromEntries(Object.entries(catalog).flatMap(([group, entries]) =>
        Object.entries(entries).map(([key, text]) => {
          expect(text.trim(), `${group}.${key}`).not.toBe('');
          return [`${group}.${key}`, (text.match(/{{\w+}}/g) ?? []).sort()];
        })));
    }
    expect(variables(es)).toEqual(variables(en));
  });

  it('changes dates, numbers, durations, plural forms and reminders together', async () => {
    await changeLanguage('es');
    expect(document.documentElement.lang).toBe('es');
    expect(localStorage.getItem('deepblock.language')).toBe('es');
    expect(formatPlanDate('2026-03-01')).toBe('1 de marzo de 2026');
    expect(formatNumber(2.5, 1)).toBe('2,5');
    expect(formatMinutes(75)).toBe('1 h 15 min');
    expect(translate('counts.revision', { count: 1 })).toBe('1 versión');
    expect(translate('counts.revision', { count: 2 })).toBe('2 versiones');
    expect(displayValue('focus')).toBe('concentración');
    expect(translate('reminders.start', { label: 'A & B', count: 0 })).toBe('A & B empieza ahora.');
    expect(translate('reminders.end', { label: 'Work', count: 1 })).toBe('Work termina en 1 minuto.');
    await changeLanguage('unsupported');
    expect(document.documentElement.lang).toBe('en');
    expect(formatClock(new Date('2026-03-01T08:30:00'), '12h', 'numeric')).toMatch(/8:30\sAM/);
    expect(translate('reminders.start', { label: 'Work', count: 2 })).toBe('Work starts in 2 minutes.');
  });

  it('translates system messages without interpreting user labels or changing identifiers', async () => {
    await changeLanguage('es');
    expect(revisionReason('Initial plan', 'A')).toBe('Plan inicial');
    expect(revisionReason('Initial plan', 'B')).toBe('Initial plan');
    expect(revisionReason('My plan', 'A')).toBe('My plan');
    expect(desktopError('dialogClosed')).toContain('diálogo');
    expect(desktopError('invalidEndpoint')).toContain('servidor HTTP(S) local');
    expect(desktopError('{"code":"conflict","detail":"Plan A"}')).toBe('Conflicto de cambios: Plan A');
    expect(requestError('Bad input', 422)).toContain('valores enviados');
    expect(translate('activityWatch.watcher', { kind: displayValue('afk') })).toBe('Monitor de ausencias');
    expect(translate('settings.shellHint', { directory: '/test/bin' })).toContain('export PATH="/test/bin:$PATH"');
  });

  it('uses the current session when persistence is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled'); });
    await changeLanguage('es');
    expect(translate('app.settings')).toBe('Ajustes');
  });

  it('translates server codes and preserves details and older responses', async () => {
    await changeLanguage('es');
    expect(requestError('{"code":"internal_error","detail":"Internal server error"}')).toBe('Error interno del servidor');
    expect(requestError('{"code":"conflict","detail":"Plan A"}')).toBe('Conflicto de cambios: Plan A');
    expect(requestError('{"detail":"Unrecognized input"}')).toBe('Unrecognized input');
    expect(requestError('Offline')).toBe('Offline');
    expect(suggestionText('activity_mix', 'Original')).toContain('categorías de actividad');
    expect(suggestionText('future_code', 'Original')).toBe('Original');
    expect(suggestionText(undefined, 'Original')).toBe('Original');
  });
});
