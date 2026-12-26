# Shared UI runtime

DeepBlock has **one React app** that runs in two places: directly in the browser, for fast work and testing, and inside the Tauri desktop shell. It lives in `apps/desktop/ui`. This page explains how that works and why the two stay aligned.

## Architecture

The React app is the source of truth for both browser and desktop rendering:

- **Browser runtime:** Vite serves `apps/desktop/ui` directly and talks to the Rust server over HTTP/WebSocket.
- **Tauri runtime:** the Tauri shell points at the same Vite dev server in development and the same built `dist/` output in packaged builds.

That means there is no second frontend package and no duplicated route tree, component tree, or styling layer.

## Interface messages

The browser and desktop load the same English and Spanish catalogs from
`apps/desktop/ui/src/i18n/`. Use `useTranslation()` inside components so a
language change updates the view without remounting forms. Use `translate` in
helpers at the point a message is needed. Keep API values and user text intact.
Use named interpolation variables and i18next plural forms for counts.
The English catalog defines the TypeScript keys. Vitest checks that the Spanish
catalog has the same keys and interpolation variables. Vite preloads the two
catalogs together as a separately cached translations chunk.
ESLint flags literal JSX text, common accessibility attributes and literal
toast messages. Check dynamic strings and formatting in both languages too.
The desktop shell returns the CLI directory in `shell_path_directory` so the
UI can render setup instructions in the selected language.

Application errors retain `detail` and include a category in `code`
(`invalid_request`, `not_found`, `conflict` or `internal_error`).
The UI sends `Accept-Language` with HTTP requests and passes the language to
native file operations. The server localizes `detail` per request and returns
a stable `detail_code` for application validation, conflict and lookup errors.
Add these messages in both languages in `apps/server/src/messages.rs`.
The UI translates the category and retains actionable details. Review reports
keep the English `suggestion` and supply a `suggestion_code` for translation.
Clients can fall back to the original text for older responses or unknown codes.

## Shared visual theme

Both runtimes use [Design System v1](design-system.md#react-theme-implementation).
`apps/desktop/ui/src/themes.css` supplies semantic colour roles, with rust/dark
as the default. `index.css` maps those roles into shared controls, the calendar library, and
portalled overlays. Inter is bundled locally with its license for offline use.

## Runtime-specific seams

Most of the app is runtime-agnostic. The only places that need runtime awareness are:

1. **Tauri command invocation** for desktop metadata and bundled-tool controls
2. **Notifications** because Tauri and browsers expose different notification APIs

These seams are isolated in `apps/desktop/ui/src/lib/runtime.ts`.

Rules:

- prefer shared browser-safe code by default
- keep Tauri-specific behavior behind small runtime adapters
- let the browser gracefully fall back when a desktop-only feature is unavailable

## Developer workflow

From the repo root:

```bash
# Browser + loopback backend; prints the selected trusted-network URL
mise run dev

# Optional separate terminals (use identical development overrides)
mise run dev:server
mise run dev:web

# Tauri desktop shell
mise run dev:desktop
```

Other useful commands:

```bash
mise run build:web
mise run preview:web
mise run test:desktop
```

The browser defaults to same-origin `/api` HTTP/WebSocket proxying. Tauri obtains its backend address from desktop metadata. Neither client probes other ports when its backend is unavailable. The helper configures exact development origins and Vite hosts; it leaves Rust bound to loopback. `DEEPBLOCK_DEV_LOCAL=1` forces local browser development, and Tauri's task always uses loopback. See [Linux/LAN development](linux-development.md) for private-interface, DNS, VPN, port, and security guidance. `preview:web` defaults to localhost:4173 and requires a separately running backend.

## Confidence that web and Tauri stay aligned

DeepBlock keeps web and desktop aligned by design:

- both runtimes load `apps/desktop/ui`
- browser tests exercise the shared app directly
- Tauri dev points at the same Vite server
- Tauri bundle builds the shared web app before packaging

Desktop-only capabilities still remain desktop-only:

- bundled `deepb` install controls
- bundled ActivityWatch fallback controls
- Tauri-native command bridges

Everything else should be implemented in the shared app first. Browser ActivityWatch availability is fetched from the Rust backend; it does not require the native distribution bridge.

Routes load lazily behind a shared Suspense boundary, keeping the calendar and its Temporal polyfill out of the initial shell bundle. Load the global polyfill before Schedule-X in the lazy planner module. Planner drafts survive refreshes and navigation through per-tab session storage, with explicit conflict/rebase handling and server-side optimistic preconditions. See [Storage and request safety](storage-and-request-safety.md).

### Rendering a full day

The active calendar keeps every block in the page so that each one can be reached by keyboard. Long histories would make that slow, so older columns are drawn only when they are near the visible area. Dense ones draw only the visible hours. Sorted schedules of 40 or more blocks without overlaps are placed directly by minute. The block editor is drawn outside the calendar so its edges cannot cut it off. It follows its block and docks at the edge when the block scrolls away.

### Evidence stays separate from the plan

Review reports how many blocks have evidence apart from how many were planned. `summary.observed_blocks` counts live blocks with reported minutes, a focus rating or positive ActivityWatch activity. Completion alone does not count. Missing evidence reads “Not assessed” instead of zero. An empty list of findings means that nothing crossed a review threshold, not that the day went to plan.

### The clock

The client updates at each local minute and when the computer wakes. A planner opened without a date follows midnight. A date you chose stays. Cached plans are stored by calendar date, so yesterday's blocks cannot appear under today.

[Planner reference](features/planner-grid-ux.md) lists the resulting behavior.

## Offline operation

Local queries and mutations always run, even after an operating system offline
signal. A save succeeds only on local acknowledgement. Writes never retry
automatically on reconnect. Keep external requests opt-in with their own network
policy. The offline Playwright regression exercises real loopback writes while
dispatching browser connectivity events independently of the local network.

## Local change notifications

After commit, date-scoped WebSocket refreshes invalidate the affected plan,
notes, comparisons, intent history and overlapping reviews. A per-process
sequence covers all notifications. Reconnects or gaps require checking the
dataset identity and reloading cached views. The backend closes lagged sockets.
A notification carries no plan content, can never authorize a write and is
independent of portable data. An older backend may still send broad refreshes.

## Quick capture

Use the list-plus button or Ctrl+Shift+Space (⌘+Shift+Space on macOS) to jot
down a backlog task without leaving the selected day. Enter submits, Escape
discards, and a retry after a lost reply uses the same capture ID. Closing
the dialog returns focus to the previous control. Capture never schedules time.

In the desktop dialog, opt into that shortcut outside the app for this session.
Only the main window can request this one binding. The OS may reserve it, and
Wayland sessions are unsupported. An unavailable binding leaves the in-app
shortcut usable. The Linux native harness can exercise registration and release
under Xvfb with `DEEPBLOCK_TEST_CAPTURE=1` and `XDG_SESSION_TYPE=x11`.
