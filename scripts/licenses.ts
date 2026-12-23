// Dependency license gate and distribution notice/license generator.
//
//   node scripts/licenses.ts check         Fail when Rust or desktop-UI dependencies
//                                          carry licenses outside the accepted list.
//   node scripts/licenses.ts generate      Write dist/licenses/THIRD-PARTY-NOTICES.md
//                                          from the locked dependency graphs.
//   node scripts/licenses.ts distribution  Verify license policy and write distribution
//                                          notices and upstream license texts under dist/licenses/.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite, distributionLicensePath, releaseTargets } from './release-core.ts';
import { distributionSources, renderDistributionLicenses, rustStandardLibrary } from './distribution-licenses.ts';
import {
  applyLicenseOverrides,
  evaluateLicenseExpression,
  groupByLicense,
  parseCargoMetadata,
  parsePnpmLicenses,
  renderNotices,
  type DependencyEntry,
} from './licenses-core.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const licenseFile = distributionLicensePath(root);
const licenseDir = path.dirname(licenseFile);
const noticesPath = path.join(licenseDir, 'THIRD-PARTY-NOTICES.md');
const mode = process.argv[2];

// `cargo metadata` emits multi-megabyte JSON for this workspace; Node's 1 MiB
// default buffer kills the child mid-stream.
const MAX_BUFFER_BYTES = 64 * 1024 * 1024;

function run(command: string, args: readonly string[]): { stdout: string; stderr: string } {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: MAX_BUFFER_BYTES });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message ?? `${result.stderr || result.stdout}`.slice(0, 2000);
    throw new Error(`\`${command} ${args.join(' ')}\` failed:\n${detail}`);
  }
  return { stdout: result.stdout, stderr: result.stderr };
}

if (mode !== 'check' && mode !== 'generate' && mode !== 'distribution') {
  console.error('Usage: node scripts/licenses.ts <check|generate|distribution>');
  process.exit(2);
}

const cargoJson = run('cargo', ['metadata', '--format-version', '1', '--locked']).stdout;
const pnpmJson = run('pnpm', ['-C', 'apps/desktop/ui', 'licenses', 'list', '--prod', '--json']).stdout;
const rustEntries = applyLicenseOverrides(parseCargoMetadata(cargoJson));
const uiEntries = applyLicenseOverrides(parsePnpmLicenses(pnpmJson));

if (mode === 'generate') {
  mkdirSync(licenseDir, { recursive: true });
  atomicWrite(noticesPath, renderNotices(groupByLicense(rustEntries), groupByLicense(uiEntries)));
  console.log(`licenses: wrote ${path.relative(root, noticesPath)}`);
} else {
  const failures: string[] = [];
  const sources: readonly (readonly [string, readonly DependencyEntry[]])[] = [
    ['Rust', rustEntries],
    ['UI', uiEntries],
  ];
  for (const [source, entries] of sources) {
    for (const entry of entries) {
      const verdict = evaluateLicenseExpression(entry.license);
      if (!verdict.allowed) {
        failures.push(`${source} ${entry.name}@${entry.version}: ${verdict.reason}`);
      }
    }
  }
  if (failures.length > 0) {
    console.error(`licenses: ${failures.length} check failure(s):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log(`licenses: OK (Rust crates: ${rustEntries.length}, UI packages: ${uiEntries.length})`);
    if (mode === 'distribution') {
      const shippedRust = new Set(releaseTargets.flatMap((target) => {
        const tree = run('cargo', ['tree', '--locked', '--workspace', '--target', target,
          '--features', 'deepblock-desktop/custom-protocol', '--edges', 'normal,build', '--prefix', 'none', '--format', '{p}']).stdout;
        return [...tree.matchAll(/^(\S+) v(\S+)/gm)].map(([, name, version]) => `${name}@${version}`);
      }));
      const sysroot = run('rustc', ['--print', 'sysroot']).stdout.trim();
      const version = run('rustc', ['--version', '--verbose']).stdout.match(/^release: (\S+)$/m)?.[1];
      if (!version) throw new Error('Unable to identify the Rust standard library version');
      if (!existsSync(path.join(sysroot, 'share/doc/rust/COPYRIGHT-library.html'))) {
        throw new Error('Missing Rust library copyright notices; run `mise exec -- rustup component add rust-docs`');
      }
      const entries = [...distributionSources(root, cargoJson, shippedRust, pnpmJson, rustEntries, uiEntries), rustStandardLibrary(sysroot, version)];
      const text = renderDistributionLicenses(entries);
      mkdirSync(licenseDir, { recursive: true });
      atomicWrite(noticesPath, renderNotices(groupByLicense(rustEntries), groupByLicense(uiEntries)));
      atomicWrite(licenseFile, text);
      console.log(`licenses: wrote ${path.relative(root, noticesPath)}`);
      console.log(`licenses: wrote ${path.relative(root, licenseFile)} (${entries.length} dependencies and assets)`);
    }
  }
}
