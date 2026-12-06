# DeepBlock UI review: LLM UI smells — 2026-12-05

**Status: implementation pass recorded below.** Steps 1–3 of the suggested order and the section-title override defect are fixed in this branch. The containers-and-hierarchy pass (step 4), the AdvancedModulesStatus card and the graded Category match pills remain open, with decisions noted in the resolution record. This record reviews the shared React UI against a checklist of interface patterns that language models over-produce. It follows the [2026-10-01 interface audit](ui-ux-audit-2026-10-01.md) and is written against [Design System v1](../design-system.md), which several findings cite directly. Source references give paths relative to `apps/desktop/ui/src/`, with line numbers at commit `766fda9`. Playwright specs are under `apps/desktop/ui/e2e/`.

## Scope and method

The review reads every page, component and stylesheet under `apps/desktop/ui/src/` in full, and the hooks and library modules for the messages they surface. It also covers the unit and Playwright tests that assert interface strings, and the documents that record deliberate product choices: the earlier audit, Design System v1, the feature gap analysis and the mindful self-direction principles. Server and CLI sources were consulted where a rendered value depends on a backend data shape.

The application was not rendered, because dependencies were not installed. There is no screenshot, layout or contrast evidence, and one finding about heading size is marked unverified. No tests were run and no source files changed.

## Criteria

The checklist is the one supplied with the request, "LLM UI Smells & How to Avoid Them". Its premise is the filmmaker's rule that a camera move must be motivated by the story: an interface flourish is justified only when it orients the user, communicates state or lowers effort. It names eight patterns:

- Monospace eyebrows and tactical furniture
- Context leakage: the interface explaining its own backend or instructions
- Pulsing badges and fake telemetry for states that never change
- The default purple gradient palette
- Nested cards substituting for hierarchy
- Emoji and decorative icons
- Performative marketing copy
- The "tasteful AI" over-correction: cream paper, editorial serif, terracotta

Its closing rule: "If a design choice only exists to announce that the creator knew how to make it, delete it."

## Summary

| Check             | Result | Evidence                                                                                                                                                       |
| ----------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Motivation        | Flag   | One decorative entrance effect, which is also dead code. Several icons carry no meaning.                                                                       |
| Eyebrows          | Flag   | `Past intent` in tracked uppercase, an uppercase severity pill, `Today · live snapshot`, database identifiers under every backlog task.                        |
| Telemetry         | Fail   | "Active", "editable" and "Current plan" on the default state, a success check on every audited block, "live" on a manually refreshed page.                     |
| Leakage           | Fail   | The largest category. Tauri, the Web Notification API, "backend", "server", "buckets", `every_change`, `not-afk`, raw payload keys and a file path in a toast. |
| Copy voice        | Flag   | Buttons are plain and accurate. Descriptions drift into methodology notes and product-philosophy prose.                                                        |
| Containers        | Flag   | Every section is a card with a 26px serif heading; three nested borders in places; seven buttons per block in the list view.                                   |
| Iconography       | Flag   | Lucide only, one stroke weight, no emoji. `Sparkles`, `BrainCircuit` and `Eye` are used as decoration.                                                         |
| Purple and aurora | Pass   | No gradient, blur, glow or purple in application source. `themes.css` is the only file with colour literals.                                                   |
| Tasteful-AI trap  | Pass   | Rust on graphite is an approved direction. Light mode combines cream, terracotta and Georgia, but as a documented theme rather than a pasted aesthetic.        |

The visual foundation is restrained. Nearly all findings concern copy and labelling: backend vocabulary on screen, badges for states that are always true, one concept under seven names, and sections flattened into cards of equal weight.

## Findings

### Context leakage

The interface frequently explains its own implementation. Each string below should describe the user's task instead.

