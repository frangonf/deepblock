# DeepBlock documentation

DeepBlock is a local time-blocking notebook. Plan a day, change it when life intervenes and look back at what changed. It works offline without an account or activity tracker.

**Reviewing 1.0.0-rc.2?** Follow the [RC2 review guide](how-to/review-candidate.md) for the exact tag and an isolated dataset. This index covers the development stack too. See [Unreleased](../CHANGELOG.md#unreleased) before trying newer workflows. RC2 cannot open a database upgraded by the stack.

## Tutorial

New here? Follow [your first plan and revision](tutorials/first-plan.md). You'll move one commitment after an interruption, save both versions and compare them.

## How-to guides

| I want to…                             | Guide                                                                                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run DeepBlock from source              | [Install](../README.md#install) and [start](../README.md#quickstart)                                                                                                                        |
| Fix a day that went off plan           | [Change a plan during the day](how-to/replan-a-day.md)                                                                                                                                      |
| Repeat, move or copy work              | [Reuse or move planned work](how-to/reuse-planned-work.md)                                                                                                                                  |
| Plan around meetings or a large task   | [Plan around calendar events](how-to/preview-calendar-events.md)                                                                                                                            |
| Plan and look back over a week         | [Week, templates and reflection](features/week-and-reflection.md), [journal and search](features/journal.md)                                                                                |
| Compare two versions of a week         | [Choose moves and undo them together](how-to/reuse-planned-work.md#compare-two-versions-of-a-week)                                                                                          |
| Estimate work and check deadlines      | [Learn from reported time](features/week-and-reflection.md#compare-a-task-with-project-history), [forecast capacity](features/task-board.md#check-capacity-before-committing-to-a-deadline) |
| Catch up after an interruption         | [Check remaining effort](features/task-board.md#check-progress-across-dates), [reschedule missing work](how-to/preview-calendar-events.md#recover-after-missing-part-of-the-week)           |
| Reconstruct a work session             | [Review saved blocks, local observations, calendar events and notes](features/local-recording.md#review-work-context)                                                                       |
| Plan in a terminal                     | [Terminal planner](features/terminal-planner.md), [schedule task sessions with deepb](how-to/plan-sessions-cli.md)                                                                          |
| Review a schedule proposal             | [Review and compare competing suggestions](how-to/review-proposals.md), [submit a proposal](features/session-proposals.md)                                                                  |
| Get lost work back                     | [Recover a draft or restore a plan](how-to/recover-a-plan.md)                                                                                                                               |
| Back up, export or move my data        | [Storage migration and recovery](features/storage-portability.md)                                                                                                                           |
| Update the Mac app                     | [Update the Mac app](how-to/update-the-mac-app.md)                                                                                                                                          |
| Send a task or dataset between devices | [Private exchange](features/private-exchange.md)                                                                                                                                            |
| Use activity data or preparation notes | [Connect ActivityWatch](how-to/connect-activitywatch.md), [record locally](features/local-recording.md), [prepare a block](features/preparation.md)                                         |
| Develop, test or package               | [Linux development](linux-development.md), [testing](testing.md), [desktop distribution](desktop-distribution.md), [QA builds](releases.md)                                                 |
| Publish a version                      | [Publish a release](how-to/publish-a-release.md)                                                                                                                                            |
| Review the release candidate           | [Review guide](how-to/review-candidate.md)                                                                                                                                                  |

## Reference

- **App:** [planner](features/planner-grid-ux.md), [task board](features/task-board.md), [multi-day review](features/multi-day-review.md), [revision strategies](features/automatic-revisions.md)
- **Settings and data:** [configuration](configuration.md), [data management](features/data-management-ui.md), [storage and request safety](storage-and-request-safety.md)
- **Interfaces:** [HTTP API contract](features/openapi-contract.md), [projects, goals and outcomes](features/explicit-intentions.md), [planning context](features/planning-context-contracts.md), [MCP adapter](features/mcp-server.md)
- **Release candidate:** [RC2 source](how-to/review-candidate.md#get-the-exact-source), [historical RC1 evidence](reference/review-baseline.md), [release checks](project-analysis/v1-readiness.md)

## Explanation

- [Why DeepBlock keeps revisions](explanation/revisions.md)
- [Product principles](project-analysis/mindful-self-direction.md): why empty time and missing observations stay neutral
- [Planning decisions](features/core-planning-trust.md) and the [design system](design-system.md)
- [SQLite design](features/sqlite-storage-design.md), [shared UI runtime](shared-ui-runtime.md) and [module boundaries](features/advanced-module-contracts.md)
- [Roadmap](project-analysis/roadmap-status.md), and [project analysis](project-analysis/README.md) for proposals and dated records

## Adding or changing a page

We follow [Diátaxis](https://diataxis.fr/). Decide which one of these the reader needs, and link to the others.

| The reader wants to… | Write       | Put it in      |
| -------------------- | ----------- | -------------- |
| Learn by doing       | A tutorial  | `tutorials/`   |
| Get a task done      | A how-to    | `how-to/`      |
| Look something up    | A reference | `reference/`   |
| Understand a choice  | Explanation | `explanation/` |

Older pages keep their place under `docs/` and `features/` so that links to them still work. The lists above say what each one is for. Keep ideas that are not built in `project-analysis/proposals/`, and leave dated records as they were.
