# Session proposal inbox

A proposal suggests exact sessions for one estimated backlog task. Submission writes to the local inbox. Only approval changes the schedule. The server advertises `session_proposals` in `GET /storage/status`.

## Command line

Supply the same JSON object used for a [multi-day session preview](../how-to/plan-sessions-cli.md#review-and-save-the-selected-sessions), including a short `agent` label and a fresh `submission_id`. Keep the complete task snapshot, proposed dates and original submission ID for a retry. The agent label is self-reported.

```sh
deepb --json proposals submit < sessions.json
deepb --json proposals list
deepb --json proposals show "$proposal_id"
```

The response includes the inbox `id`. An identical retry with the same submission ID returns the existing proposal and its current status, even after approval. Reusing the ID for a different request returns a conflict. Direct session saves and inbox proposals must use separate submission IDs. To save a pending proposal, approve it through the inbox. An approved proposal shows the sessions actually saved, including any reviewer edits. A pending proposal reserves no time.

## HTTP operations

All POST requests require the current `X-DeepBlock-Dataset-Generation` header. The inbox accepts at most 100 pending proposals. A proposal expires seven days after submission, including time the server spent offline.

| Method and path                     | Behavior                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /plan/proposals`              | Accept a session proposal with `first`, `last`, `submission_id`, `agent`, `task` and `sessions`. Check eligibility, dates and availability. |
| `GET /plan/proposals/count`         | Return `{"pending":N}` without task details.                                                                                                |
| `GET /plan/proposals`               | List pending proposals followed by up to 50 closed proposals, newest submissions first in each group.                                       |
| `GET /plan/proposals/{id}`          | Return the proposal, status, timestamps, fingerprint and per-day block IDs.                                                                 |
| `POST /plan/proposals/{id}/review`  | Supply `sessions` to validate an edited selection against current plans and get a fresh fingerprint and block IDs. Writes nothing.          |
| `POST /plan/proposals/{id}/approve` | Supply the exact reviewed `sessions` and `fingerprint`. Save all selected sessions and the approved decision in one SQLite transaction.     |
| `POST /plan/proposals/{id}/reject`  | Reject a pending proposal without editing any day.                                                                                          |

The reviewer may change dates, times and durations within the original range. Use at most one session per date and choose future starts. The task, submitter label, submission ID and range stay fixed. The server checks plans within the proposed date range and current settings again at approval. Check commitments outside the range separately. If the task itself changed, reject the old proposal and submit a new one. Check external calendars and unsaved drafts separately.

A decision can only succeed while the proposal is pending. Concurrent approval and rejection have a single winner. If an acknowledgement is lost, look up the inbox ID and check the status, fingerprint and block IDs before doing anything else. An approval records a historical decision. A later plan edit or reversal can change the active blocks. Clients can refresh the inbox on the content-free `proposals_changed` event.

## Data and permissions

Schema 8 stores task snapshots and proposed times in the local planning database. Closed proposals remain available by ID. Portable exports and recovery copies exclude the inbox. Replacing the dataset clears it. Back up before upgrading and keep older builds on separate data roots.

Use the [MCP submission grant](mcp-server.md#send-sessions-for-review) to let an agent send suggestions without giving it an approval tool. Any program with full local API access can still change schedules. Do not treat an agent label as proof of identity.
