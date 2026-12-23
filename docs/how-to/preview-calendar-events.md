# Plan around calendar events

Take your meetings into account without giving DeepBlock access to a calendar account. Events are context. Only a block you copy and save enters your plan.

## Load events

1. Open **Week**. Switch to **Month** if you need more dates, then expand **Calendar context**.
2. Choose a local `.ics` file of up to 2 MiB, or paste an HTTPS or WebCal address and choose **Fetch once**. The provider must allow requests from the browser.
3. Check the times. If reading fails, export a smaller range or a file that includes its time zone definitions.

A private feed address can contain an access token. DeepBlock keeps it in memory and sends no credentials. Fetch again to see changes. There is no background refresh. **Remove calendar** or leaving the page drops the events, and a file is never uploaded.

## Find time for a task

1. Set **Available from** and **Protect time after** to the hours you want to use.
2. Choose or drag a task. Each open day offers **Propose** with a time. Proposed times avoid saved blocks and loaded events, including all-day events.
3. Open a proposal, then **Apply to draft** and save it in Planner.

To turn an event into a block, choose **Copy to planner** beside it and save the draft. To copy a saved block to another day, set **Copy to date** and choose **Propose a copy**. The original stays in place.

## Spread a large task over several days

1. Give the task an estimate in its [details](../features/task-board.md#task-details), then select it in Week or Month.
2. Expand **Preview sessions across days**. It suggests at most one session on each available day and shows what is left when the period is too full.
3. Open and save each session separately.

Only saved, linked blocks in the visible period count toward the estimate. Sessions follow your block limits and stay between 15 and 480 minutes, so a short remainder may be rounded up.

## What a calendar file may contain

| Supported                                            | Result                                         |
| ---------------------------------------------------- | ---------------------------------------------- |
| Local, UTC and all-day times                         | Shown on their date                            |
| Named time zones                                     | The file must include the matching `VTIMEZONE` |
| Recurrence rules and exclusions                      | Expanded for the visible week or month         |
| Moved occurrences, including those from another week | Shown at the new time                          |
| Cancelled occurrences                                | Left out                                       |
| An invitation to one date of a series                | Shown on its own                               |

Reading stops after five seconds. Persistent subscriptions are only a [proposal](../project-analysis/proposals/calendar-feeds.md).