| Location                                                          | Current                                                                                                                                           | Suggested                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `pages/SettingsPage.tsx:209`                                      | "…from the shared UI. In Tauri they use the native desktop bridge; in the browser they use the Web Notification API…"                             | "Show a reminder when a block starts or ends."                                 |
| `pages/SettingsPage.tsx:250`, `:133`, `:127`                      | "packaged macOS Tauri app", "bundled toolchain", "in both the browser and desktop app", "Connecting to backend…"                                  | "Only in the macOS desktop app."; drop the client list; "Loading…"             |
| `pages/SettingsPage.tsx:145`, `:159`                              | Raw option values `every_change`, `from_now`, `empty`                                                                                             | "Every change", "From now on", "Nothing"                                       |
| `pages/SettingsPage.tsx:165`                                      | "Timed-strategy grace minutes": a configuration key used as a label                                                                               | "Grace period (minutes)"                                                       |
| `pages/ActivityWatchPage.tsx:97`                                  | "DeepBlock hides the explorer and skips ActivityWatch API reads until the ActivityWatch server becomes reachable."                                | "ActivityWatch is not running. Start it to see today's activity."              |
| `pages/ActivityWatchPage.tsx:135`                                 | Hostname and "running {server_version}" in the page description                                                                                   | Drop the server version                                                        |
| `pages/ActivityWatchPage.tsx:165`                                 | Raw status `not-afk` or `afk`                                                                                                                     | "At computer" or "Away"                                                        |
| `pages/ActivityWatchPage.tsx:209`, `:211`, `:244`, `:251`, `:253` | "bucket", `bucket_id`, `event_type`                                                                                                               | "browser watcher" or "window watcher"; move identifiers off the page           |
| `pages/ReviewPage.tsx:95`, `:129`                                 | "unavailable from this server", "This server does not report evidence coverage"                                                                   | "Evidence coverage unavailable."                                               |
| `pages/ReviewPage.tsx:44`                                         | Every variance `data` entry rendered as a chip: "duration source: actual_duration", "next block id: 3f9a1c2e"                                     | Render named fields, as `lib/comparison.ts` already does for Compare           |
| `components/ContextSettings.tsx:281`                              | "Identity stays unchanged. Older intent snapshots keep their recorded labels."                                                                    | Delete                                                                         |
| `pages/PlannerPage.tsx:177`                                       | "Rebase or discard your retained draft before committing."                                                                                        | Reuse the conflict wording at `components/planner/PlannerDraftControls.tsx:35` |
| `pages/PlannerPage.tsx:355`                                       | "These saved-history actions and activity audits are available for today…"                                                                        | "Undo, redo and audit apply to today's plan only."                             |
| `pages/NotesPage.tsx:20`                                          | Toast `Note ready at {path}` with the on-disk path                                                                                                | "Today's note created"                                                         |
| `components/planner/PlannerDialogs.tsx:142`                       | "Create a new revision column…": a column is one view's layout                                                                                    | "Create a new revision and choose what carries forward."                       |
| `lib/dataset.ts:34`, `:49`                                        | "Restart the backend", "Could not check dataset identity."                                                                                        | "Restart DeepBlock"; describe the check in user terms                          |
| `lib/api.ts:313`, `:321`, `lib/runtime.ts:93`                     | "only available in the Tauri desktop app", "Tauri command '…' is only available in the desktop shell."                                            | "desktop app"; omit the command name                                           |
| `App.tsx:168`                                                     | "The app will continue with manual refreshes". No manual refresh control exists.                                                                  | "Live updates are off. Reload if the data looks stale."                        |
| `hooks/use-planner-draft.ts:117`                                  | "A draft block was deleted remotely."                                                                                                             | "A block in your draft was removed in another window or by the CLI."           |
| `components/AdvancedModulesStatus.tsx`                            | A card that lists module states and offers no controls, under "Planning works independently of recording, processing, assessment and assistance." | Remove it from user-facing Settings, or move it to a diagnostics area          |

### Badges for perpetual states

These marks are true by construction, so they carry no information. A badge should appear for the exception only.

