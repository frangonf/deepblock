# Schedule a task across days with deepb

Use the [Rust CLI](../features/terminal-planner.md) on the machine running DeepBlock. These examples use `jq` and `uuidgen`. Keep the same server and dataset throughout. Replace the sample dates and task ID with your own.

## Choose a task and set an estimate

Read the saved projects, goals and tasks.

```sh
deepb --json catalog
deepb --json backlog list
```

Choose the task by ID. The following command **saves** a 90-minute estimate and returns the updated task list.

```sh
task_id='replace-with-task-id'
deepb --json backlog list |
  jq -e --arg id "$task_id" '.[] | select(.id == $id) | {base: ., details: {estimate: 90}}' |
  deepb --json backlog details
```

Pass the complete task as `base`. Only fields supplied in `details` change. Use `after` for the ID of a prerequisite task, `project_id` for an existing project, or `null` to clear either link. You can also set `deadline`, `priority`, `waiting`, `repeat_days` and `steps`. A new `steps` array replaces the whole checklist. See [task details](../features/task-board.md#task-details). If the task changed since you read it, inspect the new version before resubmitting.

## Find free time

```sh
deepb --json capacity --date 2099-03-26 --through 2099-03-28 --from 09:00 --until 17:00
```

The inclusive range can span up to 31 days. With no flags you get today from 09:00 to 17:00. Use `--until 24:00` to include the rest of the day. Each entry in `days` gives free `minutes` and `gaps` with a start and duration. `scheduled_by_task` counts minutes already linked to each task across those entire dates, including time outside the requested hours.

The calculation uses saved blocks and ignores cancelled blocks. Check elapsed time, drafts and external calendars yourself. A free interval does not reserve a slot.

## Review and save the selected sessions

Choose up to one slot per day. Every start must still be in the future, both when you preview and when you save. Each session must meet the configured duration limits and last at least 15 minutes. Include the whole range you reviewed and a fresh `submission_id`. The task needs an estimate, cannot be waiting or done, and must have completed prerequisites. The optional `agent` label records who proposed the work in the change log. It is self-reported.

```sh
review=$(deepb --json backlog list |
  jq -e --arg id "$task_id" --arg request "$(uuidgen)" '
    .[] | select(.id == $id) |
    {first: "2099-03-26", last: "2099-03-28", task: .,
     submission_id: $request, agent: "team.cli", sessions: [
       {date: "2099-03-26", start: "09:00", duration: 30},
       {date: "2099-03-28", start: "14:00", duration: 60}
     ]}' |
  deepb --json sessions)
printf '%s\n' "$review" | jq .
```

Preview writes nothing. Check the task and every selected date, time and duration. The CLI uses the durations you provide, even if they exceed the remaining estimate. To change the selection, preview a new proposal. Once satisfied, submit the entire preview unchanged.

```sh
printf '%s\n' "$review" | deepb --json sessions --apply
```

The server commits all selected dates together. A different dataset, stale task, changed plan anywhere in the range or conflicting time prevents the save. Read the updated plans and review again.

If the response is lost, [look up the transaction](reuse-planned-work.md#check-a-multi-day-save) on the same dataset before submitting anything else.

```sh
fingerprint=$(printf '%s\n' "$review" | jq -er '.fingerprint')
deepb --json transactions show "$fingerprint"
```

A matching receipt proves that the sessions were saved together. Check `reversed_by` for a later group undo. If the receipt is missing, the save may still be in flight.

To verify the current schedule, check each date with `deepb --json list --date YYYY-MM-DD`. Match the latest revision's block ID and `metadata.backlog_task_id` against the preview's `block_ids` and `proposal.task.id`. For labelled sessions, `deepb --json audit --date YYYY-MM-DD --agent team.cli` also shows the change. Verify the result before proposing more sessions.

## Add a project and goal

To extend the catalog, keep its complete current value in `base`, then edit the copy in `catalog`. Existing IDs must remain. Project ownership can be `personal`, `employer` or `client`.

```sh
edit=$(deepb --json catalog |
  jq --arg p "$(uuidgen)" --arg g "$(uuidgen)" '
    {base: ., catalog: .}
    | .catalog.projects += [{id: $p, name: "Research", ownership: "personal"}]
    | .catalog.goals += [{id: $g, label: "Publish"}]')
printf '%s\n' "$edit" | jq .
```

After reviewing, save the updated catalog. A stale base is rejected.

```sh
printf '%s\n' "$edit" | deepb --json catalog --apply
```
