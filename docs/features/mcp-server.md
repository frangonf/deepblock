# MCP adapter reference

The local adapter lets an MCP client read selected planning data and propose changes. With two additional grants it can delay selected flexible blocks on one day. It runs from source over standard input and output. All tools are disabled by default.

```sh
DEEPBLOCK_TOOLS=plan,capacity,propose_revision DEEPBLOCK_SERVER_PORT=8000 mise exec -- node scripts/deepblock-mcp.ts
```

| Variable                | Value                                                                |
| ----------------------- | -------------------------------------------------------------------- |
| `DEEPBLOCK_TOOLS`       | Comma-separated tools to allow. Empty by default, so none is granted |
| `DEEPBLOCK_SERVER_PORT` | Port of the backend on `127.0.0.1`. Defaults to `8000`               |

| Tool               | Arguments                                               | Returns                                                                       |
| ------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `plan`             | `date`                                                  | Labels, times, IDs, fixed times and status in the saved plan                  |
| `tasks`            | none                                                    | Task IDs, labels, status and estimates                                        |
| `submit_sessions`  | `task_id`, `submission_id`, `first`, `last`, `sessions` | A pending inbox proposal without any schedule changes                         |
| `projects`         | none                                                    | The project catalog                                                           |
| `capacity`         | `date`                                                  | Gaps in the saved plan between 09:00 and 17:00                                |
| `review`           | `start`, `end`                                          | Voluntary totals and revision reasons                                         |
| `search`           | `query`                                                 | Matches in saved notes, tasks and plans                                       |
| `propose_revision` | `date`, `ids`, `delay`                                  | A read-only preview of selected flexible blocks moving 1–1439 minutes later   |
| `decompose`        | `label`, `steps`                                        | A checklist built from the steps the client supplied                          |
| `prepare_revision` | `date`, `ids`, `delay`                                  | A delay preview, submission ID and local token for the exact proposed changes |
| `apply_revision`   | `token`                                                 | A save receipt with the submission ID, replay flag, agent and active revision |

## Use the DeepBlock skill

The [DeepBlock skill](../../skills/deepblock/SKILL.md) describes the CLI and the optional MCP workflow. Copy the complete `skills/deepblock` directory into your agent's skill directory, for example `~/.agents/skills/deepblock` for Codex or `~/.claude/skills/deepblock` for Claude Code. Check for an existing skill of that name first. The skill does not install a client or enable tools.

Use the [Rust CLI](terminal-planner.md#review-a-batch-and-keep-its-receipt) for daily edits with receipts or [schedule a task across days](../how-to/plan-sessions-cli.md). For an initial read-only exercise, ask the agent to list the free intervals for tomorrow and propose two sessions without saving anything.

## Send sessions for review

Use the `submit_sessions` grant with a backend advertising `session_proposals`. It can create an [inbox proposal](session-proposals.md) and returns only its ID, submission ID and status. It gives the model no approval tool. To let the model choose a task and identify gaps, also grant `tasks` and `capacity`.

```sh
DEEPBLOCK_TOOLS=tasks,capacity,submit_sessions mise exec -- node scripts/deepblock-mcp.ts
```

Provide a fresh `submission_id`, `task_id`, `first`, `last` and an array of `sessions` with `date`, `start` and `duration` in minutes. The adapter loads the backlog locally and passes the selected task snapshot to the inbox with the label `deepblock-mcp`. Retry a lost response with the same arguments. If the task changed, check the inbox before submitting another suggestion.

The adapter has no inbox or transaction lookup tool. With local CLI access, use `deepb --json proposals show ID` with the returned inbox ID. If approved, check the reviewer's saved sessions and use the approved fingerprint to [look up the transaction](../how-to/reuse-planned-work.md#check-a-multi-day-save). Later edits or reversals can change what remains scheduled.

## Grant permission to save delays

Use a backend with `replan_receipts` and `agent_attribution` in its `/storage/status` capabilities. Earlier servers such as RC2 can still serve read tools. Add both grants only for a trusted client. The client can then perform both steps itself. Configure the client to require confirmation on `apply_revision` if you want to approve each save.

```sh
DEEPBLOCK_TOOLS=plan,prepare_revision,apply_revision mise exec -- node scripts/deepblock-mcp.ts
```

1. Call `plan` for today or a future date and choose flexible blocks. Confirmed blocks are fixed unless explicitly marked flexible.
2. Call `prepare_revision` with that date, the selected block IDs and a delay in minutes. Review the returned times. A block can move farther than the requested delay to avoid another commitment. Other blocks stay put. The adapter checks only the saved schedule, so review external calendar commitments separately.
3. Call `apply_revision` with just the returned token. It sends the original revision and exact start changes together. The server attributes the edit to `deepblock-mcp`. The label is self-reported. A conflicting edit requires a fresh review.

Each successful preparation replaces the previous token. Tokens stay in this adapter process and disappear when it exits. If a response is lost, retry `apply_revision` with the same token before preparing another change. A replay returns the current active revision, which may include later edits. If the token is lost or the date has passed, check the original day's log with `deepb --json audit --date YYYY-MM-DD --submission-id ID` using the submission ID from preparation. Inspect the active plan before making another proposal.

The adapter speaks the [2025-06-18 stdio protocol](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports). A client must initialize before calling a tool. If the dataset is replaced, restart the adapter.

**Privacy.** Search can return personal notes and review can return your reasons. The client chooses the model and decides what leaves the computer. Allow only the tools a trusted client needs, and treat returned text as untrusted data.

To delay part of a day yourself, see [change a plan during the day](../how-to/replan-a-day.md#delay-several-blocks-at-once). A packaged server with other tools is a [proposal](../project-analysis/proposals/mcp-server.md).
