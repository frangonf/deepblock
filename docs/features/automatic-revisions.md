# Revision strategies

A strategy decides when a **single** block change through the CLI or API adds a revision. The browser, desktop and terminal planners save a whole draft as one revision and ignore the strategy. To choose one, read [why DeepBlock keeps revisions](../explanation/revisions.md#choosing-a-strategy-for-single-edits).

## Strategies

| `strategy`         | A change to an existing block                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `manual` (default) | Updates the current revision. You add revisions with `deepb revise`                           |
| `timed`            | Adds a revision when the block is older than `grace_minutes`. Before that it updates in place |
| `every_change`     | Always adds a revision                                                                        |
| `never`            | Updates in place. A comparison has nothing to compare, but the change log keeps each edit     |

Every strategy writes the change log. A block with an unreadable creation time counts as older than the grace period.

## Settings

| Key in `config.toml`                  | API field                    | Values                                     | Default  |
| ------------------------------------- | ---------------------------- | ------------------------------------------ | -------- |
| `[client.revision] strategy`          | `revision_strategy`          | `manual`, `timed`, `every_change`, `never` | `manual` |
| `[client.revision] grace_minutes`     | `revision_grace_minutes`     | Minutes, used by `timed`                   | `5`      |
| `[client] default_revision_copy_mode` | `default_revision_copy_mode` | `all`, `from_now`, `empty`                 | `all`    |

Change them in **Settings → Planning defaults** or [through the API](../configuration.md#settings-api). There are no environment variables for them.

The copy mode decides which blocks a manual revision starts with. The planner’s **Carry forward** menu and `deepb revise` use the saved default. Choose another mode in the menu or pass `--copy-mode` to override it once. `from_now` keeps blocks that start at the current time or later.

`POST /plan/revise` uses an explicit `copy_mode` first, then the legacy `copy_future_blocks` flag (`true` means `all`, `false` means `from_now`), then the saved default. Saving a planner draft still applies its edits to the full day.

## What adds a revision

| Operation            | Endpoint                                | New revision                                        |
| -------------------- | --------------------------------------- | --------------------------------------------------- |
| Add a block          | `POST /blocks`                          | No                                                  |
| Update a block       | `PATCH /blocks/{id}`                    | By strategy                                         |
| Delete a block       | `DELETE /blocks/{id}`                   | By strategy                                         |
| Swap with a neighbor | `PATCH /blocks/{id}/move`               | By strategy                                         |
| Change the start     | `PATCH /blocks/{id}/reposition`         | By strategy                                         |
| Add or remove a file | `POST`, `DELETE /blocks/{id}/artifacts` | No                                                  |
| Record an outcome    | `PATCH /blocks/{id}/outcome`            | No                                                  |
| Revise manually      | `POST /plan/revise`                     | Always                                              |
| Save a draft         | `POST /plan/replan`                     | One, or it fills an untouched A                     |
| Restore a revision   | `POST /plan/restore-revision`           | One                                                 |
| Move or repeat       | `POST /plan/schedule`                   | One on each changed day, or it fills an untouched A |
| Apply weekly moves   | `POST /plan/week`                       | One on each changed day, or it fills an untouched A |
| Save task sessions   | `POST /plan/sessions`                   | One on each changed day, or it fills an untouched A |
| Approve a proposal   | `POST /plan/proposals/{id}/approve`     | One on each changed day, or it fills an untouched A |
| Undo a group         | `POST /plan/transactions/{id}/undo`     | One on each changed day, or it fills an untouched A |

Block and replan routes accept `?date=YYYY-MM-DD` and default to today. Outcomes reject future dates and cancelled blocks.

For grouped changes, only a commit or approval changes the schedule. Previews and inbox submissions add no revisions. Each group has a [transaction receipt](../how-to/reuse-planned-work.md#check-a-multi-day-save). A group undo records a new change across the affected days.

## Automatic reasons

| Change           | Reason                                                             |
| ---------------- | ------------------------------------------------------------------ |
| Delete           | `Auto: deleted 'Code review'`                                      |
| Swap             | `Auto: moved 'Code review' down`                                   |
| Change the start | `Auto: repositioned 'Standup' 09:00 -> 09:30`                      |
| Update           | `Auto: updated 'Lunch' (time 12:30 -> 13:00, duration 60m -> 45m)` |
| Update a label   | `Auto: updated 'Lunch' (label 'Lunch' -> 'Late lunch')`            |
| Update a status  | `Auto: updated 'Late lunch' (status proposed -> confirmed)`        |

They are written in Spanish when the client asks for it. A draft saved in the app without a reason keeps `Initial plan` on A, and later ones get `Replanned from A`. The API stores no reason unless you send one.

## Batch replan

`POST /plan/replan` applies a list of operations as one revision, or none if any of them fails. A day whose only revision is an empty, untouched A gets its first plan in A.

```json
{
  "reason": "Replanned from calendar draft",
  "copy_mode": "all",
  "operations": [
    {
      "op": "create",
      "block_id": "draft-1",
      "label": "Deep Work",
      "start": "09:00",
      "duration": 90,
      "type": "focus"
    },
    { "op": "update", "block_id": "draft-1", "status": "confirmed" },
    { "op": "delete", "block_id": "abc12345" }
  ]
}
```

- A `block_id` on `create` is a temporary name for later operations in the batch. The server assigns the real one.
- An omitted field stays unchanged. An explicit `null` clears a nullable field.
- Times use `HH:MM` with leading zeros. Only a schedule change displaces other blocks.
- Send `base_revision` to refuse a stale draft and `submission_id` to recognize a save whose reply was lost. See [optimistic drafts](../storage-and-request-safety.md#optimistic-drafts).

## Comparing revisions

```bash
deepb compare                      # first revision with blocks against the latest
deepb compare --base A --compare D
deepb compare --json
```

`GET /plan/compare?base=A&compare=D` returns the same data. Each entry in `added`, `removed` and `modified` names a block and its details. Modified blocks include before and after values for each changed field, including next actions, artifact paths, attachments, metadata and activity records. Completion and interruption reports appear separately from metadata as `completed` and `interruption_minutes`.

```json
{
  "base_revision": "A",
  "compare_revision": "B",
  "added": [],
  "removed": [],
  "modified": [
    {
      "block_id": "f16b5f42",
      "label": "Lunch",
      "change_type": "modified",
      "details": {
        "start": { "before": "12:30", "after": "13:00" },
        "duration": { "before": 60, "after": 45 }
      }
    }
  ],
  "change_log": [],
  "summary": "0 added, 0 removed, 1 modified"
}
```

The change log in a real response lists every edit of the day. If all revisions are empty, the comparison starts from the first.
