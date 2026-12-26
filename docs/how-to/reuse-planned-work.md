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

Follow the same steps with **Move to another day** and one destination date. Blocks with fixed time or a recorded outcome, and cancelled blocks, cannot move.

## If the save seems to fail

The dialog checks whether the change went through and says so. If the server cannot be reached, wait until it is back. Preview a repeat again, or open the destination day to look for a moved block. See [recover a plan](recover-a-plan.md).

To undo a move, change both days. Undo and restore work on one day at a time. The [reference](../features/planner-grid-ux.md#move-or-repeat-a-saved-block) lists exactly what is copied.

## Check a multi-day save

Use the preview's `fingerprint` as the transaction ID. If you have the session submission ID instead, use the list filter to find its transaction. The commands return JSON.

```sh
deepb --json transactions list --date 2099-01-21
deepb --json transactions list --submission-id "$submission_id"
deepb --json transactions show "$fingerprint"
```

A matching receipt proves that the group committed even if its reply was lost. Subsequent edits may have changed the active plans. A missing receipt is inconclusive while a save is in flight, after a dataset replacement or for work saved before schema 7. Check the original dataset and affected days before resubmitting.

Local clients can read `GET /plan/transactions` and `GET /plan/transactions/{id}`. Lists are newest first with optional `date` and `submission_id` filters. Use `limit` (1–100, default 25) and the last row's `sequence` as the exclusive `before` cursor. The CLI accepts `--limit` and `--before` too. Only the detail response includes the blocks added and removed on each affected date. Treat these details as private plan data.