- `pages/PlannerPage.tsx:327`: `Active revision N`. The latest revision is always the active one.
- `components/planner/PlannerListView.tsx:115` (`editable`) and `components/planner/PlannerCalendarView.tsx:296` (`Current plan`): the default state on every editable day. The exception, read-only, is already stated in a sentence on the page.
- `components/planner/PlannerCalendarView.tsx:296`: a lowercase `history` badge on every history column. `components/planner/PlannerListView.tsx:125`: the block count as a badge.
- `components/planner/PlannerListView.tsx:189` and `components/planner/PlannerCalendarView.tsx:263`: `proposed` is the default status, so it appears on most blocks. Only `done` and `cancelled` depart from the default, and `done` is already shown by opacity and text.
- `pages/RealityPage.tsx:76`: a green `BadgeCheck` beside every row of a list that contains only audited blocks.
- `pages/ActivityWatchPage.tsx:93`, `:115`, `:133`: the title `Today · live snapshot`. The "today" scope was added to fix a real date-mismatch finding in the earlier audit, but the page is refreshed by hand, so "live" overstates it. `Today's activity` plus the existing scope sentence carries the same meaning. This string is asserted by a test.
- `components/review/ReviewOutcomes.tsx:82`: three "not recorded" phrases for every block without feedback. `components/review/IntentHistory.tsx:50`: "Unassigned project · Unassigned goal" on every unassigned block.

### Vocabulary sprawl

One concept is named differently in each place it appears, which makes the perpetual badges and the hedged descriptions harder to remove one by one.

- A saved revision: Active revision (`pages/PlannerPage.tsx:327`); Current plan, editable and history (`components/planner/PlannerCalendarView.tsx:296`, `components/planner/PlannerListView.tsx:115`); Plan revisions (`components/planner/PlannerCalendarView.tsx:1233`); Past intent (`components/planner/PlannerListView.tsx:378`); Earlier intent (`components/planner/PlannerCalendarView.tsx:1204`); Earlier plans and saved revisions (`components/planner/PlannerCalendarView.tsx:1270`); intent snapshots (`components/review/IntentHistory.tsx:34`, `components/DataSettings.tsx:31`).
- The activity page: Reality (navigation); Observed activity (page header, `pages/PlannerPage.tsx:406`); Activity audit (`pages/RealityPage.tsx:44`); reality data (`pages/RealityPage.tsx:25`).
- Draft, then save: `components/planner/PlannerCalendarView.tsx:1203` and `:405`; `components/planner/PlannerDialogs.tsx:36`; `components/planner/PlannerContext.tsx:14`. The save bar itself is the fifth explanation.

Settle on "revision" and "history"; make the navigation label, page title and button verb agree; explain the draft once, where the save bar already does.

### Icons without a job

- `pages/PlannerPage.tsx:364`: `Sparkles` on Revise. Revise opens a reason and carry-forward form; nothing automated is involved. It is also the only item in that menu with an icon.
- `components/planner/PlannerListView.tsx:361` and `components/planner/PlannerCalendarView.tsx:1214`: `Eye` and `EyeOff` for showing and hiding history, a visibility metaphor applied to a disclosure.
- `pages/RealityPage.tsx:90`: `BrainCircuit` before "25m computer-active", where "computer-active" is the backend field `total_active_seconds` turned into an adjective.
- `pages/ActivityWatchPage.tsx:153`, `:176`, `:189`: icons on three of the four summary cards. The fourth has none.
- `pages/BacklogPage.tsx:165` against `:170`: a double-check icon on a button labelled "Start task".
- `pages/ReviewPage.tsx:126`: a 40px icon in an empty state whose sentence already carries the meaning.
- `components/planner/PlannerListView.tsx` block rows: Up and Down are the only buttons without icons among five that have them, and Drag is a labelled button that is also the drag handle.

### Design-system rule violations

Design System v1 already states these rules, so these are corrections against the project's own specification.

| Rule in `docs/design-system.md`                                       | Violation                                                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Avoid letter-spaced uppercase for recurring labels"                  | `components/planner/PlannerListView.tsx:377` (`Past intent`); `pages/ReviewPage.tsx:147` (severity pill)                                                                              |
| Components consume roles, "instead of literal colours, palette names" | `border-sky-400/40` at `components/planner/PlannerListView.tsx:105`; `shadow-black/40` at `components/planner/PlannerCalendarView.tsx:396`                                            |
| "Motion: 140ms state transitions"                                     | `duration-300` at `components/planner/PlannerListView.tsx:374`                                                                                                                        |
| "Corners: 4px controls and blocks, 6px specimen cards, 10px modal"    | `rounded-xl` at `components/planner/PlannerContext.tsx:12`; `rounded-lg` at `components/review/MultiDayReview.tsx:32`; `rounded` on the edit form in `components/ContextSettings.tsx` |
| "Avoid unexplained symbols and decorative metadata"                   | Backlog identifiers at `pages/BacklogPage.tsx:139`; server version at `pages/ActivityWatchPage.tsx:135`                                                                               |

