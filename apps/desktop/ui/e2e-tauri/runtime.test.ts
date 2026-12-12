import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';

import WebDriver from 'webdriver';
import { cleanupNativeRuntime, containsBodyText } from '../scripts/tauri-e2e-core.ts';

const repoRoot = path.resolve(process.env.DEEPBLOCK_SOURCE_DIR || path.resolve(import.meta.dirname, '../../../..'));
const uiRoot = path.join(repoRoot, 'apps/desktop/ui');
const appPath = process.env.DEEPBLOCK_TAURI_E2E_APP ? path.resolve(process.env.DEEPBLOCK_TAURI_E2E_APP) : (() => {
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--no-deps', '--format-version', '1'], { cwd: repoRoot, encoding: 'utf8' }));
  return path.resolve(metadata.target_directory, ...(process.env.CARGO_BUILD_TARGET ? [process.env.CARGO_BUILD_TARGET] : []), 'debug', 'deepblock-desktop');
})();
const tauriDriverPort = 4550;
const nativeDriverPort = 4551;

let tauriDriverProcess: ChildProcess | undefined;
let client: Awaited<ReturnType<typeof WebDriver.newSession>>;
let fixtureRoot: string | undefined;

function nativeDriverPath() {
  if (process.env.DEEPBLOCK_NATIVE_DRIVER) {
    return process.env.DEEPBLOCK_NATIVE_DRIVER;
  }

  if (process.platform === 'darwin') {
    return path.resolve(uiRoot, 'scripts', 'safaridriver-shim.sh');
  }

  if (process.platform === 'linux') {
    return '/usr/bin/WebKitWebDriver';
  }

  return null;
}

function waitForPort(port: number, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;

  return new Promise<void>((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, '127.0.0.1');
      socket.on('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Timed out waiting for port ${port}`));
          return;
        }
        setTimeout(attempt, 250);
      });
    };

    attempt();
  });
}

