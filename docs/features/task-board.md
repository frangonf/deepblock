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

## Behavior

- **Repeat on** opens a proposal for the same task on the later date. It never schedules a series in the background.
- Deleting a task leaves its blocks and earlier revisions in place. Removing a block leaves the task.
- After you mark a linked block done and save, the task offers **Complete linked task**.
- **Quick capture** adds a task without leaving the day. See [shared UI](../shared-ui-runtime.md#quick-capture). In a terminal use `deepb backlog add "Label"`.

To spread a large estimate over several days, [preview sessions](../how-to/preview-calendar-events.md#spread-a-large-task-over-several-days). Ideas for a fuller board are in a separate [proposal](../project-analysis/proposals/task-board.md).
