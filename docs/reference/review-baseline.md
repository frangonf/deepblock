# 1.0.0-rc.1 review baseline

**Feature freeze in effect from December 12, 2026.** The review week runs December 14–18. The freeze stays in effect until the review decision. The candidate is for local testing. Production approval remains open.

| Item                  | Frozen value                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source commit         | [`dc169d96c1056f52c07c8313c620e20b421a35c1`](https://github.com/frangonf/deepblock/tree/dc169d96c1056f52c07c8313c620e20b421a35c1)                                            |
| Top of stack          | [#99, selective restore](https://github.com/frangonf/deepblock/pull/99)                                                                                                      |
| Combined change       | [73 PRs from `20c6934` through `dc169d9`](https://github.com/frangonf/deepblock/compare/20c69342232204cad1e925b56efff78bd7c44ef2...dc169d96c1056f52c07c8313c620e20b421a35c1) |
| Outside the candidate | Proposals #12 and #13, dependency updates #76 and #77, the [Actions update on main](https://github.com/frangonf/deepblock/pull/75) and subsequent documentation changes      |

Several builds carry the same package version. The commit identifies the test target even if a branch moves.

## What can change

- Continue review, reproducible tests and documentation. Keep all PRs open and the frozen commits intact. Defer feature work, refactors and routine dependency upgrades.
- Put a confirmed blocker fix in a separate PR. Record its parent, reproducer, regression test and new commit. Retest the affected workflows before proposing a replacement baseline. Keep the original results tied to their original commit.
- Use local checks and normal PR CI. Hosted release QA, merges, tags and publication are separate decisions. The freeze is a project agreement. It changes no repository permissions.

## Evidence at the freeze

| Check          | Result and limits                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack          | GitHub reported successful checks on 73 heads, including docs-only checks. 55 PRs were drafts. No submitted reviews were recorded. [Candidate CI](https://github.com/frangonf/deepblock/actions/runs/49008772984) passed.                                                                                                                                                                                              |
| Source         | Replaying the 73 diffs in dependency order on the original base matched all 460 exported files. The Actions update passed a separate dry run. The final integrated commit still needs testing.                                                                                                                                                                                                                         |
| Recovery       | Four Linux tests passed across `candidate_recovery` and `planning_baseline`. The upgrade rehearsal used the earlier [`f1fc125`](https://github.com/frangonf/deepblock/commit/f1fc125b02e8e1060d847de15a78528f4911b799) server and disposable data. Coverage included export, replacement, recovery, restart and retry after process termination. Shipped installer upgrades and physical power loss remain unverified. |
| Responsiveness | Linux Chromium with 96 blocks and 32 revisions recorded median calendar and history times of 150 ms and 117 ms. With 128 revisions one late save reached 684 ms. See [benchmark methodology](../testing.md) before comparing runs.                                                                                                                                                                                     |

## Decision after review

Keep the candidate under review while a blocker remains unexplained or a required release check lacks evidence. Record the reviewed commit, unresolved issues, platforms actually exercised and the decision to continue testing, replace the candidate or proceed to release validation. A green PR alone cannot establish production readiness.

See [review week](../how-to/review-candidate.md) for the procedure and [stable distribution checks](../project-analysis/v1-readiness.md#before-stable-distribution) for the Linux advisory, platform packaging, accessibility and upgrade requirements.
