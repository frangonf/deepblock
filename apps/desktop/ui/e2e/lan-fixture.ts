import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

async function readGeneration(base: string) {
  try {
    const response = await fetch(`${base}/storage/status`, { signal: AbortSignal.timeout(500) });
    if (!response.ok) return;
    const status = await response.json() as { generation?: unknown };
    if (typeof status.generation === 'string') return status.generation;
  } catch {
    // The supervisor starts the backend and Vite in sequence.
  }
}

export async function fixtureGeneration(root: string, config: { proxyTarget: string; url: string }) {
  // A previous dev server can answer before the supervisor rejects an occupied port.
  const record = path.join(root, 'state', 'deepblock', 'server-runtime.json');
  if (!existsSync(record)) return;
  const { host, port } = JSON.parse(readFileSync(record, 'utf8')) as { host: string; port: number };
  if (`http://${host}:${port}` !== config.proxyTarget) throw new Error('Unexpected fixture backend');

  const backend = await readGeneration(config.proxyTarget);
  if (!backend) return;
  const proxy = await readGeneration(`${config.url}/api`);
  if (!proxy) return;
  if (proxy !== backend) throw new Error('The LAN proxy points to another dataset');
  return backend;
}
