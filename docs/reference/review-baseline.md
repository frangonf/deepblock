# 1.0.0-rc.1 review baseline

> **Historical record.** The source, freeze rules and results below belong to the RC1 review. For RC2, use the [tagged source and isolated review steps](../how-to/review-candidate.md#get-the-exact-source). See the [development stack](../project-analysis/roadmap-status.md#development-stack) for later work.

This page names the exact source under review and what has been tested. To test it yourself, follow the [review guide](../how-to/review-candidate.md).

| Item                     | Value                                                                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                   | Under review. Not approved for production. Feature freeze since December 12, 2026                                                                                          |
| Source commit            | [`d7e78964b2be278362b671ce39837c6e6e0bfad6`](https://github.com/frangonf/deepblock/tree/d7e78964b2be278362b671ce39837c6e6e0bfad6), set on December 23, 2026                |
| Top of stack             | [#140, build release packages with plain Cargo](https://github.com/frangonf/deepblock/pull/140)                                                                            |
| Combined change          | [104 PRs, #10 through #140, compared with `main`](https://github.com/frangonf/deepblock/compare/372e3fd...d7e78964b2be278362b671ce39837c6e6e0bfad6)                        |
| Since the first baseline | [31 PRs, #100, #110–#134 and #136–#140](https://github.com/frangonf/deepblock/compare/dc169d96c1056f52c07c8313c620e20b421a35c1...d7e78964b2be278362b671ce39837c6e6e0bfad6) |
| Outside the candidate    | Proposals #12 and #13, dependency update #108 and later documentation changes                                                                                              |

Several builds carry the same package version. The commit identifies the test target even if a branch moves.

## What can change

The freeze is a project agreement. It changes no repository permissions and lasts until the review decision.

| Allowed                                                                | Waits for a separate decision                          |
| ---------------------------------------------------------------------- | ------------------------------------------------------ |
| Review, tests and documentation                                        | New features, refactors and routine upgrades           |
| A confirmed fix in its own PR, with a reproducer and a regression test | Merging, tagging, hosted release builds and publishing |

All PRs stay open and frozen commits stay as they are. A fix that is accepted moves the baseline to a new commit. Earlier results keep their original commit.

## Changes since the first baseline

[Retest these](../how-to/review-candidate.md#retest-what-changed) even if you reviewed the first baseline.

| Area                          | PRs                          | Change                                                                                                                                                           |
| ----------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Moving blocks                 | #124, #127                   | Up, Down, `deepb move` and its route swap two blocks. Later blocks no longer close up                                                                            |
| Editing blocks                | #121–#123, #128              | An edit sends only the fields you changed. Unapplied text returns with its day, and Save asks you to apply or cancel it first                                    |
| Lost replies                  | #130, #136                   | The planner recognizes its own save, move or repeat when only the reply was lost. Repeating again adds only the missing dates                                    |
| Daily notes                   | #137                         | The cursor stays in place while you type                                                                                                                         |
| Pop-up editor and midnight    | #131, #132                   | The pop-up stays with its day. Text left open when a day ends can move to today                                                                                  |
| Planner messages and gestures | #117, #118, #122, #125, #133 | Past-day drafts, notifications over the save controls, save errors, Escape during a drag, cancelled fixed blocks and stale plans in the Spanish terminal planner |
| Other fixes                   | #110–#116                    | Saved limits, search, calendar files, the inbox and context hints                                                                                                |
| Dependencies and checks       | #119, #120, #126, #139       | Current `main` with its dependency updates, Knip and steadier accessibility tests                                                                                |
| Release packages              | #140                         | The Release workflow compiles with plain Cargo. The app is unchanged                                                                                             |

#100, #129, #134 and #138 change documentation only.

## Evidence

Each result belongs to the commit in its row. Between `d56fae1` and the source commit, the app changed only by an icon library update. The Rust code is the same from `4087093` on.

| Check             | Commit           | Result                                                                                                                                                   |
| ----------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI                | `d7e7896`        | [All jobs passed](https://github.com/frangonf/deepblock/actions/runs/51393536793): workflow lint, Rust lint, Rust tests and desktop UI                   |
| PR checks         | 104 PR heads     | The latest run of every job passed, or was skipped for a change to documentation only. 55 PRs are drafts. No reviews have been submitted                 |
| Merge into `main` | `d7e7896`        | No conflicts with `372e3fd`                                                                                                                              |
| UI tests, Linux   | `7151205` (#139) | 177 unit tests passed. 123 browser tests passed and 1 was skipped                                                                                        |
| Rust tests, Linux | `4087093` (#136) | 267 passed, 1 ignored                                                                                                                                    |
| Hands-on review   | `d56fae1` (#137) | No open findings. See [what it covered](#hands-on-review)                                                                                                |
| Upgrade, Linux    | `d56fae1` (#137) | Data from `main` at `a555cfe` opened with identical plans and notes, and kept an edit after a restart. **Going back failed**, as described below         |
| Linux packages    | `a8cbc41` (#139) | Built locally with the settings from #140: three `.deb` files and a tools archive. The packaged desktop app passed its startup test in a virtual display |

**Going back.** `main` could not start on upgraded data and refused its export. Keep a backup from before the upgrade.

### Hands-on review

The steps were scripted in Linux Chromium with made-up plans, so a person should still try the app. They covered:

- edits in two windows, simultaneous saves, lost replies, moves and repeats
- midnight, notes, keyboard use, partial restore and calendar import
- backups, data replacement and a forced stop
- Spanish pages and a phone-sized screen

The terminal planner got a brief look on #136. Reviews on December 23 found six issues, fixed in #130–#133, #136 and #137.

### Not tested

- macOS, in any form
- Installing, upgrading or removing the packages
- The Release workflow on GitHub since #140
- Ordinary use of the desktop window. Only its startup was tested, and three optional native tests were skipped
- Screen readers and touch hardware
- Real personal data

## First baseline

The December 14–18 review targeted [`dc169d9`](https://github.com/frangonf/deepblock/tree/dc169d96c1056f52c07c8313c620e20b421a35c1), the top of #99, with 73 PRs. These results belong to that commit.

| Check          | Result and limits                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack          | GitHub reported successful checks on 73 heads, including docs-only checks. 55 PRs were drafts. No submitted reviews were recorded. [Candidate CI](https://github.com/frangonf/deepblock/actions/runs/49008772984) passed.                                                                                                                                                                                              |
| Source         | Replaying the 73 diffs in dependency order on the original base matched all 460 exported files. The Actions update passed a separate dry run. The final integrated commit still needs testing.                                                                                                                                                                                                                         |
| Recovery       | Four Linux tests passed across `candidate_recovery` and `planning_baseline`. The upgrade rehearsal used the earlier [`f1fc125`](https://github.com/frangonf/deepblock/commit/f1fc125b02e8e1060d847de15a78528f4911b799) server and disposable data. Coverage included export, replacement, recovery, restart and retry after process termination. Shipped installer upgrades and physical power loss remain unverified. |
| Responsiveness | Linux Chromium with 96 blocks and 32 revisions recorded median calendar and history times of 150 ms and 117 ms. With 128 revisions one late save reached 684 ms. See [benchmark methodology](../testing.md) before comparing runs.                                                                                                                                                                                     |

[Release checks](../project-analysis/v1-readiness.md#before-stable-distribution) lists what a stable release still needs.
