# Shared UI runtime

## Goal

DeepBlock should develop **one React/Vite app** and run that same UI in two places:

1. directly in the browser for fast iteration and testing
2. inside the Tauri desktop shell for packaged desktop behavior

The shared app lives at `apps/desktop/ui`.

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
as the default. Root palette/appearance attributes demonstrate future theme
changes without duplicating components or changing persistence behavior.
`index.css` maps those roles into shared controls, the calendar library, and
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

Browser development uses same-origin `/api` HTTP/WebSocket proxying. The helper configures exact development origins and Vite hosts; it leaves Rust bound to loopback. `DEEPBLOCK_DEV_LOCAL=1` forces local browser development, and Tauri's task always uses loopback. See [Linux/LAN development](linux-development.md) for private-interface, DNS, VPN, port, and security guidance. `preview:web` defaults to localhost:4173 and requires a separately running backend.

## Confidence that web and Tauri stay aligned

DeepBlock keeps web and desktop aligned by design:

- both runtimes load `apps/desktop/ui`
- browser tests exercise the shared app directly
- Tauri dev points at the same Vite server
- Tauri bundle builds now explicitly build the shared web app before packaging

Desktop-only capabilities still remain desktop-only:

- bundled `deepb` install controls
- bundled ActivityWatch fallback controls
- Tauri-native command bridges

Everything else should be implemented in the shared app first. Browser ActivityWatch availability is fetched from the Rust backend; it does not require the native distribution bridge.

Routes load lazily behind a shared Suspense boundary, keeping the calendar and its Temporal polyfill out of the initial shell bundle. Load the global polyfill before Schedule-X in the lazy planner module. Planner drafts survive refreshes and navigation through per-tab session storage, with explicit conflict/rebase handling and server-side optimistic preconditions. See [Storage and request safety](storage-and-request-safety.md).

The planner shell uses a compact header and shared visual tokens. Calendar and
list views stage edits into the same draft. **Save revised plan** fills untouched
bootstrap A on the first commitment; later commitments append one revision.
Optional reasons remain with the date-scoped draft. The runtime version is available in
Settings, while the daily workspace prioritizes the current plan.

### Shared visual foundations

The UI uses semantic canvas, surface, raised, ink, muted, accent, line, danger,
warning, and success tokens. Controls share an 8px radius, panels use a 12px
radius, and typography follows the native system sans-serif stack. Times use
aligned tabular numerals. Native selects share one `Select` primitive with
visible keyboard focus and disabled states. Reduced-motion preferences disable
UI transitions and animations. Application graphics are unchanged in this pass.

Day review reports evidence coverage independently from the number of planned
blocks: `summary.observed_blocks` counts non-cancelled blocks with a recorded
self-reported duration/focus value or positive ActivityWatch category evidence.
Empty queries and legacy zero-activity logs are unassessed; computer-active time
is not task duration or measured attention quality. Completion alone does not
count toward coverage. Missing, partial,
and unavailable coverage are presented explicitly. An empty discrepancy report
means the available evidence did not cross the review thresholds; it does not
establish that the whole day followed the plan exactly. Compare presents
before/after field values in readable text rather than raw JSON.

### Date scope and supporting pages

Planner, Compare, Reality, Review and Notes share URL-backed day navigation.
Today and future days support planner drafts; past scheduling is read-only.
Review can explicitly save optional outcomes for today and past days without
changing scheduling intent or creating a revision. Saved
undo/redo, standalone revision creation and ActivityWatch audits target today,
with visible scope guidance. ActivityWatch itself always shows today's live
snapshot independently of the selected plan date. Its timestamps follow the
same configured 12/24-hour preference as the calendar.

Compare accepts an optional `date` query parameter and shows a purpose-built
empty state for fewer than two revisions. Its default baseline is the first
nonempty revision, while legacy empty revisions stay selectable. Review shows
“Not assessed” instead of reassuring zero counts when evidence is absent. Notes
autosaves with date-scoped status, serialized writes, retry/recovery buffers,
and unload protection that remains active after leaving the editor;
Backlog offers capture, scheduling and completion actions. Help describes these
flows and the shared Focus/Reflect switch. On today's plan, Focus shows
current blocks, remaining time and the next commitment. Gaps show open time.
Completed and cancelled blocks are excluded. Completing or rescheduling uses
the existing draft, with the same explicit save and discard actions.
Reflect hides the summary. Reminder preferences stay independent.

The client refreshes the clock at local minute boundaries and on wake.
An undated planner follows midnight. Explicitly selected dates stay selected.
The plan cache uses calendar dates so yesterday's blocks cannot appear under
today's date while loading.

See [Planner grid UX](features/planner-grid-ux.md) for current behavior and the
[October UI/UX audit](project-analysis/ui-ux-audit-2026-10-01.md) for resolutions,
remaining graphics work and local validation results.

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
