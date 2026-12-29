# SQLite storage and portability design v1

Implemented storage: `rusqlite` 0.43.0 with bundled SQLite and the backup feature.
The [connection API](https://docs.rs/rusqlite/0.43.0/rusqlite/struct.Connection.html)
and [backup API](https://docs.rs/rusqlite/0.43.0/rusqlite/backup/index.html)
provide the required transactions and consistent database backups. The dependency
and lockfile are pinned in the repository.

## Ownership and execution

The existing OS storage lock remains authoritative. Startup acquires it before
opening or importing `data_root/planning.sqlite3`. Only server storage methods
write structured data; clients use HTTP, and local portability commands acquire
the same lock while the server is stopped. SQLite connections are mutex-protected
inside storage and all HTTP storage calls run through `spawn_blocking`, outside
Tokio's async executor. Per-date/backlog locks still enclose complete mutation
cycles and optimistic draft comparison. Recording uses a different file
and writer; no evidence worker receives this connection.

## Schema and transactions

Schema 8 uses `apps/server/src/planning-schema.sql` and six files in
`apps/server/src/storage/` — `history.sql`, `revisions.sql`, `projections.sql`,
`receipts.sql`, `groups.sql` and `proposals.sql`. Each day row contains the plan header and change log.
Separate indexed rows hold the undo and redo stacks. Named resources hold backlog,
global mode and the validated context catalog. Intent rows append immutable intent
snapshots, indexed by date/time/insertion order. Changing a plan and appending its
intent version is one transaction. Notes and outcome-only changes preserve intent.
Catalog replacement and affected context snapshots must also commit together.

Use foreign keys, a bounded busy timeout and FULL synchronous durability.
Versioned migrations run inside a transaction. Unknown future database or export
versions fail closed. Initial migration uses the rollback journal so closing the
staging connection produces a self-contained database suitable for activation.
After validation and migration the live connection enables [write-ahead
logging](https://www.sqlite.org/wal.html), FULL synchronization and automatic
checkpoints at 1,000 pages. Keep the data root on a writable local filesystem.
SQLite can recover committed frames even when the previous process exited
during an incomplete checkpoint. This does not relax the single-owner lock.

Keep `planning.sqlite3`, `planning.sqlite3-wal` and `planning.sqlite3-shm`
together. Never remove sidecars to resolve a start failure. A missing database
alongside journal files blocks new activation. Preserve the directory and
restore a verified backup into a fresh root. Stop the owner and use
`deepb storage backup` for a consistent SQLite snapshot. The backup API reads
committed frames and the resulting copy uses rollback journaling so that it
can be opened independently.

Database schema version 2 adds an operational dataset generation row.
The transactional upgrade preserves existing planning values. Generation changes
only on whole-dataset replacement; it is not exported as user planning data.
Archive and portable planning versions remain independent of database versions.

Database schema version 4 keeps undo and redo from normal reads. Each
successful edit copies the previous plan into one undo row, clears redo and
retains the latest 50 undo snapshots for that date. Undo and redo move one
snapshot at a time. Note and audit updates keep both stacks. Snapshot rows
share immutable revision payloads with the current plan via ordered links.
The key includes the day and SHA-256 of the entire revision. Reusing a letter
after undo or editing an outcome keeps earlier content intact. A transaction
collects unreferenced payloads after pruning or branching.

The planner requests `?active=true` on dated or today reads and on
`POST /plan/replan`. The response contains just the active revision, with
the day header and change log intact. A compact save copies the previous
links into the undo stack and inserts only the new revision payload. The
server checks the current base, link positions and revision ID uniqueness
inside the date lock. Inspecting or comparing history uses the full read,
which remains the default for existing clients.

The first open of a version 1, 2 or 3 database upgrades it in one transaction
and checks each reconstructed day against its original before committing.
Allow space for the rollback journal during upgrade. A failed upgrade leaves
the old database intact. Earlier servers reject newer schemas. Use a pre-upgrade
backup or a portable export for rollback. Legacy planning JSON retains
the complete inline `_history`. Old SQLite backups can be verified and restored
without modifying the backup file.

## Legacy import and activation

Enumerate dated JSON documents and separate legacy histories, backlog and durable
state. Validate names, dates, schema, identities and decoding before activation.
Embedded history wins; separate history is included only when absent. Orphan
legacy histories obtain a virtual empty plan rather than being discarded.
Preserve unknown generic block metadata, timestamps, references and all retained
undo/redo. Do not invent overwritten historical intent; the first new snapshot
records migration-time availability rather than a historical timestamp.

Create a temporary database beside the target, import inside a transaction,
verify integrity and logical equality, close it, sync the file, then activate
without replacing an existing canonical database. Original files remain unchanged.
An interrupted import cannot publish a partial database; retry starts from the
original files. Once SQLite exists, never silently read stale legacy JSON again.
Corrupt/future-version databases fail startup. Removing SQLite is not rollback
after new writes; restore a verified export/backup instead.

## Portable export, import and backup

The original version-one portable JSON document contains dated plan/history documents,
named resources, ordered intent snapshots, managed note text, and optional TOML
configuration. Runtime locks/PIDs/endpoints and external artifact contents are
excluded. Configuration exports redact provider credentials if such settings
are introduced; current TOML contains no provider credentials.

Portable commands operate offline under the OS lock. Import requires fresh roots
and validates the entire manifest before creating canonical storage. Duplicate
dates/versions, unsupported schemas, unresolved references and unsafe note names
are rejected. Retarget managed note paths, including retained history; leave
external artifact/content references unchanged. Logical round-trip equality is
defined modulo destination-specific managed note paths.

Offline backup uses SQLite's [online backup API](https://www.sqlite.org/backup.html)
under the ownership lock and writes a portable manifest. Restore runs
`PRAGMA integrity_check` on the read-only snapshot and compares its days,
resources and intents with the manifest. It builds a fresh installation from
the manifest, leaving local receipts, transaction history and inbox entries
behind. Failed staging is discarded. Activation occurs only after all files
validate and are written.

The version 2 archive codec writes the same named text entries to a folder
or ZIP. It separates readable day plans, undo and redo pages, ordered intent
pages, other resources, Markdown and optional configuration. The owning backend supports coordinated live
replacement with preview, a durable recovery journal and stale-client fencing.
Settings stays local during live import; offline import into fresh roots restores
configuration. See [data management](data-management-ui.md) for the current UI
and API contract. Offline directory backup/restore retains the rules above.

## Regression validation

The storage tests exercise the planning baseline. Coverage includes legacy/embedded history, arbitrary metadata, corrupt input,
interrupted staging, future schema, original-file retention, restart, omitted/null
feedback, atomic failed writes, export/import equality, isolated backup/restore,
and save responsiveness. Record platform-specific packaging/upgrade evidence
separately; no release candidate needs dispatching merely to develop the importer.

## Derived views in schema 5

Schema 5 builds a date-ordered calendar table and FTS5 trigram index from
active revisions on upgrade. Plan commits, undo, redo and dataset replacement
maintain them in the same transaction. Both rebuild on portable import. They
are local implementation details and have no authority over the plan.

`GET /plan/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD` returns the requested
dates with non-cancelled blocks, inclusive up to 31 days. Missing dates have
no scheduled blocks. Week and month read only IDs, labels, times, durations
and linked task IDs. Search uses literal lowercased substrings across block
labels and next actions, with a scan of the projection for terms shorter than
three characters. Tasks and external Markdown still read their source values
on search so external edits are immediately visible.

## Save receipts in schema 6

The first open of a version 5 database installs `replan_receipts` in one transaction. Earlier layouts upgrade through the same steps. **Back up before upgrading.** An older server such as 1.0.0-rc.2 will reject this database. Use a separate data root for testing and a pre-upgrade backup to roll back.

The receipt key is the date and client submission ID within the current dataset. The value is a digest of the parsed operations, copy mode, reason and optional agent label. Requests without a label retain their original digest. Receipts commit with the day, survive restart and undo, and have no time-based expiry. The day lock covers the lookup and commit. History navigation cannot recreate an undone edit by retrying its ID.

Receipts are local operational data. Replacing the dataset deletes them with the old days. Portable exports retain change logs without these fingerprints. A submission ID already present in an imported or legacy log cannot be replayed automatically. Review the saved plan first.

## Local ownership and transport boundaries

A normal save only needs the local application and its storage root. The
desktop shell can start or reuse the loopback owner. Browser and CLI commands
use the same domain validation, dataset generation and revision preconditions.
The UI caches read models. It must keep an unsaved draft available when a
precondition fails. Derived indexes can be regenerated from a restored plan.

A future backup destination could accept a completed archive as bytes and
return it unchanged for the existing validation and preview. Its availability
must never determine whether a revision can commit. Keep credentials and
delivery acknowledgements outside the portable dataset. A checksum detects
corruption but cannot authenticate who supplied a backup. Plain files contain
sensitive data. This application does not send them anywhere automatically.

A backup represents one snapshot. Concurrent device edits would require
stable operation identities, durable acknowledgements, explicit conflict
handling and a deletion policy. SQLite row IDs, reusable revision letters,
local dataset generations and WebSocket sequence numbers have different
lifetimes and cannot serve as cross-device identities. Keep reconciliation
outside the planning transaction and submit any accepted change through
the ordinary revision API. No replication worker is installed.

## Multi-day receipts in schema 7

Every committed move, repeat or set of task sessions writes one local receipt in the same SQLite transaction as the changed days, their undo entries, search projections and intentions. The preview fingerprint is its ID. It includes the dataset generation and the last group touching each reviewed day. Even after day-level undo restores an identical schedule, an old preview cannot be reused. A session submission ID is single-use within one dataset.

The receipt keeps the date, revision letters and changed blocks for each affected day. Unchanged blocks and skipped dates are omitted. An interrupted or failed write cannot leave a receipt without its changes. The history is independent of the bounded undo stack and lasts until dataset replacement. Portable exports preserve the schedules and logged labels but exclude these local recovery records.

## Session proposals in schema 8

`session_proposals` stores the [proposal inbox](session-proposals.md), including
task snapshots, requested times and decisions. Approval commits the decision,
selected sessions and group receipt together. Dataset replacement clears the
inbox. Portable exports and recovery bundles omit it.

Opening an older database upgrades it in place. Use the old version to
[back up before upgrading](storage-portability.md) and test against a separate
data directory. RC2 cannot open the upgraded database.
