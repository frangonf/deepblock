# Review a schedule proposal

A [session proposal](../features/session-proposals.md) suggests times for an estimated task. It reserves no time. A pending proposal expires seven days after submission.

1. Choose **Proposals** next to **Week**, or open **Commands** and search for **Proposals**. The number beside the link shows how many proposals await a decision.
2. Check the task and dates. The sender supplies the agent label. It does not verify who sent the proposal. Select a date to inspect that day in Planner, then return to Proposals.
3. Choose **Review proposal**. Uncheck any session you want to omit. You can change dates, start times and minutes. Stay within the proposed period and use at most one session per day. Check external calendars separately.
4. Choose **Check times**. Compare the selected sessions with the original times and look for omitted days. The estimate comparison counts saved blocks linked to the task within the proposed period. Check **Task progress across all dates** in Week for other commitments. Scheduled time alone does not establish that work was completed.
5. Choose **Approve and save** to add the selected sessions together. Existing blocks keep their times. To make another adjustment, choose **Edit selection** and check times again. Closing the dialog discards your adjustments and leaves the original proposal pending.

To decline instead, choose **Reject** and then **Reject proposal**. Declining changes no scheduled blocks.

## Compare competing proposals

When two pending proposals refer to the same task ID, choose **Compare proposals** on one of them. Use **Compare with** to switch the other option when there are more than two. To request alternatives from different agents, give each the same task ID and ask for a different submission ID per proposal.

1. Set the earliest start and latest end for each day. The optional last day initially uses the first proposal's task deadline. These limits apply only in this comparison.
2. Compare scheduled minutes, longest session and date of the last session. Each conflict explains whether a time has passed, falls outside your limits or overlaps a saved block. Check drafts and external calendars separately.
3. **Try adjusted times** suggests the nearest free start on each original date, taking the earlier slot in a tie. Every session keeps its length. If any session cannot fit on its date, **Edit proposal** lets you change dates or omit sessions instead.
4. Check the resulting counteroffer and choose **Approve and save**. Only this proposal changes. Competing proposals stay pending. Reject alternatives you no longer want.

Comparison and edits stay local to this view. An agent with CLI access can check the decision with `deepb --json proposals show "$proposal_id"`. The [MCP submission grant](../features/mcp-server.md#send-sessions-for-review) has no lookup tool. Closing the editor before approval leaves both proposals unchanged.

## When the plan changes

- If a date has a draft or an open block edit in this browser, return to Planner and resolve it before approving. You can also omit that session.
- If the task or a day in the proposed period changes, check the latest saved plan. A conflicting time or stale approval cannot overwrite someone else's edit. A changed task may need a new proposal.
- After an interrupted response, DeepBlock checks the saved decision. If the result is still uncertain, open **Recent decisions and expired proposals** and check the affected days before requesting new sessions. An approval records the schedule at approval time. A later edit can move or remove those blocks.

The history shows up to 50 recent closed proposals. Expired and rejected proposals cannot be approved. Closed records remain available by ID until dataset replacement. Exports and recovery ZIPs exclude the inbox.
