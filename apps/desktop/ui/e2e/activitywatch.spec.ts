import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { developmentConfig } from '../../../../scripts/dev-config.ts';
import type { components } from '../src/lib/contract';
import { expect, test } from './fixtures';

type DayPlan = components['schemas']['DayPlan'];

const root = path.resolve(import.meta.dirname, '../../../..');
const run = promisify(execFile);
const host = '127.0.0.1';
const realServer = process.env.DEEPBLOCK_TEST_AW_SERVER;

// Audit is today-only. Set both Chromium and chrono to local noon, even when
// the host is near midnight. Etc/GMT signs are reversed by convention.
const offset = new Date().getUTCHours() - 12;
const timezoneId = `Etc/GMT${offset >= 0 ? '+' : ''}${offset}`;
test.use({ timezoneId, locale: 'en-US' });

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, 'listening');
  const address = socket.address();
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  return address.port;
}

async function buildCli() {
  const { stdout } = await run('cargo', [
    'build', '--locked', '-p', 'deepblock-cli', '--bin', 'deepb', '--message-format=json',
  ], { cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 150_000 });
  for (const line of stdout.trim().split('\n')) {
    const artifact = JSON.parse(line);
    if (artifact.target?.name === 'deepb' && artifact.executable) return artifact.executable as string;
  }
  throw new Error('Cargo did not produce deepb');
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 8_000);
  try { await exited; } finally { clearTimeout(timer); }
}