async function waitForBodyText(fragment: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastText: unknown;
  while (Date.now() < deadline) {
    const text = await client.executeScript('return document.body.innerText;', []);
    lastText = text;
    if (containsBodyText(text, fragment)) {
      return text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for body text: ${fragment}. Last body: ${String(lastText).slice(0, 1000)}`);
}

function elementId(element: Record<string, string>) {
  return element['element-6066-11e4-a52e-4f735466cecf'];
}

test.before(async () => {
  fixtureRoot = mkdtempSync(path.join(tmpdir(), 'deepblock-tauri-e2e-'));

  const sharedEnv = {
    ...process.env,
    ...(process.env.DEEPBLOCK_TEST_LOCAL_OBSERVATIONS === '1' ? { WAYLAND_DISPLAY: undefined } : {}),
    XDG_DATA_HOME: path.join(fixtureRoot, 'data'),
    XDG_CONFIG_HOME: path.join(fixtureRoot, 'config'),
    XDG_STATE_HOME: path.join(fixtureRoot, 'state'),
  };

  const tauriDriverArgs = [
    '--port',
    `${tauriDriverPort}`,
    '--native-port',
    `${nativeDriverPort}`,
  ];

  const driverPath = nativeDriverPath();
  if (driverPath) {
    tauriDriverArgs.push('--native-driver', driverPath);
  }

  tauriDriverProcess = spawn(
    'pnpm',
    ['exec', 'tauri-driver', ...tauriDriverArgs],
    {
      cwd: uiRoot,
      env: sharedEnv,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      detached: process.platform !== 'win32',
    },
  );
  await waitForPort(tauriDriverPort, 60_000);

  const capabilities: WebdriverIO.Capabilities & { 'tauri:options': { application: string } } = {
    'tauri:options': { application: appPath },
  };
  client = await WebDriver.newSession({
    hostname: '127.0.0.1',
    port: tauriDriverPort,
    path: '/',
    capabilities,
    connectionRetryTimeout: 10_000,
    connectionRetryCount: 0,
    logLevel: 'error',
  });
}, { timeout: 75_000 });

test.after(async () => {
  await cleanupNativeRuntime(client ? () => client.deleteSession() : undefined, tauriDriverProcess, fixtureRoot);
}, { timeout: 10_000 });

test('desktop runtime loads the planner and help routes in Tauri', { timeout: 90_000 }, async () => {
  await waitForBodyText('DeepBlock', 60_000);
  await waitForBodyText('Planner', 60_000);
  // Wait for the lazy planner to settle before the driver targets the sidebar.
  await waitForBodyText('Add block', 30_000);

  const helpLink = await client.findElement('xpath', "//a[normalize-space()='Help']");
  await client.elementClick(elementId(helpLink));

  // Shared with the original release's Help page: reviewed tooling must also
  // remain usable when validating an immutable older product tag.
  const helpText = await waitForBodyText('Keyboard navigation', 30_000);
  assert.match(helpText, /revision/i);

  const plannerLink = await client.findElement('xpath', "//a[normalize-space()='Planner']");
  await client.elementClick(elementId(plannerLink));
  const plannerText = await waitForBodyText('Add block', 30_000);
  assert.match(plannerText, /DeepBlock/i);
});

test('desktop pins and reverses only the current saved intention', {
  timeout: 60_000, skip: process.env.DEEPBLOCK_TEST_FOCUS_CARD !== '1' || process.platform !== 'linux',
}, async () => {
  // Only seed an embedded backend that wrote its runtime to this fresh fixture.
  assert.ok(fixtureRoot);
  const runtime = JSON.parse(readFileSync(path.join(fixtureRoot, 'state/deepblock/server-runtime.json'), 'utf8'));
  assert.equal(runtime.host, '127.0.0.1');
  assert.ok(Number.isInteger(runtime.port));
  const url = 'http://127.0.0.1:' + runtime.port;
  const { generation } = await (await fetch(url + '/storage/status')).json();
  const post = async (path: string, data: unknown) => {
    const response = await fetch(url + path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-DeepBlock-Dataset-Generation': generation,
    }, body: JSON.stringify(data) });
    assert.equal(response.status, 200);
  };
  const time = new Date();
  const start = [time.getHours(), time.getMinutes()].map(value => String(value).padStart(2, '0')).join(':');
  await post('/plan/replan', { operations: [{ op: 'create', label: 'Pinned test', start, duration: Math.min(20, 1440 - time.getHours() * 60 - time.getMinutes()) }] });
  await post('/mode', { mode: 'focus' });
  await waitForBodyText('Pin for 15 minutes', 20_000);
  async function clickButton(text: string) {
    await client.elementClick(elementId(await client.findElement('xpath', "//button[normalize-space()='" + text + "']")));
  }
  await clickButton('Pin for 15 minutes');
  await waitForBodyText('Unpin intention', 15_000);
  await clickButton('Unpin intention');
  await waitForBodyText('Pin for 15 minutes', 15_000);
});

test('opt-in observation controls pause, resume and erase in isolated Xvfb', {
  timeout: 80_000,
  skip: process.env.DEEPBLOCK_TEST_LOCAL_OBSERVATIONS !== '1' || process.platform !== 'linux',
}, async () => {
  assert.ok(fixtureRoot);
  const display = process.env.DISPLAY;
  assert.ok(display && /^:\d+$/.test(display));
  // Do not change X properties or sample a personal desktop.
  const owner = readFileSync('/tmp/.X' + display.slice(1) + '-lock', 'utf8').trim();
  assert.match(owner, /^\d+$/);
  assert.equal(readFileSync('/proc/' + owner + '/comm', 'utf8').trim(), 'Xvfb');
  const app = spawn('xmessage', ['-name', 'sample', '-title', 'SyntheticWindow', 'Sample'], { stdio: 'ignore' });
  try {
    await new Promise(resolve => setTimeout(resolve, 750));
    const details = execFileSync('xwininfo', ['-name', 'SyntheticWindow'], { encoding: 'utf8' });
    const id = details.match(/Window id: (0x[0-9a-f]+)/i)?.[1];
    assert.ok(id);
    execFileSync('xprop', ['-id', id, '-f', '_NET_WM_DESKTOP', '32c', '-set', '_NET_WM_DESKTOP', '2']);
    execFileSync('xprop', ['-root', '-f', '_NET_ACTIVE_WINDOW', '32x', '-set', '_NET_ACTIVE_WINDOW', id]);
    await client.elementClick(elementId(await client.findElement('xpath', "//a[normalize-space()='Recording']")));
    async function choose(label: string) {
      await waitForBodyText(label, 10_000);
      const button = await client.findElement('xpath', "//button[normalize-space()='" + label + "']");
      await client.elementClick(elementId(button));
    }
    await choose('Start local recording');
    await waitForBodyText('Xmessage', 45_000);
    await waitForBodyText('Workspace 3');
    await choose('Pause');
    await waitForBodyText('Recording paused');
    await choose('Resume');
    await choose('Stop');
    await waitForBodyText('Recording is off');
    await choose('Delete observations');
    await choose('Stop and delete all local observations');
    await waitForBodyText('No observed intervals');
  } finally { app.kill(); }
});

test('desktop can register and release its opt-in capture shortcut', {
  timeout: 45_000, skip: process.env.DEEPBLOCK_TEST_CAPTURE !== '1' || process.platform !== 'linux',
}, async () => {
  const click = async (xpath: string) => client.elementClick(elementId(await client.findElement('xpath', xpath)));
  await click("//button[@aria-label='Quick capture']");
  const enable = 'Enable shortcut outside DeepBlock for this session';
  await waitForBodyText(enable, 10_000);
  await click("//button[normalize-space()='" + enable + "']");
  await waitForBodyText('Disable global shortcut', 10_000);
  await click("//button[normalize-space()='Disable global shortcut']");
  await waitForBodyText(enable, 10_000);
});
