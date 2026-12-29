# DeepBlock

DeepBlock is a local time-blocking notebook. Plan your day, revise it as circumstances change and look back at the decisions you made. The desktop app, browser and terminal share one local backend. The core workflow works offline.

**Testing RC2?** Use the [pinned 1.0.0-rc.2 source](docs/how-to/review-candidate.md#get-the-exact-source). The features under [Unreleased](CHANGELOG.md#unreleased) belong to the development stack. Both builds report the same version.

> [!WARNING]
> [Back up your data](docs/features/storage-portability.md) before upgrading. Keep RC2 and development builds on [separate data roots](docs/how-to/review-candidate.md#start-an-isolated-planner). Opening the development build upgrades the planning database to schema 8. RC2 reads up to schema 5.

[Documentation](docs/README.md) · [Your first plan](docs/tutorials/first-plan.md) · [Recover a plan](docs/how-to/recover-a-plan.md) · [Roadmap](docs/project-analysis/roadmap-status.md)

## What it does

- **Plan and revise.** Plan the day in advance, then change it as the day unfolds. Edits stay in a draft until you save. Each save keeps the earlier versions, in the spirit of the time-block planning that [Cal Newport](https://calnewport.com/writing/) popularized. Read [why DeepBlock keeps revisions](docs/explanation/revisions.md).
- **Plan a week.** [Compare two alternatives](docs/how-to/reuse-planned-work.md#compare-two-versions-of-a-week), choose moves from each and save them together. [Check deadlines](docs/features/task-board.md#check-capacity-before-committing-to-a-deadline) against time still free.
- **Review suggestions.** [Compare proposals](docs/how-to/review-proposals.md#compare-competing-proposals) from agents, adjust times and approve the sessions you want.
- **Look back.** Compare versions of a day. Use voluntary [work and interruption reports](docs/features/week-and-reflection.md#compare-a-task-with-project-history) to try a different estimate or [review local work context](docs/features/local-recording.md#review-work-context). Leaving time open is a valid choice and [has no score](docs/project-analysis/mindful-self-direction.md).
- **Write notes.** Daily Markdown notes save by themselves and never change the plan.
- **Keep your data.** Plans live in local SQLite, notes in Markdown and settings in TOML. [Export plans and notes](docs/features/storage-portability.md) as a ZIP or a plain folder. The proposal inbox, retry receipts and multi-day transaction history stay local.

The backend is written in [Rust](https://www.rust-lang.org/). The browser and [Tauri](https://tauri.app/) desktop app share one [React](https://react.dev/) interface, and `deepb` works from the terminal.

## Prerequisites

- [Git](https://git-scm.com/).
- [mise](https://mise.jdx.dev/installing-mise.html) 2026.9.15 or newer. It installs the toolchains pinned in [mise.toml](mise.toml) and [mise.lock](mise.lock).
- macOS: Xcode command-line tools, as described in [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/).
- Debian 12/13: the bootstrap step below installs native dependencies. See [Linux development](docs/linux-development.md).

## Install

A default clone starts on `main`. For the frozen candidate, [get the exact source](docs/how-to/review-candidate.md#get-the-exact-source) first and skip the two clone and directory commands below.

```bash
git clone https://github.com/frangonf/deepblock.git
cd deepblock

# On the Debian development host, install native prerequisites.
if [ "$(uname -s)" = "Linux" ]; then
  bash scripts/bootstrap-debian.sh
fi

mise install --locked
mise run install
```

On Debian, bootstrap installs system packages using sudo when needed. mise installs development tools; the install task downloads Rust and UI dependencies. These steps do not start the application or install `deepb` on your PATH.

## Quickstart

From the repository root:

```bash
DEEPBLOCK_DEV_LOCAL=1 mise run dev
```

Open the printed browser URL, normally [localhost:5173](http://localhost:5173). You should see the **Planner** page with an **Add block** action. Rust listens on loopback port 8000; Vite proxies `/api` HTTP and WebSocket traffic to it. Stop both services with Ctrl-C.

Starting the application creates its local storage directories. Use the [environment variables](docs/configuration.md#environment-variables) to isolate development data if you already have an installation.

For keyboard planning in a terminal, keep the local server running and open
`mise exec -- cargo run --locked -p deepblock-cli -- tui` in another shell.
The [terminal planner](docs/features/terminal-planner.md) supports draft edits,
revision history, dated CLI commands and JSON batch previews.

## Where your data lives

| Files                     | Default location                  |
| ------------------------- | --------------------------------- |
| Shared settings           | `~/.config/deepblock/config.toml` |
| Plans, notes, and backlog | `~/.local/share/deepblock/`       |
| Runtime ownership records | `~/.local/state/deepblock/`       |

`XDG_CONFIG_HOME`, `XDG_DATA_HOME` and `XDG_STATE_HOME` override these roots. See [configuration](docs/configuration.md) for every setting. [ActivityWatch](docs/how-to/connect-activitywatch.md) and desktop reminders are optional.

One backend owns each data directory. Stop it before starting another. See [storage and request safety](docs/storage-and-request-safety.md).

## Repository layout

```text
apps/
  server/    Rust Axum backend
  cli/       Rust CLI (deepb)
  desktop/   Tauri shell and shared React UI
docs/        Setup, runtime, feature, and release documentation
scripts/     Development and packaging helpers
```

## Development and testing

> [!WARNING]
> LAN development exposes an unauthenticated Vite frontend. Reachable clients can read and change planning data. Restrict access with a firewall or VPN; public hosting and shared multi-user deployments are outside the supported security model.

For browser development on a trusted LAN or VPN:

```bash
mise run dev
```

Open the printed private-interface URL from your browser client. Rust remains loopback-only. [Linux/LAN development](docs/linux-development.md) covers interface selection, hostnames, ports, and separate server/frontend terminals.

For local Tauri development, stop browser development first: both tasks use frontend port 5173.

```bash
mise run dev:desktop
```

Run CLI help from the source checkout without installing `deepb` globally:

```bash
mise exec -- cargo run --locked -p deepblock-cli -- --help
```

To install the Rust CLI from this checkout, run `mise run install:cli`. Cargo installs `deepb` under its configured bin directory, usually `~/.cargo/bin`. Check `command -v deepb` and `deepb --version`. If an older launcher takes precedence, use the installed binary by absolute path or adjust your PATH. See [review a batch and keep its receipt](docs/features/terminal-planner.md#review-a-batch-and-keep-its-receipt) for the automation workflow.

Install [Playwright](https://playwright.dev/)'s Chromium browser before the first browser test run. On Linux, `--with-deps` also installs browser system dependencies.

```bash
mise exec -- pnpm -C apps/desktop/ui exec playwright install --with-deps chromium
mise run lint
mise run test
mise run build
```

`build` compiles the Rust workspace and shared frontend. `lint` includes the dependency license check. See [testing](docs/testing.md) for focused suites and native desktop checks.

### Cleanup

Stop builds and development servers before cleaning:

```bash
mise run clean:rust  # this project's Rust build output and mbx workspace state
mise run clean:web   # frontend dependencies and build output
mise run cache:trim  # machine-wide mbx cache objects; default budget: 50MiB
mise run clean      # all of the above; includes frontend test reports
```

`cache:trim` replaces `clean:mbx`. Override its budget with
`MBX_MAX_SIZE=1GiB mise run cache:trim`. Cache-object trimming is machine-wide;
mbx garbage collection can also prune targets under its separate size and age policies. `clean:rust` explicitly
removes this project's target without cleaning other projects' targets.

`clean` also trims the shared mbx object cache. These tasks retain source files,
lockfiles and application data. After `clean:web` or `clean`, run
`mise run install` before building again.

## Packages

- **macOS (ARM64):** `.app`, `.dmg` and CLI/server archives. Build locally with `mise run build:desktop:bundle`. Local bundles are signed ad hoc and not notarized, so macOS asks you to approve them. See [desktop distribution](docs/desktop-distribution.md).
- **Debian (amd64):** separate desktop, CLI and server packages. Build with `mise run build:debian`. See [Linux development](docs/linux-development.md#debian-artifacts).

The [manual Release workflow](docs/releases.md) builds temporary packages for another machine. A tested build can then be [published](docs/how-to/publish-a-release.md).

## Contributing

Keep [RC2 testing](docs/how-to/review-candidate.md) separate from [development work](docs/project-analysis/roadmap-status.md). Include the exact commit when reporting a problem. Run the quality gates above before opening a [pull request](https://github.com/frangonf/deepblock/pulls). See [AGENTS.md](AGENTS.md) for repository conventions and [where documentation goes](docs/README.md#adding-or-changing-a-page).

## Maintainer and support

Maintained by Fran González. Use the [issue tracker](https://github.com/frangonf/deepblock/issues) for questions and bug reports. Include the commit or build run and sanitized reproduction steps. Keep personal plans, notes, activity data, and full data bundles out of issues.

## License

[MIT](LICENSE). Third-party dependency license inventories (`dist/licenses/THIRD-PARTY-NOTICES.md`) and full upstream license texts (`dist/licenses/THIRD-PARTY-LICENSES.txt`) are generated from the locked dependencies via `mise run licenses:notices` and `mise run licenses:bundle`.
