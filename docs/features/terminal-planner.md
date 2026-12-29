# Terminal planning with deepb

Run `deepb tui` on the machine that owns the data. Use a terminal on that machine or an interactive SSH session with a pseudo-terminal. The TUI shares server discovery, HTTP requests, optimistic checks and SQLite storage with the other clients. No terminal service, account or watcher is required.

From a checkout, start a local server with `DEEPBLOCK_DEV_LOCAL=1 mise run dev:server` if one is not already running. In another terminal run the CLI through Cargo.

```bash
mise exec -- cargo run --locked -p deepblock-cli -- tui
```

With a built CLI, use `deepb tui --date 2099-03-15` to choose a day. Set `DEEPBLOCK_LANGUAGE=es` for Spanish prompts. Command names, type names and hotkeys stay the same.

## Plan a day

Press **a** to add a block. The editor suggests a start time, minutes and type. Type the label, or press **Ctrl+U** to replace the entire line with something like `09:00 45 focus Design review`. The available types are `focus`, `shallow`, `urgent` and `break`. Press **Enter** to stage the change. Press **Esc** to cancel typing.

| Keys                  | Action                                                                           |
| --------------------- | -------------------------------------------------------------------------------- |
| ↑ ↓ or j k, Home, End | Select a block and keep it visible                                               |
| a, e, d               | Add, edit or remove a block in the draft                                         |
| J, K                  | Move the selection 15 minutes later or earlier                                   |
| +, -                  | Lengthen or shorten the selection by 15 minutes                                  |
| >                     | Delay the selected and subsequent flexible blocks by 15 minutes in one undo step |
| u, U                  | Undo or redo a draft action                                                      |
| ← →                   | Browse saved revisions and return to the working draft                           |
| s                     | Save the entire draft in one batch                                               |
| r                     | Reload from the server, confirming before discarding a draft                     |
| [ ], t                | Go to the previous day, next day or today                                        |
| q or Esc              | Exit, confirming before discarding a draft                                       |

At 80 × 24 the agenda scrolls with the selection. Wider terminals show the preceding revision on the left when one exists. Time bars run from midnight to midnight with a marker every six hours. **◆** marks protected time. Moves and resizes preview displacement and reject changes to protected times. Removing a block is explicit. Past days and previous revisions are read-only.

The first save fills an untouched revision A. Subsequent saves append a revision. The terminal keeps the base snapshot and dataset generation from the loaded day. A stale base or dataset leaves the draft visible. Compare it with the saved plan in another client before deciding whether to reload. A lost acknowledgement can mean the server committed the edit. Check `deepb list` before retrying. After each staged edit the terminal atomically replaces a private recovery file under `$XDG_STATE_HOME/deepblock/terminal-drafts` (default `~/.local/state/deepblock/terminal-drafts`). Reopen the day on the same dataset to resume after interruption. A changed base or omitted tracker evidence makes the recovered draft read-only. Compare with the saved plan using the arrow keys. Confirm reload or quit to discard. A successful save also removes the file. Text still in the open editor and undone edits are outside the checkpoint.

Only one terminal can own the recovery file for a given day. When a lock or write fails, editing continues with a warning and the latest edits may only exist in memory. Desktop and terminal recovery copies stay local to their respective clients and are excluded from portable archives.

## Script a revision

The existing `list`, `add`, `edit`, `delete`, `move`, `reposition`, `artifact`, `compare` and `review` commands accept `--date YYYY-MM-DD`. Scheduling edits are for today and future dates. Use `outcome --date` to add voluntary feedback to an earlier day. The standalone `revise`, saved-history `undo` and `redo`, and ActivityWatch `check` commands still operate on today.

Use `deepb outcome BLOCK_ID --date YYYY-MM-DD --actual-duration 45 --interruption-minutes 15 --completed true` to report 45 minutes of work and 15 minutes of interruptions. Omit unknown fields. Use `--interruption-minutes 0` for no interruptions or `--clear-interruption-minutes` to remove a report.

`deepb replan` reads one [ReplanRequest](../openapi.json) from standard input. It previews by default. Add `--apply` to commit. A local block ID can refer to a newly created block later in the same request. The server assigns persistent IDs and timestamps on save.

