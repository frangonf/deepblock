# Plan around calendar events

Take your meetings into account without giving DeepBlock access to a calendar account. Events are context. Only a block you copy and save enters your plan.

## Load events

1. Open **Week**. Switch to **Month** if you need more dates, then expand **Calendar context**.
2. Choose a local `.ics` file of up to 2 MiB, or paste an HTTPS or WebCal address and choose **Fetch once**. The provider must allow requests from the browser.
3. Check the times. If reading fails, export a smaller range or a file that includes its time zone definitions.

A private feed address can contain an access token. DeepBlock keeps it in memory and sends no credentials. There is no background refresh. **Remove calendar** or leaving the page drops the events, and a file is never uploaded.

Use a complete export with no `METHOD` or with `METHOD:PUBLISH`. Individual scheduling messages such as invitations, replies and cancellations can omit other commitments. They pause suggestions until you load a full export or remove the calendar. After a failed comparison, the next update for the same period still uses the last successful reading.

## Check for calendar changes

1. While the calendar is open, choose **Compare updated file** and select a fresh export of the same calendar. For a feed, choose **Refresh and compare**. To switch sources, choose **Replace calendar**. Replacement starts a new comparison history.
2. Check the changes for the visible week or month. The comparison uses the previous successful reading of that period. It matches events by their calendar event ID and recurring meetings by their original occurrence time, even when the new time or title differs. If two exports declare different calendar IDs, the new calendar appears without a comparison.
3. Check missing meetings at the source. Only an explicit cancellation is labelled **Cancelled by the calendar**. An event that moved out of the period or disappeared from the export may still be happening.
4. Review the changes before leaving Week. **Review day** opens the original date for a moved or cancelled event. Adjust any copied block in Planner and save a revision if needed. Existing blocks and Markdown notes stay untouched, even when a meeting moves to a different day.

Available time reflects the latest successful load. Suggestions pause while a calendar is loading or unavailable. Choose **Remove calendar** to plan without it. Comparison data stays in memory and clears when you replace or remove the calendar or leave Week.

## Find time for a task

1. Set **Available from** and **Protect time after** to the hours you want to use.
2. Choose or drag a task. Each open day offers **Propose** with a time. Proposed times avoid saved blocks and loaded events, including all-day events.
3. Open a proposal, then **Apply to draft** and save it in Planner.

To turn an event into a block, choose **Copy to planner** beside it and save the draft. To copy a saved block to another day, set **Copy to date** and choose **Propose a copy**. The original stays in place.

## Spread a large task over several days

1. Give the task an estimate in its [details](../features/task-board.md#task-details), then select it in Week or Month.
2. Expand **Preview sessions across days**. It suggests at most one session on each available day and shows what is left when the period is too full.
3. Select the sessions you want. The total and remaining estimate update as you change the selection. To adjust an individual session, choose **Open in planner** and save that day separately.
4. Choose **Review selected sessions**. Check each date and time, then choose **Save all sessions**. The selected days are saved together. Existing blocks stay in place. The task remains available for more planning.

If a selected day has an unsaved draft, resolve it in Planner first. If the task or a day in the reviewed period changes, review the updated suggestions before saving. A failed batch leaves every day unchanged. If a reply is lost, the app checks each selected day for the exact blocks from that review. If the result is uncertain, [check the transaction](reuse-planned-work.md#check-a-multi-day-save) and the selected dates before trying again. To reverse a saved batch, [preview a group undo](reuse-planned-work.md#undo-a-multi-day-change) before editing individual days.

Upcoming task sessions on **all dates** count toward the estimate, even outside the open week or month. The ordinary preview respects your block limits and stays between 15 and 480 minutes per session. A short remainder may be rounded up.

## Recover after missing part of the week

1. Select the estimated task in Week or Month. Check [Task progress across all dates](../features/task-board.md#check-progress-across-dates). Once a session has started or has a report, confirm the remaining minutes before adding more days.
2. Enter how much work you believe remains, including work with a future time slot. For example, a six-hour task has one reported hour, a missed session and two hours booked next week. Confirming five hours leaves three hours to schedule. An unreported session never counts as completed work.
3. When two options fit, compare **Finish sooner** and **Balance sessions**. The first uses the earliest days that can fit the work. The second tries to divide it more evenly, aiming for three days when possible. Both respect your hours, saved blocks, loaded events and the time already elapsed today.
4. Review the actual dates, select the sessions you want and choose **Save all sessions**. Your earlier plans and original task estimate stay unchanged. If a date or linked session changes before the save, review the updated task again.

Recovery never adds time beyond the shortfall. If a session is below your minimum or the week is too full, the preview shows any unscheduled minutes. Choose another period or adjust your hours. Changing the estimate or the linked sessions clears your confirmation.

## What a calendar file may contain

| Supported                                            | Result                                         |
| ---------------------------------------------------- | ---------------------------------------------- |
| Local, UTC and all-day times                         | Shown on their date                            |
| Named time zones                                     | The file must include the matching `VTIMEZONE` |
| Recurrence rules and exclusions                      | Expanded for the visible week or month         |
| Moved occurrences, including those from another week | Shown at the new time                          |
| Cancelled occurrences                                | Left out                                       |
| One occurrence exported without its series           | Shown on its own                               |

Reading stops after five seconds. Persistent subscriptions are only a [proposal](../project-analysis/proposals/calendar-feeds.md).
