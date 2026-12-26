# Storage and request safety

## One writer per storage root

The server acquires an exclusive OS lock on `data_root/server.lock` before loading settings or publishing runtime metadata. A second server using that data root exits with an error, even if it requests a different port. Never delete the lock file to bypass ownership: its stable inode coordinates writers. The OS releases the lock when the owner exits, including after a crash.

CLI and desktop share discovery: an explicit endpoint takes precedence, then a healthy recorded storage owner, configured backend, and default loopback backend. Discovery checks `/health` for `service: deepblock` and `status: ok`, not just an open TCP socket. A held storage lock with an unavailable or incompatible owner prevents automatic replacement on another port. Stop that owner first, or start an isolated backend with separate XDG data/config/state roots on a distinct port and explicitly target its endpoint. Changing XDG roots alone does not prevent an unowned client from discovering the configured/default backend. Restart older backends whose health response lacks the service identifier after upgrading. Desktop embedded startup requires the current process's recorded PID and expected endpoint under a held storage lock, in addition to health; another service winning the port-bind race is not adopted. No free candidate port means startup fails. Runtime cleanup only removes metadata recorded for the current process. `deepb stop` is a local XDG-storage operation and does not require HTTP health. It signals only when storage is locked and the PID/runtime records agree; unlocked or inconsistent records are refused. It reports signal submission, not a shutdown acknowledgement.

Within the server:

- per-date mutexes serialize plan mutations, notes-path updates, and undo/redo;
- a backlog mutex protects its full read–modify–write cycle;
- the settings write lock protects configuration updates through persistence and publication.

Direct file edits while the server is running are not coordinated with these locks. Use the API, or stop the server first.

## Atomic plan, history and intent commits