```bash
printf '%s\n' '{"operations":[{"op":"create","block_id":"draft","label":"Read","type":"focus","start":"09:00","duration":30},{"op":"update","block_id":"draft","duration":45}]}' | deepb --json replan --date 2099-03-15
```

For separate preview and apply commands, include the same `base_revision` object from the last element of `deepb --json list --date YYYY-MM-DD`'s `revisions` array in both requests. If omitted, each invocation reads its own current base. Like other explicit CLI edits, a scripted batch can change protected blocks. Inspect the preview before applying it.

`deepb restore-revision A --date YYYY-MM-DD` previews restoring a saved schedule. Use `--block ID` to limit the preview to a single block, repeating that option for additional IDs. An ID that only exists in the current revision selects its removal. Omit the option for a full restore. Use `--apply` to append the restored schedule. Each invocation resolves the requested source and active snapshots from the server. Existing evidence and fixed commitments follow the browser's [restore rules](planner-grid-ux.md#restore-an-earlier-schedule).

## Review a batch and keep its receipt

Check the `deepb --json status` capabilities list before planning. The optional receipt flow requires a backend that advertises `replan_receipts` in `GET /storage/status`. Tagged RC2 lacks this capability. Back up before upgrading and use a separate data directory for development. This server upgrades the planning database to schema 8. RC2 cannot reopen it. A version string alone does not distinguish these builds.

This example prepares an edit for a future date. The CLI generates a submission ID if you omit it, pins the current dataset and fills in the full base revision if needed. If you have already read the plan, pass its active revision as `base_revision` to detect edits since that read. The optional `agent` field is a [self-reported label](openapi-contract.md#agent-attribution) and requires the `agent_attribution` capability.

```sh
review=$(mktemp)
printf '%s\n' '{"agent":"planning-helper","operations":[{"op":"create","label":"Read","type":"focus","start":"09:00","duration":30}]}' |
  deepb --json replan --receipt --date 2099-03-15 > "$review"
jq '.preview.revisions[-1].blocks' "$review"
```

Check the whole schedule, including overlaps and changes to other commitments. The review file contains private plan history. Keep it private and unchanged. Its fingerprint detects accidental changes to the request, date or dataset. Anyone with local CLI access can submit another batch.

To save the reviewed edit, pass back the complete file.

```sh
deepb --json replan --receipt --apply < "$review"
deepb --json audit --date 2099-03-15 --agent planning-helper
```

A successful save returns `date`, `generation`, `submission_id`, `replayed` and the current `plan`. If the response is lost, resend the same file against the same dataset while the date is still today or later. Once the date has passed, inspect the saved plan and audit log. A replay returns `replayed: true` without appending another revision. Never generate a fresh submission ID to resolve an uncertain result. On a conflict, check the saved plan first. Use `audit --submission-id ID` to filter operation history by daily or multi-day submission ID. Undo, restore and dataset replacement can affect visible history. Delete the temporary file when the outcome is known.

With `--json`, CLI failures exit nonzero and report a JSON object on stderr. Read `error.code` and, when available, `error.status` and `error.detail_code`. The human-readable `error.detail` may be translated. A conflict with `draft_conflict` requires a fresh review. For `dataset_changed`, first verify which dataset is active. A transport error alone cannot tell you whether the write committed. Existing `replan` scripts without `--receipt` still read a raw batch and return a plan.

## Schedule across dates

Use [`capacity` and `sessions`](../how-to/plan-sessions-cli.md) to review and save a task across dates. To send a suggestion for human review, use [`proposals submit`](session-proposals.md#command-line) instead of applying the sessions.

For a lost session save reply, [look up the transaction](../how-to/reuse-planned-work.md#check-a-multi-day-save) with `deepb --json transactions show FINGERPRINT` using the session preview's fingerprint. If you have only the submission ID, use `deepb --json transactions list --submission-id ID`. A daily replan preview's fingerprint is local to the CLI and cannot identify a multi-day transaction.

## Validation

`mise exec -- cargo test --locked -p deepblock-cli` covers the model, English and Spanish terminal rendering, narrow and wide layouts, a replaced dataset, scripted previews and real HTTP saves. On Unix a pseudo-terminal test drives the executable, races an external edit, checks the unsaved draft prompt and verifies terminal mode restoration. For manual acceptance, repeat the keyboard workflow over SSH, resize while scrolling, interrupt the session and verify shell echo.
