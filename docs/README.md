# DeepBlock documentation

DeepBlock is a local time-blocking notebook. Plan a day, change it when life intervenes and look back at what changed. The core workflow works offline without an account or activity tracker.

**Testing 1.0.0-rc.1?** Check the [frozen source and scope](reference/review-baseline.md) and [run the review week](how-to/review-candidate.md). Different builds share this version number.

## Tutorials

Start with [your first plan and revision](tutorials/first-plan.md). You'll move one commitment after an interruption, save both versions and compare them.

## How-to guides

| I want to…                            | Guide                                                                                                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Get running from source               | [Install](../README.md#install) and [start locally](../README.md#quickstart)                                                                              |
| Choose work for a day                 | [Task board and its limits](features/kanban-workflow-integration.md) and [week planning](features/week-and-reflection.md)                                 |
| Work in a terminal                    | [Open the terminal planner](features/terminal-planner.md)                                                                                                 |
| Reuse a day or schedule several dates | [Apply a template](features/week-and-reflection.md) or [move or repeat a block](features/planner-grid-ux.md#move-or-repeat-a-saved-block)                 |
| Recover work                          | [Recover a draft or restore a saved plan](how-to/recover-a-plan.md)                                                                                       |
| Keep a copy outside the app           | [Export plain text, back up SQLite or restore into a fresh directory](features/storage-portability.md)                                                    |
| Reflect on a week                     | [Review multiple days](features/multi-day-review.md) and [write in the journal](features/journal.md)                                                      |
| Use optional tools                    | [Preview calendar events](features/calendar-ingestion.md), [prepare a block](features/preparation.md) or [control recording](features/local-recording.md) |
| Test or package a build               | [Testing](testing.md), [Linux development](linux-development.md), [desktop distribution](desktop-distribution.md) and [QA builds](releases.md)            |

## Reference

- **Planner** · [Controls and shortcuts](features/planner-grid-ux.md), [automatic revision strategies](features/automatic-revisions.md), [project and goal associations](features/explicit-intentions.md)
- **Local data** · [Settings and environment](configuration.md), [bundle contents](features/data-management-ui.md), [storage and request safety](storage-and-request-safety.md)
- **Interfaces** · [OpenAPI coverage](features/openapi-contract.md), [planning context](features/planning-context-contracts.md), [MCP tools](features/mcp-server.md), [private exchange](features/private-exchange.md)
- **Review** · [Candidate scope and evidence](reference/review-baseline.md), [release checks](project-analysis/v1-readiness.md)

## Explanation

- [Why keep revisions?](explanation/revisions.md) explains what changes when you edit a draft, record an outcome or restore a plan.
- [Product principles](project-analysis/mindful-self-direction.md) explain why empty time and missing observations stay neutral.
- [SQLite design](features/sqlite-storage-design.md), [shared UI runtime](shared-ui-runtime.md) and [module boundaries](features/advanced-module-contracts.md) describe how the clients share local data.
- [Planning decisions](features/core-planning-trust.md) and the [design system](design-system.md) cover the interaction choices.
- [Roadmap](project-analysis/roadmap-status.md) distinguishes available features from open questions. [Project analysis](project-analysis/README.md) includes older proposals and dated evidence.

For contributors, follow [Diátaxis](https://diataxis.fr/). Give a beginner a worked example, an experienced user a procedure, a reader looking up facts a precise reference, or a curious reader an explanation. Link between those pages where the reader's goal changes.
