import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

test('same-origin proxy creates a valid browser WebSocket URL', async () => {
  vi.stubEnv('VITE_API_BASE', '/api');
  vi.stubEnv('VITE_WS_URL', '');
  const { getWsUrl } = await import('./api');
  const url = await getWsUrl();
  expect(url).toBe(`ws://${window.location.host}/api/ws/events`);
  expect(new URL(url).protocol).toBe('ws:');
});

test('an unavailable proxy never redirects writes to a reachable personal server', async () => {
  vi.stubEnv('VITE_API_BASE', '');
  const fetch = vi.fn(async (url: string) => url.startsWith('/api/')
    ? new Response(null, { status: 503 })
    : Response.json({ generation: 'personal' }));
  vi.stubGlobal('fetch', fetch);

  const { setMode } = await import('./api');
  await expect(setMode('reflect')).rejects.toThrow();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/storage/status']);
});
