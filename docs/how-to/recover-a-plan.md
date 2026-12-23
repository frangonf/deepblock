# Recover a draft or restore a saved plan

First check the date and the latest saved revision. If a save appeared to fail, the server may have committed it before the reply was lost. The planner checks this for drafts, moves and repeats. If it stays offline, check the affected days before retrying a move. Retrying a repeat only adds missing dates.

## Recover an unsaved draft

1. Return to the same date and dataset in the same browser profile or desktop app. Choose **Recover draft** and inspect the proposed edits. Recovery alone leaves the saved plan unchanged.
2. Compare the draft with the latest saved plan. The planner recognises its own save when only the reply was lost. If the intended changes are already there, discard the duplicate draft after checking for other edits. If another client saved different work, review the conflict before applying retained changes to the latest plan.
3. Choose **Save revised plan** once. Check **All changes saved** and reopen the day.

If storage failed, keep the original window open and copy any edits you need. **Settings → Data** offers **Export unsaved drafts** for manual recovery. Clearing site data removes local recovery copies. These copies contain plain text and stay outside portable plan exports.

For a terminal interruption, reopen `deepb tui --date YYYY-MM-DD` with the original dataset and state directory. Use the arrow keys to compare the draft with saved revisions. See [terminal recovery and read-only safeguards](../features/terminal-planner.md#plan-a-day).

## Restore part of a saved day

Use this for today or a future date. Save or discard the current draft first.

1. Open **Show history → Review changes** and select the earlier revision.
2. Click **Choose blocks to restore**. Inspect the earlier and current times. Select only the changes you want. Selecting a block that exists only in the current plan requests its removal.
3. Choose **Preview selection**. Check times, removals and any unselected commitments you want to keep. If a conflict appears, choose **Edit selection**. Leave protected time in place.
4. Choose **Save as new revision**. Verify that history contains the new version and both earlier versions. If the plan changed during preview, start again with the latest saved day.

For the entire earlier schedule use **Preview restore** instead of selecting individual changes. To reverse a change spanning several days, check each day separately. Undo and restoration operate on one day at a time.

## Recover a dataset

For a damaged or replaced dataset, preserve the original and [restore a backup into a new installation](../features/storage-portability.md). [Live replacement](../features/data-management-ui.md#live-replacement-and-recovery) affects every saved day and managed note. Use a disposable copy for rehearsals.
