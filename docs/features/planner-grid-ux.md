# Planner reference

This page states how the planner behaves in the browser and desktop app. For steps, see [your first plan](../tutorials/first-plan.md), [change a plan during the day](../how-to/replan-a-day.md), [reuse or move work](../how-to/reuse-planned-work.md) and [recover a plan](../how-to/recover-a-plan.md).

## Views and dates

| View     | Shows                                                                             |
| -------- | --------------------------------------------------------------------------------- |
| Calendar | The timeline. Drag, resize and compare revisions side by side                     |
| List     | One row per block with reordering, duplication and task links                     |
| Fit day  | Live commitments and gaps on one scale, from the earliest start to the latest end |

All views share one draft for the selected date. The address keeps the day (`?date=YYYY-MM-DD`) across Planner, Compare, Review, Reality and Notes. An invalid date falls back to today.

| Day    | What you can do                                                                                          |
| ------ | -------------------------------------------------------------------------------------------------------- |
| Today  | Edit and save. Saved-history undo and redo, standalone revisions and activity audits apply to today only |
| Future | Edit and save                                                                                            |
| Past   | Read the plan and record outcomes. A draft left when the day ended can be reviewed or discarded          |

ActivityWatch always shows today, whatever day is selected.

## Drafts and saving

- Adding, editing, deleting, reordering, dragging and resizing change the draft only. **Apply to draft** closes the block editor.
- **Save revised plan** fills an untouched revision A the first time. Each later save appends one revision. An optional reason and **Discard changes** are under **Draft actions**.
- **Undo edit** reverses the last action with every block it displaced. A new edit or a new saved base clears **Redo edit**.
- The count of unsaved changes counts blocks, not gestures. Putting every block back to its saved value clears it.
- A draft survives a change of view, day or page and a reload in the same tab.
- Editing pauses while a save runs. When only the reply is lost, the planner finds its own save and closes the draft instead of adding the blocks again.
- If the plan was saved elsewhere, apply your edits to the latest plan or discard them. Nothing is merged silently.
- Apply or cancel an open editor before saving. Save returns you to it when it holds text that is not in the draft.

Notifications appear above the save row. Save errors stay beside the save controls of their own day.

## Keyboard

These work in Planner outside text fields and dialogs.

| Keys                         | Action                                                           |
| ---------------------------- | ---------------------------------------------------------------- |
| C                            | Add a block                                                      |
| T, J, K                      | Go to today, the next day or the previous day                    |
| /                            | Jump to a block by label, next action or start time, in Calendar |
| H                            | Show or hide history, in Calendar and List                       |
| R                            | Review changes                                                   |
| Ctrl/Cmd+S                   | Save the draft                                                   |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z | Undo or redo a draft edit                                        |
| Ctrl/Cmd+K                   | Open Commands from any page                                      |
| Ctrl/Cmd+Shift+Space         | Quick capture to Backlog from any page                           |

With a calendar block focused:

| Keys                     | Action                             |
| ------------------------ | ---------------------------------- |
| ↑ ↓, Home, End           | Move to another block              |
| Enter or Space           | Edit it                            |
| Alt+↑, Alt+↓             | Move it by one snapping interval   |
| Alt+Shift+↑, Alt+Shift+↓ | Shorten or lengthen it             |
| Escape                   | Close the editor, or cancel a drag |

## Block editor

- Applying sends only the fields you changed. A status or time saved elsewhere while the editor was open is kept.
- Text you have not applied stays in this tab when you change day, view or page, zoom or reload. It belongs to the day it was typed on and returns with it. Untouched fields show the block as it is now. Closing the tab discards the text.
- If the block was deleted elsewhere, the editor says so and keeps your text.
- If the day ends while a block is open, **Add to today** opens the text as a new block at the next free time and **Discard text** removes it. Until then it counts as unsaved work when you import data.
- **Block details** holds status, rating, artifact path and next action. An invalid entry keeps the editor open with its values.
- Artifact links belong to saved blocks. Save or discard the draft before managing them.

### Quick entry

**Add block** suggests the next gap that fits the default duration, from the current minute today or 09:00 on a future day, within your configured hours. A trailing 24-hour range in the label, such as `Write proposal 9–11` or `Leer 14:15-15:00`, is offered as a time suggestion.

## Moving and resizing

- Dragging previews where the block and any affected blocks will land. Releasing stages the change.
- On touch screens, swipe to scroll. Hold briefly to create or move a block. Hold its lower edge to resize.
- A move or resize shifts overlapping flexible blocks later. It is refused if it would displace fixed time or pass 24:00. A block may end exactly at midnight.
- In List, drop a block before a row to take that row's start time, or below the last row to start when it ends. Dropping beside the block's own row leaves it in place.
- **Up** and **Down** in List swap two neighbors. The pair keeps the time it spans and nothing else moves. Cancelled blocks are skipped. `deepb move` does the same.
- Blocks with equal starts are ordered by label. Cancelled blocks take no time and displace nothing.
- New flexible blocks may share time with other flexible blocks.

## Fixed time and interruptions

Confirmed blocks are fixed by default. Check or clear **Fixed time** to decide for one block. The choice is saved with the revision. A cancelled block can always move. Restoring its status protects its time again.

