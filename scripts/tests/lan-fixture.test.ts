import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fixtureGeneration } from '../../apps/desktop/ui/e2e/lan-fixture.ts';

test('LAN readiness requires a registered backend and matching proxy dataset', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'deepblock-readiness-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = { proxyTarget: 'http://127.0.0.1:8031', url: 'http://127.0.0.1:5193' };
  let proxied = 'personal';
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json({ generation: url === config.proxyTarget + '/storage/status' ? 'fixture' : proxied }));

  assert.equal(await fixtureGeneration(root, config), undefined);
  assert.equal(fetch.mock.callCount(), 0);

  const state = path.join(root, 'state', 'deepblock');
  mkdirSync(state, { recursive: true });
  writeFileSync(path.join(state, 'server-runtime.json'), JSON.stringify({ host: '127.0.0.1', port: 8031 }));
  await assert.rejects(fixtureGeneration(root, config), /another dataset/);
  proxied = 'fixture';
  assert.equal(await fixtureGeneration(root, config), 'fixture');
});
