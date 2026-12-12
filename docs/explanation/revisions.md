# Why DeepBlock keeps revisions

Suppose you planned to write at 09:00, moved writing to 10:00 after a meeting and spent 25 minutes on it. Each fact answers a different question.

| Question                             | Where the answer lives                           |
| ------------------------------------ | ------------------------------------------------ |
| What did I intend this morning?      | The first saved plan, revision A                 |
| What did I decide after the meeting? | Revision B and its optional reason               |
| How long did I actually write?       | The actual minutes you chose to report in Review |

A drag can shift several blocks. Saving every intermediate position would make a single decision hard to find. The shared planner groups edits in a draft. The first save fills an untouched A. A later save records the whole decision as one revision. Individual API and CLI operations have their own [revision strategies](../features/automatic-revisions.md).

## Why a restore adds a version

Imagine you added a call to B and then got the morning hour back. Restoring only the writing block from A creates C with the original start time and the call from B. A and B remain available. Restoring the entire schedule from A could remove the call, so the preview shows removals too.

A block's identity connects its versions. Shared blocks keep current attachments and voluntary feedback on restore. Moving a block to another interval clears an activity audit tied to the old time. An idle computer says little about time spent thinking on paper.

## Where the boundary lies

SQLite holds the saved schedules. A browser, desktop profile or terminal can also hold an unfinished local draft. Another client can see the saved day while you are still experimenting. A stale draft needs review because the other client may already have saved a different plan.

Markdown notes autosave separately. You can write about the meeting without making another schedule revision. A [portable export](../features/storage-portability.md) includes saved plans and managed notes. Keep [unfinished edits](../how-to/recover-a-plan.md) separately.
