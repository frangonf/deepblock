# Reuse or move planned work

## Start a day from another day

1. Open an empty day, today or later. Choose **Plan actions → Use a day as a template**.
2. Pick a saved day under **Copy from** and check its schedule. The previous day is selected first.
3. Choose **Apply to draft**, adjust the blocks and save.

The copy has times, labels, types and next actions. Outcomes, task links and cancelled blocks stay behind. To reuse the same day often, [save it as a named template](../features/week-and-reflection.md).

## Copy one block within a day

In List, choose **More actions → Duplicate block**, set the time and apply it.

## Repeat a block on later dates

1. Save or discard the current draft. Choose **Plan actions → Move or repeat a block**.
2. Select the block and **Repeat on future days**. Set the first date, 1–52 occurrences and daily or weekly.
3. Keep the start time, or check **Find the first free slot from this time** and set the latest start you accept.
4. Choose **Preview dates**. Skip a date that has no free slot, or go back and change the times.
5. Choose **Save all changes**. Every date is saved, or none is.

To extend a series, repeat the same block again with more dates. A date that has it already shows **Already added** and is left alone.

## Move a block to another day

Follow the same steps with **Move to another day** and one destination date. Choose a flexible block with no recorded outcome or activity evidence. Completed and cancelled blocks cannot move.

## If the save seems to fail

The dialog checks the destination for a moved block or previews the repeat again to look for matching copies. If the server is unreachable, wait until it returns. Before saving again, [check the transaction](#check-a-multi-day-save) and the affected days. Matching times alone cannot identify a save. See [recover a plan](recover-a-plan.md).

For a move recorded before schema 7, review each affected day separately. You can restore an earlier revision for today or a future date. The [reference](../features/planner-grid-ux.md#move-or-repeat-a-saved-block) lists exactly what is copied.

## Compare two versions of a week

In **Week**, set your hours and open **Compare weekly alternatives**. Start with a saved week. A and B initially show the same times. Move flexible blocks to other days or start times in either column. Both the original and the new start must be in the future. Fixed or completed blocks and blocks with outcomes or activity evidence stay protected.

Editing selects that option for the block. Use the last column to pick A, B or the saved time for each block, or pick one option for the entire week. You can swap two occupied slots by moving both blocks. A conflict in an unused option does not block a valid selection.

Compare time still free inside your hours, the number of open intervals of at least an hour and minutes outside your hours for upcoming blocks. Imported events count as busy while loaded. A conflict with one of those events must be resolved in this view. The server sees saved blocks only.

**Review moves** shows exactly which times will change. **Apply these moves** saves the selected days together as one [reversible move](#undo-a-multi-day-change). If any of the seven days changes after review, check the selection again. A block that changed at its source must be chosen again.

The options belong to the current dataset, tab and week. They survive a reload when session storage is available and expire when you close the tab. They are excluded from exports. Applying clears both options for blocks that moved. **Clear alternatives** removes the drafts without editing saved plans.

## Check a multi-day save

Open **Review → Multi-day changes** on an affected date to see the transaction ID and dates. Weekly moves appear under **Move** and approved proposals under **Task sessions**.

If you saved through the API, use the preview's `fingerprint` as the transaction ID. If you have the session submission ID instead, use the list filter to find its transaction. The commands return JSON.

```sh
deepb --json transactions list --date 2099-01-21
deepb --json transactions list --submission-id "$submission_id"
deepb --json transactions show "$fingerprint"
```

A matching receipt proves that the group committed even if its reply was lost. Subsequent edits may have changed the active plans. A missing receipt is inconclusive while a save is in flight or for work saved before schema 7. Replacing the dataset clears receipts, even when restoring a recovery ZIP. Check the affected days and start a fresh review after replacement.

Local clients can read `GET /plan/transactions` and `GET /plan/transactions/{id}`. Lists are newest first with optional `date` and `submission_id` filters. Use `limit` (1–100, default 25) and the last row's `sequence` as the exclusive `before` cursor. The CLI accepts `--limit` and `--before` too. Only the detail response includes the blocks added and removed on each affected date. Treat these details as private plan data.

## Undo a multi-day change

Open **Review** on an affected date and expand **Multi-day changes**. Find the move, repeat or set of task sessions. Choose **Preview group undo** and check every addition and removal. Resolve any local drafts first. Choose **Undo all shown changes** to append new revisions for all the dates together. Unrelated later edits stay in place.

DeepBlock refuses the whole undo if any affected block has already started, a changed block no longer matches, the original time is occupied or someone edits the plan after preview. If you moved the same block again, undo its moves in reverse order, even if it ended up back in the original slot. Check the latest schedule before trying again. Undoing a single day separately can prevent a group undo. A reversal is recorded as its own transaction and cannot itself be reversed as a group.

In the terminal, use the transaction ID from the previous section. Preview first, then pass back the reviewed file unchanged.

```sh
review=$(mktemp)
deepb --json transactions undo "$fingerprint" --preview > "$review"
cat "$review"
# After reviewing all affected dates
deepb --json transactions undo "$fingerprint" --apply < "$review"
```

For HTTP clients, send `{"mode":"preview"}` to `POST /plan/transactions/{id}/undo`, then send `{"mode":"commit","fingerprint":"…"}` with the returned fingerprint. If the reply is lost, check the original receipt's `reversed_by` against the reversal preview's fingerprint. The review file contains private block data. Remove it once the outcome is known.