The entrance classes at `components/planner/PlannerListView.tsx:374` (`animate-in fade-in slide-in-from-top-4`) need a specific note. Tailwind v4 does not ship them, and neither `package.json` nor `index.css` declares a plugin that would. They most likely render nothing. Confirm in a browser, then delete them either way.

The [feature gap analysis](feature-gap-analysis.md) lists "colored percentage badges and fixed variance severities" as still needing an experience review. The graded `Category match` pills at `pages/RealityPage.tsx:83` are that item.

### Containers and hierarchy

- `CardTitle` is always a 26px Georgia `h2` (`components/ui/card.tsx`). Settings stacks seven of them at equal weight; the Review page has four section cards plus one per finding; the ActivityWatch page has eight cards. Whitespace and one size step would restore a hierarchy that the card treatment currently flattens. Help needs no cards.
- Nested borders: Compare places bordered columns and then bordered items inside a card (`pages/ComparePage.tsx:86`, `:96`); the list view stacks a revision card, a block box and bordered artifact chips; Settings boxes each switch row individually beside an unboxed number field.
- The list view gives each block seven buttons.
- Unverified, probable defect: `pages/RealityPage.tsx:75` and `pages/ReviewPage.tsx:140` pass `text-base` to shrink a `CardTitle`. `.db-section-title` (`index.css:605`) is an unlayered `font` shorthand, and Tailwind utilities are emitted in `@layer utilities`, so the override most likely loses and those titles render at 26px serif. `.planner-plan` relies on the same unlayered-wins behaviour to strip the card border, which is why it works. Check computed styles in a browser.

### Inaccurate or contradictory copy

- `components/planner/PlannerDialogs.tsx:83`: the pending label is "Saving..." on a button that says "Apply to draft". It contradicts the draft vocabulary the planner teaches everywhere else.
- `components/planner/PlannerCalendarView.tsx:408`: the inline editor's type badge reads the saved block rather than the form value, so it goes stale while the type is being edited.
- `pages/PlannerPage.tsx:120` and `pages/RealityPage.tsx:25`: the same audit request produces "Reality audit refreshed" from one entry point and "Reality data updated" from the other.
- `pages/ReviewPage.tsx:20` and `:111` against `:147`: low severity is accent-coloured in the icon and the summary tile, but info-blue in the pill. The tile reads "Med variance" beside "High variance" and "Low variance".
- `pages/RealityPage.tsx:79`: "60 minutes · focus" on a page whose pending list writes "1h 30m · Focus".
- `pages/SettingsPage.tsx:103`: a success toast that reports nothing happened.
- Unpluralised counts: "block(s)" (`pages/RealityPage.tsx:51`), "task(s)" (`pages/BacklogPage.tsx:124`) and "1 goals" (`components/DataSettings.tsx:31`).
- `pages/NotesPage.tsx:37`: "Create today's note file" on a page bound to the selected date, with a tooltip that explains the mismatch.

### Repeated caveats

The product principle that activity data is not a measure of attention is sound and deliberate. As prose, caveats about what the evidence covers recur in five places, each time in the voice of a methods section:

- `pages/RealityPage.tsx:45`
- `pages/ReviewPage.tsx:96`
- `components/review/ReviewOutcomes.tsx:76`
- `components/review/MultiDayReview.tsx:18` and `:36`
- `pages/ActivityWatchPage.tsx:157`

State the caveat once, where the number first appears, and once in Help. Related performative copy: `pages/NotesPage.tsx:47` ("the daily narrative layer behind revisions, focus shifts, and audit findings") and `components/review/MultiDayReview.tsx:18` ("Feedback is voluntary; missing entries remain unknown").

