# OpenAPI contract for local clients

The [OpenAPI 3.1 document](../openapi.json) covers the five operations in the table below. The [additional planning routes](#additional-planning-routes) have separate, hand-written guidance. The router and exporter share path constants. Test-only Schemars derives use the Serde models. The exporter adds HTTP responses and handler validation rules. No schema endpoint is exposed.

## Regeneration

```sh
DEEPBLOCK_EXPORT_API=1 mise exec -- cargo test --locked -p deepblock-server --lib openapi_contract
mise exec -- pnpm -C scripts/openapi run generate
mise exec -- cargo test --locked -p deepblock-server --test contract
```

The generator has a separate TypeScript 5 peer in its tooling workspace. The UI imports declarations only and keeps its existing TypeScript version, browser and Tauri transports, dataset checks and refresh handling. The CLI shares Rust models. WebSocket /ws/events remains a separate refresh channel.

| Operation                           | What the contract must describe                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GET /storage/status`               | Dataset generation, storage availability and optional server capabilities                             |
| `GET /plan/{date}`                  | Date format, active revision, saved history, and block fields                                         |
| `POST /plan/replan?date=YYYY-MM-DD` | Ordered draft operations, batch-local block IDs, optional reason and copy mode, and the returned plan |
| `GET /config` and `PATCH /config`   | Settings read and partial update, accepted fields, and validation errors                              |

CI compares the generated Rust schema and TypeScript declarations with the tracked files. The router test exercises the examples and rejected saves. Review generated diffs for compatibility before changing field names, required fields or error behavior.

## Save and recovery behavior

- Write requests in this scope carry `X-DeepBlock-Dataset-Generation`. Missing generations return HTTP 428. Stale generations return HTTP 409 and require the client to refresh its storage context before the user attempts another save.
- Draft clients submit the complete active revision snapshot as `base_revision`. The existing wire field is optional for compatibility. A mismatched snapshot on a new save returns HTTP 409 and leaves the draft unsaved. Keep the user's edits available for review.
- Send the same `submission_id` for retries on one date. The server verifies the ordered edits, reason, copy mode and agent label before applying a stale-base check. A verified retry returns the latest plan and `X-DeepBlock-Replayed: true`. Changed edits, undone submissions and unverifiable IDs return HTTP 409.
- A successful batch saves all operations together. It fills the untouched initial revision A or appends one revision on subsequent saves. A failed batch leaves the plan and history unchanged.
- When adding patch endpoints to the contract, document omitted fields and explicit `null` wherever they have distinct meanings.

## Agent attribution

Check the `capabilities` array from `GET /storage/status` before relying on optional behavior. `replan_receipts` signals support for retrying the same daily submission. `agent_attribution` signals support for recording who a client says made a change. `session_proposals` enables the [session inbox](session-proposals.md#http-operations). Treat absent capabilities as unsupported and ignore unfamiliar names. An older backend may silently ignore a new request field.

An optional `agent` label on a replan request identifies the caller in `change_log[].details.agent` for every operation in the batch. Start with an ASCII letter or digit and use up to 64 ASCII letters, digits, dots, underscores or hyphens. Include at least one operation. Keep the label unchanged on retries, even when reusing an existing save ID after a restart.

The same label can be supplied on the proposal for `POST /plan/sessions`. It must match between preview and commit. Each selected day records the new block, label and `details.session_submission_id`. These IDs are separate from daily replan receipts.

Labels are self-reported and grant no access. They remain in the plan's change history and portable exports. Keep secrets out of labels. Undo and dataset replacement can change which entries are visible.

See [storage and request safety](../storage-and-request-safety.md) for the current rules and [settings](../configuration.md#settings-api) for a local write example.

## Additional planning routes

These operations sit outside the generated OpenAPI document. Send the original `X-DeepBlock-Dataset-Generation` on all planning writes, including POST previews.

### Review work and capacity

- `GET /review/estimate?minutes=N&project=ID` compares 1–1440 proposed minutes with the previous 28 days of [voluntary reports](week-and-reflection.md#compare-a-task-with-project-history). Omit `project` for unassigned work. The top-level statistics cover all reported work. The response also summarizes the `finished` and `with_interruptions` samples separately.
- `GET /plan/task-progress?task_id=ID` returns the task's [linked sessions](task-board.md#check-progress-across-dates) from active revisions across all dates, excluding cancelled blocks, plus a `fingerprint` of that evidence.
- `GET /plan/deadline-progress?through=YYYY-MM-DD` maps each open task due by that date to its linked sessions. Even sessions after the cutoff are included. The client calculates the [capacity forecast](task-board.md#check-capacity-before-committing-to-a-deadline).

### Save reviewed changes

For `POST /plan/week`, `POST /plan/sessions` and [`POST /plan/schedule`](../storage-and-request-safety.md#schedules-across-several-days), send `{"mode":"preview","proposal":…}` first. Review the result, then send the unchanged `proposal` with `"mode":"commit"` and the returned `fingerprint` at the top level.

- **Weekly moves.** Read `GET /plan/week?first=YYYY-MM-DD` starting on Monday. Send `first`, the returned `base` and 1–256 `moves` in the proposal. Each move contains the saved block's `key` and its new `date` and `start` within the week. Only flexible blocks can move. Both starts must be in the future. The server rechecks all seven dates. See [weekly alternatives](../how-to/reuse-planned-work.md#compare-two-versions-of-a-week).
- **Task sessions.** Use the [CLI session input](../how-to/plan-sessions-cli.md#review-and-save-the-selected-sessions) as the proposal. HTTP clients can also copy the task progress response's `fingerprint` into `proposal.progress_fingerprint` to recheck linked sessions across all dates. Every session must start in the future, in the preview and again when saving. An elapsed start returns HTTP 400. The preview returns a transaction `fingerprint` and a `block_ids` map keyed by date. To request a human decision, send the proposal directly to the [inbox](session-proposals.md#http-operations) with an agent label.

After a lost commit reply, look up `GET /plan/transactions/{id}` using the preview's `fingerprint` as the ID. For sessions, `GET /plan/transactions?submission_id=ID` also finds the receipt. A matching receipt proves the original commit. Check `reversed_by` and the current plans for later changes. A missing receipt is inconclusive. See [transaction lookup](../how-to/reuse-planned-work.md#check-a-multi-day-save) and [group undo](../how-to/reuse-planned-work.md#undo-a-multi-day-change).
