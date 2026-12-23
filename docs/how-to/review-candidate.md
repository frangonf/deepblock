# Review the frozen candidate

Follow these steps to test the [current baseline](../reference/review-baseline.md) with your own hands. Keep the PRs open. Record a separate result for any proposed fix.

## Get the exact source

From a parent directory, create a **new** review checkout. Leave your development checkout and any unsaved changes in place.

```sh
git clone --branch ci/release-plain-cargo https://github.com/frangonf/deepblock.git deepblock-review
cd deepblock-review
git switch --detach d7e78964b2be278362b671ce39837c6e6e0bfad6
git rev-parse HEAD
git status --short
```

Check the full commit against the baseline. The status output should be empty. Follow the [prerequisites](../../README.md#prerequisites) and [installation steps](../../README.md#install) starting **after** the clone. Install dependencies before testing offline.

## Start an isolated planner

Use mock plans and a separate browser profile. If you have existing data, save pending edits, export unsaved drafts separately and keep a [verified backup](../features/storage-portability.md) outside the live directory. Never use your only copy for recovery tests. To review with your own plans, restore that backup into the isolated dataset below. An upgraded dataset cannot be opened by the older version.

In the review checkout, build the server before setting any data directories. This keeps the toolchain on its usual paths.

```sh
mise exec -- cargo build --locked -p deepblock-server
```

In that terminal start the server with a fresh dataset. Keep the printed directory path so you can reopen it later.

```sh
qa=$(mktemp -d "$HOME/deepblock-review.XXXXXXXX") &&
printf 'Review data in %s\n' "$qa" &&
XDG_DATA_HOME="$qa/data" XDG_CONFIG_HOME="$qa/config" XDG_STATE_HOME="$qa/state" \
  DEEPBLOCK_SERVER_HOST=127.0.0.1 DEEPBLOCK_SERVER_PORT=8012 \
  DEEPBLOCK_DEV_MODE=1 DEEPBLOCK_DEV_ORIGINS=http://127.0.0.1:5175 \
  "${CARGO_TARGET_DIR:-target}/debug/deepblock-server"
```

Wait for the server to report `127.0.0.1:8012`. In another terminal at the same checkout, start the frontend.

```sh
DEEPBLOCK_DEV_LOCAL=1 DEEPBLOCK_DEV_PORT=5175 DEEPBLOCK_SERVER_PORT=8012 mise run dev:web
```

Open [the isolated planner](http://127.0.0.1:5175/planner) and check that the day is empty. If a port is occupied, pick another unused pair and update both commands, including the frontend origin. For additional clients, [target the same backend explicitly](../configuration.md) and check the dataset before editing.

Stop each process with Ctrl+C. To reopen the same dataset, set `qa` to the printed path and repeat the server command starting at `XDG_DATA_HOME`, then restart the frontend. Reuse the same ports and browser profile.

## Retest what changed

Start here if you reviewed the first baseline. Each check covers fixes made since #99.

| PRs                    | What to check                                                                                                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #124, #127             | Swap two blocks with **Up** and **Down**, then with `deepb move`. Include a gap, a cancelled block and a later fixed meeting. Only the two blocks should move.                                                          |
| #121, #123, #128       | Type in the calendar editor without applying it. Change day, view and page, zoom and reload. The text should return each time. Mark the block done in a second window, then apply the edit. The block should stay done. |
| #122, #125             | Leave a draft unsaved past midnight, then return to that day and discard it. Make a save fail and check that the error stays on its day. Press Escape during a drag.                                                    |
| #130                   | A lost reply is hard to cause by hand. CI covers it in `apps/desktop/ui/e2e/draft-recovery.spec.ts`, which drops the reply after the server saves.                                                                      |
| #131–#133              | Type in the List pop-up, press the browser's Back button, then return. Leave a block open past midnight and choose **Add to today**. Save a stale draft and check that the message leaves the buttons free.             |
| #136                   | Repeat a block, then repeat it again with more dates. Saved dates should show **Already added** and only the new ones should be added. CI covers the lost reply in `apps/desktop/ui/e2e/multi-day.spec.ts`.             |
| #137                   | Type in the middle of a saved daily note, pause until it saves and keep typing. The cursor should stay where it was.                                                                                                    |
| #110, #111, #117, #118 | Change a setting, search for a cancelled block, move a cancelled fixed block and open a stale plan in the Spanish terminal planner.                                                                                     |
| #112–#115              | Import a calendar with moved and long-running events. Fill the inbox, receive its items and send another. Send context hints from two sources.                                                                          |
| #119, #139             | Repeat [your first plan](../tutorials/first-plan.md), a backup and a restore with the updated dependencies. Check that no icon is missing or changed in meaning.                                                        |
| #140                   | Only on Debian 12 or 13, or an Apple Silicon Mac: [build the packages](../releases.md#local-packaging) and start the app. Use a disposable machine to test installation.                                                |

## Review in stack order

Review each PR against its immediate base. Use the [combined change](../reference/review-baseline.md) to check interactions across PRs. The ranges below are inclusive and follow dependency order.

| Part | PRs                        | What to check                                                                                                                                                                                                                                                      |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | #25, #10, #11, #27–35      | [Save two revisions](../tutorials/first-plan.md) offline. Reload, switch languages and edit a note in two sessions. Verify that neither draft silently replaces the other.                                                                                         |
| 2    | #36–57                     | Plan without integrations. Then test optional tools individually. Exercise recording consent, pause, lock, sleep and deletion with synthetic data. Check that plans and notes survive.                                                                             |
| 3    | #58–74                     | Move flexible work past a fixed meeting. Check the preview, undo, redo and compare versions. Try keyboard, screen reader and touch in English and Spanish.                                                                                                         |
| 4    | #78–94                     | Export text and ZIP, restore into a fresh root and compare history, feedback and Markdown after restart. Check offline saves, search, ActivityWatch failure and dense calendar timings.                                                                            |
| 5    | #95–99                     | Recover a terminal draft, interrupt a browser save and retry safely. Preview a repeat over a clock change, skip a conflict and move a block to another date. [Restore one block](recover-a-plan.md#restore-part-of-a-saved-day) and check unrelated edits survive. |
| 6    | #100, #110–#134, #136–#140 | Follow [the retest list](#retest-what-changed).                                                                                                                                                                                                                    |

Use [focused tests](../testing.md) for failures and [the recovery rehearsal](../project-analysis/v1-readiness.md#reproduce-the-checks) for upgrades. Simulate storage failure only in isolated tests. Leave a platform marked untested when the device is unavailable.

## Record the decision

Stop testing with real data if you see silent loss, a duplicate revision, a failed restore, a displaced fixed commitment, unexpected recording or an inability to plan offline. Preserve a sanitized reproducer. Keep private plans, notes, exports and recordings out of PR comments.

For each finding record the PR, commit, OS, client, steps, expected and actual behavior, severity and retest result.

Keep the candidate under review while a blocker is unexplained or a required release check has no evidence. At the end, write down:

- the commit you reviewed and the platforms you actually used
- what remains open against the [release checklist](../project-analysis/v1-readiness.md#before-stable-distribution)
- the decision: keep testing, replace the candidate or go on to release validation

Passing CI alone does not show that the app is ready for production. Continue [ordinary-use testing](../testing.md#personal-qa-across-machines) beyond this review.
