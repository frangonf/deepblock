# Task board reference

**Backlog** holds work without a time. Scheduling a task opens a draft block that refers to it. Nothing is scheduled until you save the plan.

## Lanes

| Lane                 | What puts a task there                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------- |
| To do                | A new or reopened task                                                                   |
| Planned for this day | A task to do with a saved block that is not cancelled on the selected date               |
| Waiting              | The **Waiting** box is checked, or the task it depends on is unfinished                  |
| In progress          | You started it                                                                           |
| Done                 | You completed it. A finished block, elapsed time or recording never completes it for you |

Planned and Waiting appear only when they hold a task. Higher priority comes first. When projects exist, you can filter by project.

## Task details

| Field               | Accepted values                                                                       |
| ------------------- | ------------------------------------------------------------------------------------- |
| Estimate in minutes | 1–1440. May exceed the length of a single block                                       |
| Priority            | 0–3                                                                                   |
| Deadline            | A date                                                                                |
| Project             | An existing [project](explicit-intentions.md)                                         |
| Depends on          | One other task. Circular chains are refused. Deleting that task clears the dependency |
| Repeat every N days | 1–365, counted from the selected date                                                 |
| Steps               | Up to 100 short labels                                                                |

An edit sends the version it started from. If the task changed elsewhere, the save is refused.

## Check progress across dates

Select an estimated task in Week or Month. If it has saved sessions, **Task progress across all dates** lists the current non-cancelled blocks linked to its ID, including sessions outside the displayed period. Open **Review linked sessions** to check each date.

**Reported time** sums only durations you entered. An explicit zero counts as a report. A finished block without minutes still has an unknown duration. **Still scheduled** counts future sessions without a duration or completion report. A session in its scheduled time appears separately in the list. Its clock time does not establish that work occurred.

Once a session starts or has a report, check **Remaining effort in minutes**. The suggestion subtracts only reported minutes from your estimate. Include work already scheduled when you enter your answer. Choose **Confirm remaining effort** to subtract the upcoming commitments and see the shortfall. This calculation stays in the current planning view. It never completes the task, changes the original estimate or writes a plan.

## Behavior

- **Repeat on** opens a proposal for the same task on the later date. It never schedules a series in the background.
- Deleting a task leaves its blocks and earlier revisions in place. Removing a block leaves the task.
- After you mark a linked block done and save, the task offers **Complete linked task**.
- **Quick capture** adds a task without leaving the day. See [shared UI](../shared-ui-runtime.md#quick-capture). In a terminal use `deepb backlog add "Label"`.

To spread a large estimate over several days, [preview sessions](../how-to/preview-calendar-events.md#spread-a-large-task-over-several-days). Ideas for a fuller board are in a separate [proposal](../project-analysis/proposals/task-board.md).
