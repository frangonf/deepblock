# Why DeepBlock keeps revisions

Suppose you planned to write at 09:00, moved writing to 10:00 after a meeting and spent 25 minutes on it. Each fact answers a different question.

| Question                             | Where the answer lives                           |
| ------------------------------------ | ------------------------------------------------ |
| What did I intend this morning?      | The first saved plan, revision A                 |
| What did I decide after the meeting? | Revision B and its optional reason               |
| How long did I actually write?       | The actual minutes you chose to report in Review |

A drag can shift several blocks. Saving every intermediate position would make a single decision hard to find. The shared planner groups edits in a draft. The first save fills an untouched A. A later save records the whole decision as one revision. A single edit through the CLI or API follows a [revision strategy](../features/automatic-revisions.md) instead.

## Choosing a strategy for single edits

A command such as `deepb edit` has no draft, so DeepBlock cannot tell a correction from a decision. The strategy is your answer to that question.

`manual` leaves it to you: run `deepb revise` when something important changed. `timed` treats the first minutes after you add a block as still planning, and records what you change later. A longer grace period suits a slow morning plan. `every_change` keeps everything, which helps when you want to study a messy week but buries decisions in small steps. `never` keeps one clean plan. You lose the side-by-side comparison, although the change log still lists each edit.

## What a trail of changes is for

[Time-block planning](https://calnewport.com/writing/) expects the plan to break. Making a new one on purpose matters more than following the first. Over a few weeks the versions can show that code reviews always run long or that afternoons get interrupted. You might then change an estimate, protect a break or drop a commitment. The record is there for your judgment. It is not a score, and many revisions do not mean a bad day.

## Why a restore adds a version

Imagine you added a call to B and then got the morning hour back. Restoring only the writing block from A creates C with the original start time and the call from B. A and B remain available. Restoring the entire schedule from A could remove the call, so the preview shows removals too.

A block's identity connects its versions. Shared blocks keep current attachments and voluntary feedback on restore. Moving a block to another interval clears an activity audit tied to the old time. An idle computer says little about time spent thinking on paper.

## Where the boundary lies

SQLite holds the saved schedules. A browser, desktop profile or terminal can also hold an unfinished local draft. Another client can see the saved day while you are still experimenting. A stale draft needs review because the other client may already have saved a different plan.

Markdown notes autosave separately. You can write about the meeting without making another schedule revision. A [portable export](../features/storage-portability.md) includes saved plans and managed notes. Keep [unfinished edits](../how-to/recover-a-plan.md) separately.
