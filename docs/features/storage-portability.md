# Storage migration and recovery

Structured storage is `data_root/planning.sqlite3`. First startup validates and
imports existing planning/history, backlog and mode files into a temporary
database, verifies preservation, then activates it. Original files are retained.
After activation, editing old JSON does not change the app. A failed migration
does not publish SQLite; correct the reported legacy input and restart.
Do not remove the database to revert: that would expose stale pre-migration data.

Use **Settings → Data** for live ZIP export, previewed replacement and recovery.
See [Data management UI](data-management-ui.md) for contents, confirmation,
client generation checks and failure recovery.

Stop the server or desktop app before using the offline CLI. **Back up with
the old CLI before upgrading.** Running export or backup with the new CLI
opens the source database and upgrades it in place to schema 8. RC2 cannot
reopen the upgraded database.

```sh
deepb storage export /absolute/path/plan-export.zip
deepb storage export-text /absolute/path/plain-folder
deepb storage import /absolute/path/plain-folder /absolute/path/another-installation
deepb storage backup /absolute/path/new-backup-directory
deepb storage import /absolute/path/plan-export.zip /absolute/path/zip-installation
deepb storage restore /absolute/path/new-backup-directory /absolute/path/new-installation
```

The plain folder and ZIP share the same versioned, checksummed text entries.
Open daily schedules and their revision history in `plans/YYYY-MM-DD.json`,
undo and redo stacks in `undo/` and `redo/`, Markdown in `notes/`,
ordered intent pages in `intents/`, the remaining
resources in `planning.json` and settings in `configuration/config.toml`.
These files contain private data in clear text. Keep the original unchanged
for restoration. Import rejects altered or extra files and symbolic links.
Each JSON entry may use up to 64 MiB. The total limit is 1 GiB. Keep legacy
single-file JSON for small datasets. Use ZIP for the desktop restore preview.

ZIP export stores Markdown and TOML as separate entries with a checksummed
manifest; `.json` exports retain legacy embedded-note compatibility. Export
includes versioned structured data, retained undo/redo and intent history,
managed daily Markdown notes and existing TOML settings. External artifacts
remain references. Exports exclude runtime files, browser drafts, retry
receipts, multi-day transactions and the [proposal inbox](session-proposals.md).
Existing destinations are refused.

`deepb storage backup` saves both a SQLite snapshot and a portable manifest.
`deepb storage restore` checks the snapshot's integrity and compares its days,
resources and intents with the manifest. It then builds a fresh database from
the manifest. Local receipts, multi-day transaction history and inbox entries
in the snapshot do not carry over. Saved sessions and change logs do.

DeepBlock manages only regular files named `YYYY-MM-DD.md` for valid calendar
dates in the notes directory. Search, migration, export and replacement ignore
other Markdown files such as `README.md`.

Import/restore validate everything and stage a fresh installation containing
`data/deepblock`, `config/deepblock` and `state/deepblock`. Managed note references
are retargeted; external references retain their meaning. Start it explicitly:

```sh
XDG_DATA_HOME=/absolute/path/new-installation/data \
XDG_CONFIG_HOME=/absolute/path/new-installation/config \
XDG_STATE_HOME=/absolute/path/new-installation/state \
DEEPBLOCK_SERVER_PORT=8011 deepblock-server
```

Target clients explicitly at `http://127.0.0.1:8011`; separate XDG roots alone do
not prevent discovery of an existing backend. Offline restoration never automatically
replaces your existing installation. The GUI offers explicit current-dataset
replacement after preview and confirmation, retaining local settings.

## Validation scope

`storage_portability.rs` verifies legacy separate history, arbitrary nested
metadata, original retention, canonical authority, reported zero, managed notes,
restart, backup/restore, invalid input, future versions and offline ownership.
`review_regressions.rs` injects a SQLite transaction failure and checks plan,
history and redo preservation. Post-migration save measurements are recorded in the
[module evidence](advanced-module-contracts.md#measured-budgets-and-evidence).
Native installation/older-version upgrade checks require matching platform
artifacts and remain distinct from these portable storage tests.