async function start(file: string, args: string[], env: NodeJS.ProcessEnv, health: string, children: ChildProcess[]) {
  const child = spawn(file, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  await once(child, 'spawn');
  children.push(child);
  for (let attempt = 0; attempt < 150; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    const response = await fetch(health, { signal: AbortSignal.timeout(500) }).catch(() => undefined);
    if (response?.ok) return { child, response };
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`${file} failed to start: ${logs}`);
}

async function seedWatchers(url: string, hostname: string, start: number) {
  async function post(endpoint: string, data: unknown) {
    const response = await fetch(url + '/api/0/buckets/' + endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    expect(response.status, await response.text()).toBe(200);
  }
  const watchers = [
    ['aw-watcher-window', 'currentwindow', { app: 'Code', title: 'Private draft' }, { app: 'Media', title: 'Idle' }],
    ['aw-watcher-afk', 'afkstatus', { status: 'not-afk' }, { status: 'afk' }],
  ] as const;
  for (const [client, type, active, idle] of watchers) {
    const bucket = encodeURIComponent(`${client}_${hostname}`);
    await post(bucket, { client, type, hostname });
    await post(bucket + '/events', [
      { timestamp: new Date(start), duration: 480, data: active },
      { timestamp: new Date(start + 480_000), duration: 1320, data: idle },
    ]);
  }
}

test('ActivityWatch enriches only finished blocks and preserves revisions and reported outcomes', async ({ page }) => {
  test.setTimeout(210_000);
  const cli = await buildCli();
  const [webPort, serverPort, awPort] = await Promise.all([freePort(), freePort(), freePort()]);
  const config = developmentConfig({
    ...process.env, DEEPBLOCK_DEV_LOCAL: '1', DEEPBLOCK_DEV_PORT: String(webPort),
    DEEPBLOCK_SERVER_PORT: String(serverPort), DEEPBLOCK_DEV_HOSTNAMES: '',
  });
  const dir = await mkdtemp(path.join(tmpdir(), 'deepblock-aw-'));
  const awUrl = `http://${host}:${awPort}`;
  const env = {
    ...config.env, TZ: timezoneId, HOME: dir, XDG_CONFIG_HOME: path.join(dir, 'config'),
    XDG_STATE_HOME: path.join(dir, 'state'), XDG_DATA_HOME: path.join(dir, 'data'),
    XDG_CACHE_HOME: path.join(dir, 'cache'), DEEPBLOCK_SERVER_URL: config.proxyTarget,
    NO_PROXY: host, no_proxy: host,
  };
  const children: ChildProcess[] = [];
  const queryPeriods: string[][] = [];
  const fixture = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/0/info') return res.end('{"hostname":"fixture","testing":true}');
    if (req.method !== 'POST' || req.url !== '/api/0/query/') return res.writeHead(404).end();
    let body = '';
    for await (const chunk of req) body += chunk;
    const { query, timeperiods } = JSON.parse(body);
    queryPeriods.push(timeperiods);
    const script = query.join('\n');
    const data = script.includes('categorize(') ? { $category: ['Work'] } : { app: 'Code' };
    res.end(JSON.stringify([[{ duration: 480, data }]]));
  });

  async function serve() {
    const { child } = await start(cli, ['serve', '--host', host, '--port', String(serverPort)], env, config.proxyTarget + '/health', children);
    const runtime = await readFile(path.join(env.XDG_STATE_HOME, 'deepblock', 'server-runtime.json'), 'utf8');
    expect(JSON.parse(runtime)).toMatchObject({ pid: child.pid, port: serverPort });
    return child;
  }

  async function deepb<T = unknown>(...args: string[]): Promise<T> {
    const { stdout } = await run(cli, ['--json', ...args], { env, timeout: 10_000 });
    return JSON.parse(stdout);
  }

  try {
    const configDir = path.join(env.XDG_CONFIG_HOME, 'deepblock');
    await mkdir(configDir, { recursive: true });
    await writeFile(path.join(configDir, 'config.toml'),
      `[activitywatch]\nenabled = true\nurl = "${awUrl}"\nlaunch_bundled_components = false\n`);
    const server = await serve();

    const initial = await deepb<DayPlan>('add', 'Write', '--type', 'focus', '--start', '09:00', '--duration', '30');
    const id = initial.revisions[0].blocks[0].id;
    await deepb('revise', '--copy-mode', 'all', '--reason', 'New plan');
    await deepb('add', 'Later', '--start', '16:00', '--duration', '15');
    await deepb('outcome', id, '--actual-duration', '23', '--focus-rating', '4');
    const before = await deepb<DayPlan>('list');
    expect(before.revisions).toHaveLength(2);
    expect(before.revisions[1].blocks[0]).toMatchObject({ id, actual_duration: 23, focus_rating: 4, reality: null });
    expect(await deepb('aw', 'status')).toMatchObject({ url: awUrl, reachable: false });
    expect(await deepb('check')).toEqual(before);

    const startTime = Date.parse(before.date + 'T09:00:00Z') + offset * 3_600_000;
    if (realServer) {
      // Only seed our own child. Never accept a URL to a running user instance.
      const device = randomUUID();
      const { response } = await start(realServer, [
        '--testing', '--host', host, '--port', String(awPort), '--device-id', device,
        '--dbpath', path.join(dir, 'aw.sqlite'), '--no-legacy-import',
      ], env, awUrl + '/api/0/info', children);
      const info = await response.json();
      expect(info).toMatchObject({ device_id: device, testing: true });
      await seedWatchers(awUrl, info.hostname, startTime);
    } else {
      fixture.listen(awPort, host);
      await once(fixture, 'listening');
    }
    expect(await deepb('aw', 'status')).toMatchObject({ url: awUrl, reachable: true });

    await start(process.execPath, ['scripts/dev.ts', 'web'], config.env, config.url + '/api/health', children);
    await page.goto(config.url + '/reality');
    await expect(page.getByText('0 of 2 blocks audited')).toBeVisible();
    await page.getByRole('button', { name: 'Run audit' }).click();
    await expect(page.getByText('1 of 2 blocks audited')).toBeVisible();
    await expect(page.getByText('Top app Code')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Top app Code')).toBeVisible();

    const expected = structuredClone(before);
    expected.revisions.at(-1)!.blocks[0].reality = {
      total_active_seconds: 480, category_breakdown: { Work: 480 }, focus_score: 100, top_app: 'Code',
    };
    expect(await deepb('check')).toEqual(expected);
    await page.close();
    await stop(server);
    await serve();
    expect(await deepb('list')).toEqual(expected);
    if (!realServer) {
      expect(queryPeriods.map(periods => periods.map(period => period.split('/').map(Date.parse))))
        .toEqual(Array(2).fill([[startTime, startTime + 1_800_000]]));
    }
  } finally {
    if (fixture.listening) {
      fixture.closeAllConnections();
      await new Promise<void>(resolve => fixture.close(() => resolve()));
    }
    for (const child of children.reverse()) await stop(child);
    await rm(dir, { recursive: true, force: true });
  }
});