Structured planning data is canonical in `data_root/planning.sqlite3`. A single
SQLite transaction updates the daily plan and its indexed undo/redo stacks and
appends an immutable intent snapshot only when scheduling/context changes.
Reading a day skips undo/redo payloads. See the [schema upgrade and rollback guidance](features/sqlite-storage-design.md#schema-and-transactions).
Failed validation or persistence leaves the plan, history and intent unchanged.
HTTP storage operations run outside the async executor.

On first startup under the storage lock, legacy daily JSON, separate history,
backlog and durable state are validated in a staging database. Originals remain
unchanged; activation follows verification and file synchronization. Once SQLite
exists, legacy JSON is never a fallback or a second writable backend. Unknown
future schemas and corrupt databases fail closed. Notes remain Markdown and
configuration remains TOML; they do not share a transaction with the database.
Retained undo/redo remains bounded to 50 entries. See
[SQLite design](features/sqlite-storage-design.md) and
[portability commands](features/storage-portability.md).

## Whole-dataset replacement

The owning backend uses a maintenance gate to coordinate live export and import
with complete requests, including blocking work whose caller disconnected.
Replacement retains the open SQLite connection, journals managed Markdown
changes, and creates a recoverable ZIP before committing the new dataset.
Startup completes or rolls back interrupted replacement. Configuration stays
local. An unrecovered journal prevents further planning access until recovery.

Planning mutations require `X-DeepBlock-Dataset-Generation` from `GET /storage/status`
in addition to revision checks. Missing generations return 428 and stale ones
return 409. Reload after replacement and review the imported data before
starting another save. Retained drafts belong to the previous generation.

Exports and pre-import recovery ZIPs preserve plans and their change logs.
They exclude local save receipts, multi-day transactions and the proposal inbox.
Replacement clears those records, even when restoring the recovery ZIP.
An imported submission ID alone cannot verify a retry. See
[data management](features/data-management-ui.md) for endpoints and limits.

## Optimistic drafts

Send the complete active revision as `base_revision` when saving a draft through `POST /plan/replan`. A stale first attempt returns HTTP 409 before taking an undo snapshot. A client can omit the precondition, but then a new submission can apply to a newer plan.

### Retry a save after a lost reply

1. Choose a fresh `submission_id` (1–64 bytes) for a single save on one date. Keep the same ID, ordered operations, reason, copy mode and optional agent label for any retries. Each operation records the ID in `change_log[].details.submission_id`. The desktop planner checks its own ID before offering draft recovery.
2. Check the original date and dataset for your ID in the change log. Equal block times can come from different saves. To verify a retry, send the original payload to the same date and dataset. A verified retry returns HTTP 200 with `X-DeepBlock-Replayed: true` and the **current** plan, including later edits. No new revision, undo point, intent or change notification is created.
3. Review any HTTP 409. Reusing the ID for different edits, an undone save or a log entry without a verifiable receipt is a conflict. Only use a fresh ID for a deliberate new save. After a restore or dataset change, check the restored plan before deciding what to submit.

The base is a precondition for a new write. It can change on retry, for example when `deepb replan --apply` reads a new snapshot because its JSON input omitted the base. The CLI and API share the same receipt check. Without an ID, a repeat is a new request. Always include a date when retrying across midnight.

Fixed time is checked by the browser and terminal planners before they stage an edit. `POST /plan/replan`, the block editing routes and `deepb replan --apply` apply the operations they receive, even when these move a fixed block. The server cannot infer a violation from a batch: unlocking, moving and relocking a block is a valid draft, and the planner sends the final lock state with each metadata change. Scripts should preview the result and compare `fixed_time` blocks before saving. Task scheduling and revision restores do check fixed times on the server.

### Restores

`POST /plan/restore-revision?date=YYYY-MM-DD` requires `mode`, `source_revision` and `base_revision`. Full restores use `preview` or `commit` and omit `block_ids`. [Selective restores](features/planner-grid-ux.md#restore-selected-changes) use `preview_selected` or `commit_selected` with a nonempty array of unique `block_ids`. Distinct modes prevent an older server from interpreting a selection as a full restore. Both snapshots must match the stored earlier version and active head under the date lock. Only today and future dates qualify. The server builds the schedule from stored blocks, rejects no-ops and protects current fixed times. Shared identities retain their latest feedback and attachments. A change to start, duration or block type clears the copied activity audit. Preview returns a prospective revision without writing. Commit repeats these checks, timestamps the revision at save time and persists it with one undo snapshot.

### Schedules across several days

A preview leaves the schedule unchanged. Commit with the reviewed fingerprint. The server locks dates in order and rechecks the proposal, dataset generation, saved plans and history for the reviewed dates. A stale fingerprint returns HTTP 409. Review again even if the visible times look the same.

- `POST /plan/schedule` [moves or repeats a block](features/planner-grid-ux.md#move-or-repeat-a-saved-block). The preview lists existing copies in `repeated`. Those dates stay unchanged. A repeat with nothing left to add returns HTTP 409 on commit.
- `GET /plan/week?first=YYYY-MM-DD` reads a week starting Monday. `POST /plan/week` checks all seven days before applying [selected moves](how-to/reuse-planned-work.md#compare-two-versions-of-a-week). Only future, flexible blocks can move. The client checks loaded calendar events.
- `POST /plan/sessions` and [proposal approval](features/session-proposals.md) also check the task, block settings and reviewed date range. Approval records the decision together with the sessions.
- `POST /plan/transactions/{id}/undo` previews or commits a [group undo](how-to/reuse-planned-work.md#undo-a-multi-day-change). Restoring one day separately can prevent a later group undo.

Each commit writes the changed days, undo snapshots, derived views, intent changes and a receipt in one SQLite transaction. After a lost reply, [look up the transaction](how-to/reuse-planned-work.md#check-a-multi-day-save) by the preview fingerprint. The receipt confirms that the save committed. Check the current days for later edits.

### Drafts in the clients

The shared planner keeps per-date drafts in tab session storage. It also writes a plain-text [recovery copy](features/planner-grid-ux.md#recover-a-closed-draft) for staged edits in local storage, scoped to the profile, dataset and day. Reopening a draft leaves the server unchanged. The [terminal](features/terminal-planner.md#plan-a-day) keeps separate recovery files.

The shared planner detects remote changes without hiding staged edits. The user must explicitly rebase or discard a conflicting draft. Rebasing replays only intentionally changed form fields. A deleted target prevents rebase and leaves the draft intact. Commits freeze editing, including after navigating away and returning. Successful commits clear the retained draft even if the originating page unmounted.

### Notes

Notes have a separate autosave buffer in the query cache and per-tab session storage. Client submissions are serialized; acknowledgement clears only matching text with no later queued submission for that date. Older in-flight note reads are cancelled before updating acknowledged query data, so they cannot replace saved text with a stale response. Failed saves retain the buffer and offer retry. Browser unload warnings remain active outside the editor. Each read and successful write returns a SHA-256 content `version`. Autosave sends the version at the start of editing as `base_version`. Under the date lock a stale write returns HTTP 409 with `note_changed`, unless the requested text is already saved. Compare both texts before explicitly discarding the draft or replacing the displayed version. A further change can conflict again. Clients that omit the version, including a plain `deepb note save`, still request unconditional replacement. Use `deepb --json note show` and pass the returned version to `deepb note save --base-version … --content …` for conditional writes. Editors writing Markdown outside DeepBlock do not participate in its lock.

Closing the tab may discard the note buffer. When storage is unavailable, unsaved edits may survive only in memory. The UI warns before unloading with unsaved drafts.

## Outcome annotations

`PATCH /blocks/{id}/outcome?date=YYYY-MM-DD` accepts `actual_duration` and `interruption_minutes` (0–1440 each), `focus_rating` (1–5) and `completed` (boolean). Report work and interruptions separately. The server stores interruptions in `metadata.outcome_interruption_minutes` and completion in `metadata.outcome_completed`. Omitted fields preserve previous values. Explicit `null` clears a value. A report of zero minutes counts as evidence. Future dates, cancelled targets, scheduling fields, and revision-control flags are rejected.

The dated lock and atomic plan/history/intent transaction also protect outcome writes. They update only the active head's annotations and change log, bypass automatic revision creation, and preserve earlier snapshots and scheduling intent. Historical scheduling remains read-only in the shared UI; its Review page allows voluntary feedback. The form sends only fields changed from its opening snapshot, preserving unrelated concurrent feedback. Concurrent edits to the same outcome field remain last-writer-wins. Completion display falls back to legacy `done` status when no explicit annotation exists; clearing the annotation restores that fallback.

## Local HTTP boundary

All HTTP routes reject foreign `Origin` headers and non-loopback `Host` authorities with HTTP 403. This validation runs before CORS handling, so bodyless cross-origin POSTs cannot mutate data just because their responses are unreadable. The browser development/preview origins and Tauri origins remain allowed. Headerless local CLI requests remain supported.

Additional exact origins are enabled only when `DEEPBLOCK_DEV_MODE=1` and `DEEPBLOCK_DEV_ORIGINS` are both configured. HTTP, CORS, and WebSocket upgrades share the same policy; WebSockets still require an Origin, and Host validation remains loopback-only. Malformed or unsafe origin configuration fails startup.

The [LAN development helper](linux-development.md) exposes Vite on an assigned private interface, not Rust. Its `/api` proxy rewrites Host for the loopback backend but preserves the browser's Origin. Vite has no authentication: reachable trusted-network clients can read and mutate your data. Restrict it with a firewall/VPN, and keep ordinary packaged/backend behavior on the default policy.

This boundary is not authentication against another local process. Public hosting and shared multi-user deployments remain unsupported.

## ActivityWatch isolation

ActivityWatch requests have a five-second deadline; an entire audit has a thirty-second budget. Upstream enrichment runs outside the date lock. Afterward, only unchanged blocks in the same revision receive fetched reality data, so an audit cannot replace newer user edits. Schedule or block-type changes invalidate reality in the edited head, including displaced blocks, while preserving historical evidence.

Successful empty queries do not establish inactivity or failure. They leave evidence absent; legacy zero-activity logs are also treated as unassessed and can be retried. Category match describes classified computer activity, not task duration or attention quality. Duration mismatch and overrun findings use self-reported minutes only; overrun estimates explicitly assume the planned start time.