## Deliberate choices to preserve

Several items that resemble smells were introduced on purpose and are recorded as such. Tighten them; do not remove them as slop.

| Choice                                                                                        | Why it exists                                                                                            | Suggested tightening                                                                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Save bar resting text, "All changes saved" (`components/planner/PlannerDraftControls.tsx:20`) | Design System v1 specifies Ready, Saving, Saved and Failed feedback. Asserted by seven Playwright specs. | None required. At rest the full-width bar pushes the calendar down, so it could collapse when nothing is pending. |
| Notes status "Saved" (`pages/NotesPage.tsx`)                                                  | Same contract.                                                                                           | Keep the text. The static icon beside it adds nothing.                                                            |
| Field hints and the required-fields sentence (`components/planner/PlannerDialogs.tsx:36`)     | Added for the earlier audit.                                                                             | Keep the constraints. Drop the first two sentences, which repeat the draft explanation.                           |
| "Not assessed" tiles and the coverage sentence (`pages/ReviewPage.tsx:95`)                    | The product requires that missing evidence not read as a clean result.                                   | Keep the statement. Remove "from this server" and the second sentence on line 96, which is repeated elsewhere.    |
| Intent control and tooltip (`App.tsx:214`)                                                    | The earlier audit asked for an explanation of the mode switch.                                           | Describe purpose, not implementation: "Focus while you work the plan. Reflect while you review it."               |
| Palette and typography                                                                        | Approved direction: rust accent, status colours independent of the accent, Georgia headings, Inter text. | None.                                                                                                             |

Two further deliberate elements are redundant rather than wrong. `App.tsx:207` (`Workspace / Planner`), the page heading at `App.tsx:240` and the active sidebar item name the current page three times within a small area. The Notes link in the planner toolbar (`pages/PlannerPage.tsx:345`) has the same destination, date included, as the sidebar link.

Whether a header-wide control that changes no behaviour earns its place remains a product decision. The smell checklist would cut it.

## What passes

- No gradient, blur, glow or purple in application source. `themes.css` is the only file with colour literals, and status colours do not change with the accent.
- No emoji. Lucide icons, one stroke weight.
- One motion token (140ms), with `prefers-reduced-motion` honoured.
- Buttons use plain verbs: Add block, Mark done, Delete, Run audit.
- `components/planner/PlannerDraftControls.tsx:35` ("The saved plan changed elsewhere. Your edits are retained. Apply them to the latest plan or discard them before saving.") is the clearest recovery copy in the interface and a good tone baseline for the rest.
- Block reminders read "Write docs starts in 5 minutes." (`hooks/use-block-notifications.ts`): plain, specific and correctly pluralised.

## Suggested order

1. Leaked strings, perpetual badges and icons. Mechanical, with no layout risk.
2. Vocabulary pass: one name per concept.
3. Eyebrow styling and casing, the dead entrance classes and token drift.
4. Card hierarchy. Larger, because it touches layout.

## Test coverage of reviewed strings

Changing the following requires updating the tests that assert them. Unit tests are relative to `apps/desktop/ui/src/`.

| String                                                            | Asserted by                                                                                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `All changes saved`                                               | Seven Playwright specs under `e2e/` and `components/planner/PlannerCalendarView.test.tsx`                                                |
| `Today · live snapshot`                                           | `pages/audit-regressions.test.tsx`                                                                                                       |
| `0 of 1 block(s)`                                                 | `pages/audit-regressions.test.tsx`                                                                                                       |
| `Optional module status unavailable. Planning remains available.` | `pages/audit-regressions.test.tsx` and `e2e/module-independence.spec.ts`                                                                 |
| `Not assessed`                                                    | `pages/audit-regressions.test.tsx` and `e2e/design-system.spec.ts`                                                                       |
| `No recorded evidence yet`                                        | `pages/ReviewPage.test.tsx` and `e2e/design-system.spec.ts`                                                                              |
| `Active revision`                                                 | `e2e/planner.spec.ts`                                                                                                                    |
| `Show history`, `Hide history`                                    | `e2e/planner.spec.ts`, `e2e/planner-calendar.spec.ts`, `e2e/design-system.spec.ts` and `components/planner/PlannerCalendarView.test.tsx` |
| `Getting started`, `Keyboard navigation`                          | `e2e/productivity.spec.ts`                                                                                                               |
| `Save a revised plan` (Help heading)                              | `pages/audit-regressions.test.tsx`                                                                                                       |
| `Past plans are read-only`                                        | `pages/audit-regressions.test.tsx`                                                                                                       |
| `Recent active windows`                                           | `pages/audit-regressions.test.tsx`                                                                                                       |
| `Apply to draft`                                                  | Eight Playwright specs and `pages/audit-regressions.test.tsx`                                                                            |

