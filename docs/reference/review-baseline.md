# 1.0.0-rc.1 review baseline

**Feature freeze in effect since December 12, 2026.** On December 23 the review target moved from #99 to #139 to include confirmed fixes and current `main`. The freeze stays in effect until the review decision. The candidate is for local testing. Production approval remains open.

| Item                     | Frozen value                                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source commit            | [`7151205fd5167fa22d280f56f914644eb52dc63b`](https://github.com/frangonf/deepblock/tree/7151205fd5167fa22d280f56f914644eb52dc63b)                                          |
| Top of stack             | [#139, merge current main into the review stack](https://github.com/frangonf/deepblock/pull/139)                                                                           |
| Combined change          | [103 PRs, #25 through #139, compared with `main`](https://github.com/frangonf/deepblock/compare/372e3fd...7151205fd5167fa22d280f56f914644eb52dc63b)                        |
| Since the first baseline | [30 PRs, #100, #110–#134 and #136–#139](https://github.com/frangonf/deepblock/compare/dc169d96c1056f52c07c8313c620e20b421a35c1...7151205fd5167fa22d280f56f914644eb52dc63b) |
| Outside the candidate    | Proposals #12 and #13, dependency update #108 and subsequent documentation changes                                                                                         |

Several builds carry the same package version. The commit identifies the test target even if a branch moves.

## What can change

- Continue review, reproducible tests and documentation. Keep all PRs open and the frozen commits intact. Defer feature work, refactors and routine dependency upgrades.
- Put a confirmed blocker fix in a separate PR. Record its parent, reproducer, regression test and new commit. Retest the affected workflows before proposing a replacement baseline. Keep the original results tied to their original commit.
- Use local checks and normal PR CI. Hosted release QA, merges, tags and publication are separate decisions. The freeze is a project agreement. It changes no repository permissions.

## Changes since the first baseline

These need another look even if you reviewed the first baseline. [Retest the changed workflows](../how-to/review-candidate.md#retest-what-changed).

- **Moving blocks** (#124, #127). Up, Down, `deepb move` and its route swap two blocks. Later blocks no longer close up.
- **Editing blocks** (#121–#123, #128). An edit sends only the fields you changed. Unapplied text returns with its day, and Save asks you to apply or cancel it first.
- **Lost replies** (#130, #136). The planner recognises its own save when only the reply was lost, including a move or a repeat. It no longer adds blocks twice. Repeating a block again adds only the missing dates.
- **Daily notes** (#137). The cursor stays in place while you type.
- **Pop-up editor and midnight** (#131, #132). The pop-up stays with its day. Text left open when a day ends can move to today.
- **Planner messages and gestures** (#117, #118, #122, #125, #133). These cover past-day drafts, notifications over the save controls, save errors, Escape during a drag, cancelled fixed blocks and stale plans in the Spanish terminal planner.
- **Other fixes** (#110–#116). These cover saved limits, search, calendar files, the inbox and context hints.
- **Dependencies and checks** (#119, #120, #126, #139). Current `main` is merged in, with its dependency updates. Knip and steadier accessibility tests change no app behavior.

## Evidence for this baseline

| Check           | Result and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack           | GitHub reported successful checks on the heads of all 103 PRs. 55 PRs were drafts. No submitted reviews were recorded. The top merges into `main` at `372e3fd` without conflicts.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Tests           | [CI for this commit](https://github.com/frangonf/deepblock/actions/runs/51386540422) passed, including Rust and the browser suite. Locally on Linux, 177 UI unit tests passed, and 123 browser tests passed with one skipped. 267 Rust tests passed with one ignored on #136, which has the same Rust code.                                                                                                                                                                                                                                                                                                |
| Upgrade         | On Linux, `main` at `a555cfe` created a disposable dataset with five days of revised plans and a note. #137, which has the same server code, opened it with identical plans and notes, and kept an edit after restart. **Going back failed.** `main` could not start on the upgraded data and rejected its export.                                                                                                                                                                                                                                                                                         |
| Hands-on review | Repeated on #137 in Linux Chromium with made-up plans. This commit adds only the icon library update. No open findings. It covered two-window edits, simultaneous saves, lost replies, moves and repeats, midnight, notes, keyboard use, partial restore, calendar import, backups, data replacement, a forced stop, Spanish pages and a phone-sized screen. The terminal planner got a brief look on #136, which has the same terminal code. The steps were scripted in a real browser, so a person should still try the app. Reviews on December 23 found six issues, fixed in #130–#133, #136 and #137. |
| Not tested      | Native desktop windows, macOS, package installation, screen readers and touch hardware. No release packages exist for this commit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## First baseline

The December 14–18 review targeted [`dc169d9`](https://github.com/frangonf/deepblock/tree/dc169d96c1056f52c07c8313c620e20b421a35c1), the top of #99, with 73 PRs. These results belong to that commit.

| Check          | Result and limits                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack          | GitHub reported successful checks on 73 heads, including docs-only checks. 55 PRs were drafts. No submitted reviews were recorded. [Candidate CI](https://github.com/frangonf/deepblock/actions/runs/49008772984) passed.                                                                                                                                                                                              |
| Source         | Replaying the 73 diffs in dependency order on the original base matched all 460 exported files. The Actions update passed a separate dry run. The final integrated commit still needs testing.                                                                                                                                                                                                                         |
| Recovery       | Four Linux tests passed across `candidate_recovery` and `planning_baseline`. The upgrade rehearsal used the earlier [`f1fc125`](https://github.com/frangonf/deepblock/commit/f1fc125b02e8e1060d847de15a78528f4911b799) server and disposable data. Coverage included export, replacement, recovery, restart and retry after process termination. Shipped installer upgrades and physical power loss remain unverified. |
| Responsiveness | Linux Chromium with 96 blocks and 32 revisions recorded median calendar and history times of 150 ms and 117 ms. With 128 revisions one late save reached 684 ms. See [benchmark methodology](../testing.md) before comparing runs.                                                                                                                                                                                     |

## Decision after review

Keep the candidate under review while a blocker remains unexplained or a required release check lacks evidence. Record the reviewed commit, unresolved issues, platforms actually exercised and the decision to continue testing, replace the candidate or proceed to release validation. A green PR alone cannot establish production readiness.

See [review week](../how-to/review-candidate.md) for the procedure and [stable distribution checks](../project-analysis/v1-readiness.md#before-stable-distribution) for the Linux advisory, platform packaging, accessibility and upgrade requirements.
