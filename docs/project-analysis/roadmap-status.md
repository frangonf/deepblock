# DeepBlock roadmap and acceptance checks

The goal is a private notebook for intentional work. On a busy day, choose a few commitments, leave room for surprises and preserve each change of mind. Planning, revising and writing Markdown must work without a tracker, external calendar, agent or account. An empty hour has no score.

These are planning milestones for the open stack. The package version remains a [1.0 release candidate](v1-readiness.md). Release numbers below describe areas of work. Several have experimental implementations and outstanding acceptance checks.

| Milestone | Available in the stack | Next acceptance check |
| --- | --- | --- |
| 1.0 · Reliability | [First plan and local latency budget](https://github.com/frangonf/deepblock/pull/42) | Resolve the Linux dependency advisory. Exercise signed and notarized macOS builds, upgrades from shipped versions, physical keyboard and screen reader access and platform recovery. |
| 1.1 · Personal projects | [Task board](https://github.com/frangonf/deepblock/pull/43) with estimates, priorities, project filters, waiting, prerequisites, steps and explicit repeats | Test several weeks of recurring work. The planned lane is scoped to the selected date. Full task history and independent recurring instances need a design for identity and cancellation. |
| 1.2 · Calendar | [Week and month](https://github.com/frangonf/deepblock/pull/44), optional read-only feed, task drag, conflicts, capacity and proposed copies | Validate DST and partial coverage with more providers. Persistent subscriptions, recurring schedules and an atomic two-day move still need conflict and cancellation tests. |
| 1.3 · Knowledge | [Local search and journals](https://github.com/frangonf/deepblock/pull/45), date backlinks, project and block tags, meeting prompts and decisions | Measure search on large archives. Meeting headers capture occurrence text. Stable event identity across feed changes is outstanding. |
| 1.4 · Recording | [Per-session retention, interval deletion and Linux idle hints](https://github.com/frangonf/deepblock/pull/46) | Validate lock, sleep, idle and privacy boundaries on real systems. Wayland capture, independent recording API and a browser extension remain open. |
| 1.5 · Developer context | [Git and tmux aliases](https://github.com/frangonf/deepblock/pull/47) and a local producer interface | Test multiple terminals, remote pane changes and reconnects. An [editor adapter](../features/local-recording.md#neovim-and-a-dedicated-tmux-client) supports a dedicated Neovim session and a remote alias stream. Multi-client routing, browsers, code hosts and AI tools need further integration. |
| 1.6 · Reflection | [Session grouping and voluntary interpretation](https://github.com/frangonf/deepblock/pull/48) with source evidence and explicit gaps | Use consented, labeled sessions to evaluate classifications. Current research labels are temporary. No cognitive cost or accuracy is inferred. |
| 1.7 · Agent tools | [Scoped MCP and interruption preview](https://github.com/frangonf/deepblock/pull/49) | Verify third-party clients and model disclosure policies. Models are supplied by the client. Built-in providers and automatic decomposition are outstanding. |
| 1.8 · Workspace help | [Manual AeroSpace and Sway switching](https://github.com/frangonf/deepblock/pull/50), history, cooldown and undo | Test real managers and overrides. Application launch, window parking and environment restoration require saved-state recovery. Keep automatic intervention disabled until observation accuracy is demonstrated. |
| 1.9 · Personal estimates | [Seven-day review](https://github.com/frangonf/deepblock/pull/51), median estimates, allocation and a voluntary experiment | Evaluate outcomes over several weeks. Meeting-specific models and long-term trend estimates need sufficient voluntary reports. |
| 2.0 · Private ecosystem | [Encrypted files and mobile capture](https://github.com/frangonf/deepblock/pull/52), [preparation rules](https://github.com/frangonf/deepblock/pull/53) and an [optional encrypted inbox](https://github.com/frangonf/deepblock/pull/54) | Review cryptography and deployment independently. Bidirectional offline sync needs device pairing, concurrent edits, revocation, deletion propagation and conflict recovery. A native mobile app, dedicated speech input and autonomous research remain open. |

## Try a day

1. Capture a task, give it an estimate and associate it with a project. In [Week](../features/calendar-ingestion.md), choose the task, set an availability window and open a suggested time. Inspect the proposal before saving.
2. Add a personal commitment at 16:00. If the preceding hour of work slips by 50 minutes, open Replan after an interruption. Select only the work. Verify the preview keeps the personal block fixed. Apply to the draft, try undo, then choose whether to save a revision.
3. [Prepare a block](../features/preparation.md) with local references. Add a decision in the [journal](../features/journal.md). Later, use Review to compare intentions with what you chose to report. Observations are optional. Missing evidence is unknown.
4. To test multiple devices, use a throwaway dataset and [private exchange](../features/private-exchange.md). Reopen a capture after completing the task and check that progress survives. For a full snapshot, check the destination preview and cancel before trying a replacement.

## Boundaries for future changes

Every scheduling suggestion needs a preview, a way to decline and an explicit save. Changes to a saved day retain earlier revisions. A tracking source can add context to an interval, never a second claim on the same minutes. Clearing observation data must leave plans and Markdown intact. Automatic actions require a visible override, limited lifetime and tested recovery. See [mindful self-direction](mindful-self-direction.md) and the [longer-term vision](advanced-deepblock-vision.md).
