# Week, templates and reflection

Open Week to see Monday through Sunday for the selected date. Totals sum the duration of saved, non-cancelled blocks. Overlaps count both intentions. Missing days suppress the total until they load. Select a date to edit it in Planner. Historical schedules stay read-only.

Open Commands in the header or press Ctrl+K or ⌘+K outside dialogs. Filter with the keyboard, move with arrows, Enter to choose and Escape to return. You can open a new block or backlog entry, plan tomorrow, compare revisions or start a reflection.

In Plan actions, open the template dialog. Choose a saved source date, give its schedule a name and save. These templates stay in this browser profile or desktop webview for the current dataset. They are outside portable backups. Delete them in the same dialog. Apply on an empty editable date. Review the grouped draft and explicitly save or undo it. Outcomes, links and cancelled blocks stay behind.

Open Daily reflection in Notes to add individual Markdown prompts. Adding a prompt edits the normal conflict-protected autosaved note. Carrying work forward opens a new block form for today or tomorrow. It does not change the original block or mark any work incomplete.

## Seven-day planning patterns

Expand Planning patterns in Review to compare the seven days ending on the selected date. This is opt-in and uses saved planning data and voluntary duration reports. The view sums final scheduled minutes by project and block type. It compares block IDs in the first and final saved revisions to describe moves and removals. A scheduled focus period is only planned time.

Enter a possible estimate. With at least three reported durations of that type, the preview multiplies it by the median ratio of reported to planned minutes. It includes explicit zeroes and ignores missing reports. This describes recent entries without changing planner defaults. Use the buffer experiment link to preview a question in Notes, then choose whether to add it.

## Compare a task with project history

Choose an estimated task in Week or Month. Open **Compare project history**.
A task without a project offers **Compare work without a project** and uses
only other blocks without a project. No comparison runs until you ask for it.

For a more useful comparison, open **Review** on a past day and choose **Record
outcome**. Put work time in **Actual minutes**. Record any time spent on
interruptions separately in **Interruption minutes**. Enter 0 for no
interruptions, or leave the field blank if you do not know. Recording
completion is optional.

DeepBlock checks the last saved revision of each of the previous 28 days.
It skips breaks, cancelled blocks and blocks with no planned duration.
It uses only the selected project's reports or only unassigned work.
It never uses recordings or sends data to an external service.

| Option                                | Minutes used for each block                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| Completed work                        | Actual minutes for completed blocks                                              |
| Completed work + interruptions        | Actual and interruption minutes added for each completed block with both entries |
| All reported work, even if unfinished | Actual minutes regardless of completion                                          |

A completion report overrides the block's done status. Each option requires
at least three reports spanning two days. Explicit zeroes count. Missing
reports stay unknown. The options can use different blocks, so a difference
between previews does not measure the effect of interruptions.

For each option, DeepBlock divides each report's minutes by the block's
planned duration. It multiplies your estimate by the median of those ratios.
For example, if you usually spend 45 minutes on a 30-minute block and report
another 15 minutes of interruptions, a 40-minute estimate previews as 60
minutes of work or 80 minutes with interruptions.

Previews round to five minutes and skip unchanged values or results outside
15–1440 minutes. Session limits and existing commitments still apply. Try
a suggestion, switch options or close the comparison to use your original
estimate. No estimate, draft or plan is written by the comparison. Choose
a slot to open the ordinary planner and explicitly apply and save any changes.