## Resolution record

One row per finding item, following the 2026-10-01 audit. Steps 1–3 were fixed in this branch; the labelled open items await the decisions recorded after the table.

| Finding                                              | Resolution                                                                                                                    | Tests updated                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Settings: notification description                   | Replaced with “Show a reminder when a block starts or ends.”                                                                  | —                                                           |
| Settings: macOS/client list/“Connecting to backend…” | “desktop app” wording; client list dropped; “Loading…”                                                                        | —                                                           |
| Settings: raw option values                          | Named labels for copy modes (All blocks, Blocks from now on, No blocks) and strategies                                        | —                                                           |
| Settings: “Timed-strategy grace minutes”             | “Grace period (minutes)”                                                                                                      | —                                                           |
| ActivityWatch: unavailable card                      | “ActivityWatch is not running, so there is no activity to show.”                                                              | —                                                           |
| ActivityWatch: server version                        | Removed from the page                                                                                                         | —                                                           |
| ActivityWatch: raw status                            | “At computer” / “Away”                                                                                                        | —                                                           |
| ActivityWatch: bucket identifiers                    | Watcher language; `bucket_id`/`event_type` lines removed                                                                      | —                                                           |
| Review: “from this server”                           | “Evidence coverage is unavailable.”                                                                                           | —                                                           |
| Review: variance data chips                          | Named facts via `lib/variance.ts` instead of raw record keys                                                                  | `pages/ReviewPage.test.tsx`                                 |
| ContextSettings: identity sentence                   | Deleted                                                                                                                       | —                                                           |
| PlannerPage: “Rebase or discard…”                    | Shares the draft-conflict wording of `PlannerDraftControls`                                                                   | —                                                           |
| PlannerPage: today-scope sentence                    | “Revise, undo, redo and audit apply to today only. …”                                                                         | —                                                           |
| NotesPage: path toast                                | “Today’s note created”                                                                                                        | —                                                           |
| PlannerDialogs: “revision column”                    | “Create a new revision and choose which blocks carry over.”                                                                   | —                                                           |
| lib/dataset: recovery messages                       | “Restart DeepBlock, then reload this page.”; plain wording for the identity check                                             | —                                                           |
| api/runtime: “Tauri” wording                         | “desktop app”; command names omitted from messages                                                                            | —                                                           |
| App.tsx: “manual refreshes”                          | “Live updates paused. Reload the page if the data looks stale.”                                                               | —                                                           |
| use-planner-draft: “deleted remotely”                | “removed in another window or by the CLI”                                                                                     | `src/hooks/use-planner-draft.test.ts`                       |
| AdvancedModulesStatus card                           | **Open** — kept pending the product decision recorded below                                                                   | —                                                           |
| Badge: “Active revision N”                           | Removed; the e2e flow anchors revision identity on `data-revision-id`                                                         | `e2e/planner.spec.ts`                                       |
| Badge: `editable` / “Current plan”                   | Removed; read-only guidance remains a page sentence                                                                           | —                                                           |
| Badge: `history` and block-count                     | Removed                                                                                                                       | —                                                           |
| Badge: `proposed` status                             | Markers only for `done` and `cancelled`; event titles unchanged                                                               | —                                                           |
| Reality: BadgeCheck row icon                         | Removed                                                                                                                       | —                                                           |
| Badge: “Today · live snapshot”                       | “Today’s activity”                                                                                                            | `pages/audit-regressions.test.tsx`                          |
| ReviewOutcomes/IntentHistory placeholder text        | One “No outcome recorded” line; associations shown only when set                                                              | —                                                           |
| Vocabulary: saved revision                           | “Revision N” plus a “Plan history” panel and dialog                                                                           | `PlannerCalendarView.test.tsx`, `e2e/design-system.spec.ts` |
| Vocabulary: activity page                            | “Reality” navigation and title, “Activity audit”, “Activity audit updated”                                                    | —                                                           |
| Vocabulary: draft explanations                       | Removed from the inline editor and context card; the save bar remains the single explanation                                  | —                                                           |
| Icon: Sparkles on Revise                             | Removed                                                                                                                       | —                                                           |
| Icon: Eye/EyeOff on history toggle                   | Removed; text buttons keep their labels                                                                                       | text selectors unchanged                                    |
| Icon: BrainCircuit chip                              | Removed; “Active …” stays as text                                                                                             | —                                                           |
| Icon: ActivityWatch summary cards                    | Removed for consistency across the four cards                                                                                 | —                                                           |
| Icon: double-check on “Start task”                   | Removed                                                                                                                       | —                                                           |
| Icon: Review empty state                             | Removed                                                                                                                       | —                                                           |
| List-row button icons                                | Chevrons added to Up and Down for consistency                                                                                 | —                                                           |
| DS: letter-spaced uppercase                          | Eyebrow “Past intent” became plain-case “Plan history”; severity pill plain case                                              | —                                                           |
| DS: literal colours                                  | `border-sky-400/40` → `border-accent/40`; editor shadow comes from the token rule                                             | —                                                           |
| DS: motion / entrance classes                        | `animate-in fade-in slide-in-from-top-4` confirmed absent from built CSS and deleted with `duration-300`                      | —                                                           |
| DS: corners                                          | `rounded-[var(--db-radius)]` on the context panel, multi-day rows and the context form                                        | —                                                           |
| DS: decorative metadata                              | Backlog identifiers and the server version removed                                                                            | —                                                           |
| Graded “Category match” pills                        | **Open** — left for the experience review; decision recorded below                                                            | —                                                           |
| Section-title override defect                        | `.db-section-title` moved into `@layer components`; verified in Chromium (26px → theme `text-base`) with `.planner-plan` kept | —                                                           |
| Card hierarchy, nested borders, seven block buttons  | **Open** — step 4 layout pass, planned with before/after screenshots                                                          | —                                                           |
| Copy: “Saving…” on Apply to draft                    | “Applying…”                                                                                                                   | —                                                           |
| Copy: inline editor type badge                       | Reads the form value instead of the saved block                                                                               | —                                                           |
| Copy: audit toast disagreement                       | Single “Activity audit updated” from both entry points                                                                        | —                                                           |
| Copy: low severity colour and “Med variance”         | Info role everywhere; “Medium variance”                                                                                       | —                                                           |
| Copy: “60 minutes · focus”                           | `formatMinutes` and formatted type labels                                                                                     | —                                                           |
| Copy: no-op success toast                            | Warning toast reporting the plain outcome                                                                                     | —                                                           |
| Copy: unpluralised counts                            | `plural()` for block, task and settings counts                                                                                | `pages/audit-regressions.test.tsx`                          |
| Copy: NotesPage date wording                         | “Create today’s note” with “Available for today only.”; creation stays today-only because the API takes no date               | —                                                           |
| Repeated caveats                                     | Stated once on the Reality audit card and once in Help                                                                        | —                                                           |

### Open decisions

- **AdvancedModulesStatus card.** Keep, remove, or move to a diagnostics surface. Removal deletes the only visible statement that planning works while optional modules are off or broken; the string is pinned by `pages/audit-regressions.test.tsx` and `e2e/module-independence.spec.ts`. Kept as-is until decided.
- **Graded “Category match” pills.** The [feature gap analysis](feature-gap-analysis.md) assigns the coloured percentage badges to an experience review. Neutralising now would drop the colour grading (keep the number) and avoid presenting a heuristic as a verdict; leaving it keeps at-a-glance scanning until the review decides thresholds. Left as-is until decided.
