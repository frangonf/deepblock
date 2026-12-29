# AGENTS.md

Agent playbook for the active DeepBlock repository.

DeepBlock is now a Rust/Tauri localhost time-blocking system built around **revision over mutation**: daily plans are appended as revisions instead of being overwritten.

## Repo layout

- `apps/server/` — Rust Axum server
- `apps/cli/` — Rust CLI (`deepb`)
- `apps/desktop/` — Tauri desktop shell and React UI
- `docs/` — current documentation and analysis

## Current source-of-truth docs

- `README.md`
- `docs/configuration.md`
- `docs/testing.md`
- `docs/desktop-distribution.md`
- `docs/linux-development.md`
- `docs/releases.md`
- `docs/shared-ui-runtime.md`
- `docs/storage-and-request-safety.md`
- `docs/features/automatic-revisions.md`
- `docs/features/planner-grid-ux.md`
- `docs/features/task-board.md`
- `docs/project-analysis/mindful-self-direction.md`
- `docs/project-analysis/roadmap-status.md`
- `docs/reference/review-baseline.md`

`docs/README.md` lists every page by purpose and says where new pages go (Diátaxis: tutorial, how-to, reference, explanation). Keep unbuilt ideas in `docs/project-analysis/proposals/`. Leave dated records tied to their commit.

## Tooling

- Rust toolchain: `cargo`
- Rust build cache: `mr-boxington` (`mbx`) — Cargo invoked through mise tasks/shims is cached automatically via the `rust` tool option in `mise.toml`. GitHub workflows set `MBX_DISABLE=1` and use plain Cargo. Root `.mbx.toml` disables cached build-script execution so tauri-build keeps its ACL `links` metadata (`tauri::generate_context!` panics otherwise). Supported platforms: macOS ARM64 and Linux x64; Linux ARM64 and Windows x64 are expected to work (mbx ships binaries) once adopted
- Desktop UI: `pnpm` (workspace root + `apps/desktop/ui`; npm lockfile removed)
- Task runner: `mise` (locked toolchain in `mise.lock`; install with `mise install`)
- Git hooks: `hk` (install via `mise run hooks:install`)
- GitHub Actions security: `zizmor` + `actionlint` + locked ShellCheck (`mise run actions:audit` / `mise run actionlint`)

## Common commands

### Setup

```bash
mise install
```

### Development

```bash
mise run dev                 # trusted-network browser + loopback backend
DEEPBLOCK_DEV_LOCAL=1 mise run dev
mise run dev:server
mise run dev:cli
mise run dev:web
mise run dev:desktop
mise run clean:rust          # remove this project's Rust build output and mbx workspace state
mise run clean:web           # remove frontend dependencies, build output and test reports
mise run cache:trim          # trim shared mbx cache objects to MBX_MAX_SIZE (default 50MiB); mbx target pruning follows separate policies
mise run clean               # clean Rust/web output, release artifacts in dist/, and dependencies, then trim the shared mbx cache
```

### Quality gates

```bash
mise run lint
mise run test
mise run build
mise run build:desktop:bundle
mise run lint:unused          # unused TypeScript files, exports and dependencies, and import cycles (included in mise run lint)
mise run licenses:check       # dependency license gate (included in mise run lint)
mise run licenses:notices     # generate dist/licenses/THIRD-PARTY-NOTICES.md from locked dependencies
mise run licenses:bundle      # verify licenses and generate dist/licenses/ notices + upstream texts
mise run test:property         # generated Rust/TypeScript invariants
mise run test:mutation         # opt-in local mutation suites; potentially slow
```

### Direct desktop UI commands

```bash
cd apps/desktop/ui
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:e2e
pnpm run test:e2e:tauri
```

### CI

`.github/workflows/test.yml` runs on push to `main`, pull requests, twice weekly on `main` (cache refresh), and on manual dispatch (`workflow_dispatch`). Changes limited to `docs/**` or root `README.md`, `AGENTS.md`, and `.gitignore` run only Workflow lint on PRs and skip the workflow on pushes to `main`. Other changes, scheduled runs and manual dispatch run all jobs. Keep PR filtering at the job level so skipped jobs satisfy required checks. Jobs:

- **Workflow lint** — `actionlint` (with locked `shellcheck`) over `.github/workflows/*.yml` and strict `zizmor --pedantic --no-ignores .github` audit (also run locally via `hk.pkl`)
- **Rust lint** — Cargo formatting and clippy (`-D warnings`)
- **Rust tests** — locked workspace tests via nextest and Cargo doc tests
- **Desktop UI** — `pnpm audit -r`, fail-fast helper lint/tests, license bundle/policy checks (`licenses:bundle`), and version checks before Chromium setup, then eslint, project-reference typecheck, Vitest, Vite build, and Playwright

`.github/workflows/release.yml` runs on manual dispatch only. It tests the selected SHA, builds ad-hoc macOS ARM64 and Debian 12 amd64 packages, tests installation on Debian 12/13, and uploads a checksum-verified `release-candidate` Actions artifact. It does not use signing secrets or publish GitHub Releases. See `docs/releases.md` for build and download instructions. macOS-only checks do not establish Debian support.

`.github/workflows/publish.yml` runs on manual dispatch with the ID of a successful Release run on `main`. It signs that run's macOS archive with the key in the `release` environment and creates a draft GitHub Release. Only a person publishes the draft. Never print, copy or commit the private key. See `docs/how-to/publish-a-release.md`.

Mutation suites are local-only mise tasks and are excluded from normal quality gates, hooks and CI. See `docs/testing.md` for source scopes, per-suite commands, reports and replay instructions.

## Code style

### Rust

- Keep types explicit and avoid `unwrap()` in user-facing runtime paths unless failure is truly unrecoverable
- Prefer small focused modules over broad utility dumping grounds
- Use `tracing` for logs
- Preserve the local SQLite, revision-based data model and portable exports; notes stay Markdown

### Desktop UI

- TypeScript strict mode stays on; repository-owned Node scripts use native `.ts`, erasable syntax, and separate typechecking
- Prefer React Query invalidation over ad hoc global state
- Use Playwright-backed flows for desktop E2E validation on macOS by default
- Keep native Safari/WebDriver Tauri runtime checks opt-in, not required

## Working agreements

- Keep changes focused; avoid drive-by refactors
- Update docs when behavior or supported workflows change
- LAN development exposes Vite only; preserve exact Origin checks and loopback backend Host validation
- Keep Tauri packaging and GitHub Actions QA builds standard; do not publish or change remote settings implicitly
- QA build minutes are limited: diagnose and replay failing stages locally with retained artifacts before requesting another full candidate run
- Validate with the surviving Rust/Tauri tasks before concluding
- Standardize guidance here; do not add a second agent-instructions file. `skills/deepblock/` is a product asset that users copy into their own agents. It never governs work in this repository