Fixed time guards the browser and terminal planners, task scheduling and restores. It does not stop an explicit deletion, or an edit through the API or CLI. See [request safety](../storage-and-request-safety.md#optimistic-drafts).

**Replan after an interruption** delays the blocks you select and leaves the rest in place.

## History and comparison

**Show history** places saved revisions beside the current plan, oldest first, with shared hours and zoom. **Earlier revision** and **Current plan** move between columns. The arrow keys scroll and Escape closes it.

**Review changes** steps through the day's versions. Drag the slider or use the arrow keys, Home and End. Previous follows the selection unless you choose an earlier baseline to hold. The two strips show times before and after. Select a block name to trace it. Cancelled blocks stay out of the strips. **View schedule** also lists unchanged blocks.

**Compare** starts with the first revision that has blocks and the latest saved plan. Reading history never changes it.

### Restore an earlier schedule

**Preview restore** compares the current plan with the revision that would be added. **Save as new revision** appends it once and records its source. Earlier versions stay.

- Today and future days only, with no unsaved draft.
- Current fixed commitments cannot be moved, removed or overlapped.
- Blocks in both versions keep their current attachments and outcomes. Blocks that return use the details saved in the chosen version.
- If the plan changes during the preview, start again from the latest version.

### Restore selected changes

**Choose blocks to restore** applies the same rules to the blocks you check. A block that exists only in the current plan can be removed. Unchecked blocks keep their details. A change to time or type clears activity evidence that no longer matches. A selection that would overlap another block is refused. **Preview selection** shows the exact revision before you save it.

## Recover a closed draft

The planner keeps a recovery copy of a staged draft in local storage for this browser profile, dataset and date. Reopening the day offers **Recover draft** and **Delete recovery copy**, newest first.

- Recovering never saves. A changed base needs a conflict review.
- Saving, discarding or undoing the last edit removes the copy. A failed or interrupted save keeps it.
- A storage warning means the latest edits may exist only in the open window.
- Copies are plain text without activity evidence. They are separate from alternatives, [terminal recovery](terminal-planner.md) and exports. Clearing site data removes them.

## Alternatives

**Alternatives** appears beside the view controls after an edit. **Keep a copy** names the current draft. **Use as draft** reopens a copy with its edits, reason and undo steps. Switching needs a copy of the current draft first. Copies stay in this tab for this day and dataset, outside the database and exports. After the saved plan changes, older copies can only be compared.

In Week, [compare two weekly alternatives](../how-to/reuse-planned-work.md#compare-two-versions-of-a-week) to mix moves from A and B across saved days. Review the selected times and apply them as one group.

## Templates and duplicates

A template or duplicate copies time, label, type and next action under new identifiers. Outcomes, task links and activity stay behind. A template needs an empty, editable day and is applied as one undoable edit.

## Move or repeat a saved block

| Rule             | Behavior                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Range            | Move to one date, or 1–52 daily or weekly occurrences in local calendar dates and wall times                                                   |
| Time             | An exact start, or the first free slot up to a latest start. Existing blocks stay in place                                                     |
| Copied by repeat | Label, duration, type, next action, project, goal and time protection                                                                          |
| Left behind      | Attachments, outcomes and task links. A move keeps identity and references                                                                     |
| Cannot move      | Fixed, cancelled or completed blocks and blocks with recorded outcomes or activity evidence                                                    |
| Repeated again   | A date that has the copy shows **Already added** and is skipped                                                                                |
| Save             | Every date is saved together or not at all. A conflict needs a new preview                                                                     |
| Lost reply       | The dialog checks for matching blocks. [Check the receipt](../how-to/reuse-planned-work.md#check-a-multi-day-save) to verify a particular save |

You can edit occurrences independently. Daily undo and restore affect one day. To reverse a saved group across dates, use [group undo](../how-to/reuse-planned-work.md#undo-a-multi-day-change) in Review before changing individual days. The [storage page](../storage-and-request-safety.md#schedules-across-several-days) describes `POST /plan/schedule`.

## Tasks, outcomes and notes

- A task scheduled from [Backlog](task-board.md) becomes a draft block that links back to it. Completing the task is a separate choice.
- **Record outcome** in Review saves optional work and interruption minutes (0–1440 each), focus (1–5) and completion for today or a past day. Recording an outcome leaves the schedule and revision count unchanged. [Personal estimates](week-and-reflection.md#compare-a-task-with-project-history) can include reported interruptions separately. A done status alone counts as neither time nor focus evidence.
- Notes save after a 750 ms pause and when you leave the day or page. The cursor stays in place. Failed text stays in the tab with **Retry save**, and the browser warns before closing. Notes never add a revision.

## Display

- The grid follows your configured hours, scale, snapping interval and 12 or 24-hour format. See [configuration](../configuration.md#clientdisplay). Zoom lasts for the current Planner session.
- Short blocks show a label and time. Taller blocks add the range, type, status and next action. The accessible label always has everything.
- Changed blocks have a dashed edge and an “unsaved” label.
- The day summary follows the draft. It leaves cancelled blocks out and counts completed ones separately.
- **Focus** shows current and upcoming blocks in today's plan. **Reflect** hides the summary. Reminders are independent of both.
- Desktop windows can shrink to 480 × 480 logical pixels.
