# Planner grid UX

The browser and Tauri desktop share the same React/Schedule-X planner. This document describes the shipped workspace and save behavior. The [earlier design proposal](../archived/planner-grid-ux-proposal.md) is retained as historical context; ideas in that proposal are not a list of supported features.

## Planner workspace and saving

Calendar, List and Fit day share a draft for the selected date. Adding, editing, deleting,
reordering, dragging, and resizing blocks never save the plan implicitly.
**Apply to draft** closes the block editor; **Save revised plan** commits the
first plan into an untouched bootstrap A, then appends one revision per later
save. **Draft actions** contains the optional reason and **Discard changes**.
The reason stays with the retained, date-scoped draft.
**Undo edit** reverses the last draft action, including all blocks displaced by
one move or resize. **Redo edit** (Ctrl/Cmd+Shift+Z) restores undone draft actions
while the planner stays open. Editing again or applying a new base clears redo.
**Discard changes** restores the saved plan. Existing history
is not renumbered. Compare defaults to the first nonempty revision while leaving
empty bootstrap revisions explicitly selectable.
Switching views, dates, or routes preserves each draft in per-tab session storage.
A conflicting saved plan requires explicitly applying retained edits to the latest
plan, or discarding them. Editing freezes while a save is in flight. Completion
clears only the submitted day's draft, even if browser history switches to another
day before the save finishes. Notifications appear above the save row, so they
never cover its buttons.

For an empty editable day, open **Plan actions → Use a day as a template**.
The previous day is selected initially. Choose any other saved day to preview
its final schedule. Applying the template stages one undoable edit and leaves
the source unchanged. **More actions → Duplicate block** in List opens a
prefilled editor. Both operations copy timing, label, type and next action,
with fresh identifiers and without outcomes, task links or activity data.

The compact header keeps date navigation and Add block together. The active grid
scrolls within the workspace and opens around the current time for today. Notes,
saved revision actions, and activity refresh live under **Plan actions**.
The calendar keeps the visible time when saving, zooming, or returning to a day
within the Planner. The draft status and Save action have a dedicated row below
the workspace. The zoom buttons beside Plan actions change the calendar scale
for the current Planner session.
**Show history** sits beside the Calendar and List tabs and stays open when
switching views. Calendar shows read-only revisions from oldest to newest,
with the current plan on the right. The view opens on the current plan, and
you can scroll left to see earlier revisions. When the columns overflow,
**Earlier revision** and **Current plan** move between them. The columns share
the same hours, vertical scroll, and zoom. For long histories the calendar keeps
all headings in place and renders the visible schedules and their immediate
neighbors as you scroll. Dense historical columns render the visible hours
with a margin above and below. The active calendar stays mounted with every
block available to the keyboard. With the revision area focused, use
the arrow keys to scroll or Escape to close history and return to the toggle.
If the day has no earlier saved revisions, the planner says so. Artifact links
remain saved-block metadata: save or discard draft changes before managing them.
Today and future days support draft editing and saving. Past days remain read-only.
If a day ends with unsaved changes, return to it to review or discard them.

Press **/** in the calendar or open **Plan actions → Jump to block**. Filter
by draft label, next action or 24-hour start time. Use the up and down arrows
and Enter to focus a result. On editable cards, use the arrows to move focus,
Home or End to jump across the day, and Enter to edit. Alt with an arrow
moves the block and adding Shift resizes it. Press **H** for history or
**R** to review changes. Typing in a field leaves these shortcuts inactive.

The grid follows loaded or changed display hours, pixel scale, snapping interval,
and 12/24-hour format. Structural changes recreate the calendar runtime and close
its inline editor without discarding staged blocks. Block creation also works on
plain HTTP LAN origins, using cryptographic random identifiers when the browser's
secure-context-only UUID API is unavailable.

In List, **More actions → Up** and **Down** swap a block with its neighbor. The pair keeps the time it already spans and the rest of the day stays in place. `deepb move` and the move route do the same. They skip cancelled blocks.

Dragging or resizing a block previews where it and affected blocks will land.
Scrolling during a drag keeps the selection aligned with the time under the
pointer. On touch screens, swipe over the grid or a block to scroll. Hold briefly
before dragging to create or move a block, or hold its lower edge before
dragging to resize. Releasing a move or resize stages the change
without opening the editor. A newly selected interval becomes a draft block
when the editor is applied. Moves and resizes shift overlapping flexible blocks. An edit that would displace a fixed commitment is rejected.
Preview and server both order
equal starts by label (Unicode code-point order); identical labels keep their
input order. Cancelled blocks neither consume ripple time nor displace other
blocks. Invalid times and cascades extending past 24:00 are rejected without
changing the retained draft. A block may end exactly at midnight.

Applying an edit sends only the fields you changed, so a status or time saved elsewhere while the editor was open is kept. Apply or cancel an open edit before saving. Save leaves the editor open and returns to it when it holds changes that are not in the draft.

Changes typed in the calendar's editor stay in this tab when you switch day, view or page, zoom or reload. The editor reopens with them when you return to that day's calendar. Untouched fields show the block as it is now. The pop-up editor behind **Add block**, List and Fit day follows the same rule. It belongs to the day it was opened on, so the browser's Back button closes it and returning to the day reopens it. If the block was deleted elsewhere, the editor says so and keeps your text. Closing the tab discards unapplied text.

If a day ends while a block is open, the planner shows the text you had not applied. **Add to today** opens it as a new block at the next free time. **Discard text** removes it. Until then it counts as unsaved work when you import data.

The inline editor renders through a portal outside calendar panels. It receives
keyboard focus, grows to 42rem when space permits, and uses the available width
with a 16px viewport margin on narrower windows. Scheduling fields appear first,
and **Block details** expands the remaining fields. Field pairs follow the actual
form width rather than a window breakpoint; controls shrink and action buttons
wrap without horizontal scrolling. Placement uses the rendered editor dimensions,
and vertical scrolling is retained only when needed to fit the viewport. The
editor follows its block while scrolling or resizing. If the block leaves the
visible grid, the editor docks at the viewport edge and keeps the typed fields.
Invalid edits remain open with their field values and a message. Escape closes
the editor and a click outside dismisses a clean editor.
Tauri windows can shrink to 480 × 480 logical pixels and use the shared compact
navigation and horizontally scrollable revision columns.

Theme values live in `apps/desktop/ui/src/themes.css`; foundations and component
rules live in `apps/desktop/ui/src/index.css`. The shared
[Design System v1](../design-system.md#react-theme-implementation) starts with
rust/dark and separates paired action fills/text from keyboard focus and status
roles. Core controls and calendar library colours consume these roles. Calendar
blocks use a type-coloured edge alongside explicit type/status labels; changed
blocks add a dashed warning edge and an accessible unsaved label. Revision save
errors remain visible beside the save controls, retaining the draft and reason
for retry. The version is available in Settings.

## Workspace consistency

The planner, Compare, Review, Reality, and Notes share URL-backed day
navigation (`?date=YYYY-MM-DD`). Sidebar navigation keeps that day, and malformed
or impossible URL dates fall back to today. Today and future days support draft editing and revision saves. Historical plans stay read-only;
activity audits remain available for today only. Comparisons load the selected
day rather than silently comparing today's revisions.

Calendar blocks adapt their content to their actual rendered height: small blocks
show a label and compact time, medium blocks add the time range, and larger blocks
add type, status, and next action. Full details remain available in the accessible
label and editor. Tab to an editable block and press Enter or Space to edit;
Escape closes the editor and restores focus. Whole-hour time labels take priority
over half hours; quarter-hour labels are hidden without changing grid snapping.
Outside text fields and dialogs, use **C** to add a block, **T** for today, and
**J** or **K** to move to the next or previous day. Use **Ctrl/Cmd+S** to commit
the draft or **Ctrl/Cmd+Z** to undo its last edit.
The day summary reflects the current draft, excludes cancelled blocks from planned
and focus time, and counts completed blocks separately.

Draft status counts affected blocks rather than individual editing gestures.
Returning every block to its saved value, or cancelling a newly created block,
clears the unsaved state without creating an unnecessary revision.

## Capture and completion loop

Choose today or a future date in Backlog to schedule an open task. The draft
uses the task ID as a reference and its label as the initial block name. Backlog
shows saved, non-cancelled blocks for the selected date. Follow the link to
the block in List and back to the task. After marking a block done and saving,
choose **Complete linked task** for a pending task or **Complete task** for
one already in progress. Task completion remains explicit. Deleting a task
leaves the block and its historical reference intact. Applying it stages the block in the selected plan draft;
no plan revision is written until the user selects **Save revised plan**. The
planner list can mark an active block done or reopen it with one action; both
changes use the same explicit draft and revision save flow. A done status by
itself does not count as observed duration or focus evidence in Day review.

Day review also offers **Record outcome** for today and historical days: optional
actual minutes (0–1440), self-rated focus (1–5), and completion. This is an explicit
feedback save, not a schedule revision. It annotates the active head without
changing start, duration, type, planned status, or earlier revision snapshots.
Unchanged form fields are omitted so unrelated concurrent feedback survives;
clearing a populated field removes its recorded value. Completion is stored
separately from planned status in `metadata.outcome_completed`; it does not supply
duration/focus coverage. When no explicit completion annotation exists, legacy
`done` status still displays as completed; clearing the annotation restores that
fallback without changing planned status.
Future dates and cancelled blocks cannot receive outcomes.

Notes autosave after a short pause (750 ms) and flush queued edits when changing
dates or leaving the editor. **Saving**, **Saved**, and **Save failed** describe
the selected day; failed text stays recoverable with **Retry save**. The per-tab
recovery buffer survives route changes and reloads until the submitted text is
acknowledged. A late acknowledgement cannot discard newer edits, and older
in-flight reads cannot replace acknowledged text in the query cache. Notes do not
create plan revisions. Closing the tab may discard recovery storage; browsers
warn while unacknowledged note text remains, including outside the Notes page.

The rationale, implementation summary, compatibility choices, and deferred work
are recorded in [Core planning trust](core-planning-trust.md).

## Audit follow-up (October 2026)

Future days use the same explicit draft-save flow as today. Saved-history undo,
redo, standalone revision creation, and activity audits still target today;
the Plan actions menu explains this scope when viewing another date.
ActivityWatch always shows today's activity, explicitly independent
of the selected plan date. Sidebar navigation preserves the plan date through
that page. Activity timestamps follow the configured 12/24-hour preference;
textual dates use an unambiguous month name, while native date inputs retain
platform formatting.

Review displays “Not assessed” instead of variance zeros when there is no
recorded evidence. Compare explains why a day with fewer than two revisions
cannot be compared. The empty backlog uses one capture prompt; populated lanes
use three columns from the medium breakpoint. Help describes the actual task
flows and the shared Focus/Reflect switch. Focus shows current and upcoming
blocks on today’s plan. Actions still require an explicit save. A skip link focuses the main content for keyboard users.

Fast coverage lives in `src/pages/audit-regressions.test.tsx` and
`src/lib/display-date.test.ts`. These run under the existing Vitest/jsdom setup;
the planner regression mocks only the third-party calendar renderer, while
exercising the real draft, dialog, and save flow. This is component coverage,
not proof of calendar drag behavior or native desktop rendering.

## Seeing the day

Use Fit day for a chronological overview of live commitments and gaps. Each bar shares a scale from the earliest start to the latest end. Select a row to edit it in the same draft. The expand button beside the date hides navigation and supporting tools until toggled again. A running or paused recorder keeps its header indicator. Calendar keeps the detailed timeline and List keeps reordering controls.

## Quick entry

Add block suggests the next gap that fits the default duration, from the current minute today or 09:00 on future dates. It considers the local draft within configured hours. When no gap fits, choose the time manually. Type a label with a trailing 24-hour range such as `Write proposal 9–11` or `Leer 14:15-15:00`. Select the time suggestion to use the range or leave the label literal. Block details contains status, rating, artifact path and next action. Apply to draft and save separately.

## Inspect a revision

Select the unsaved change count to see the before and after times, including displaced blocks outside the visible hours. Show history in Calendar places the saved plan beside the draft. Review changes opens a timeline of versions. Pick a destination and an earlier baseline to see changes by block identity, with the reason for the destination when available. It starts with the latest pair. Drag the slider or use the arrow keys, Home and End to move between snapshots, including the original plan. Previous follows the selection. Choose an earlier baseline to hold it while advancing. The upper and lower strips show scheduled times before and after the change. Select a changed block name to highlight its path. Cancelled blocks stay out of the time strips. View schedule shows the selected plan, including unchanged blocks. The timestamp is when the revision was created. Compare still defaults to the first nonempty version and latest saved plan. Browsing either view is read-only. Timing changes include the amount moved, shortened or extended.

### Try more than one plan

After an edit, open **Alternatives** beside the view controls. Give the draft a name and choose **Keep a copy**. Continue editing or choose **Return to saved plan** to try another approach. Compare a copy against the saved plan, working draft or another copy. Switching requires a copy of the current draft so you can get it back. **Use as draft** reopens the selected operations, reason and grouped undo history. Only the usual **Save revised plan** action commits that draft.

Copies belong to this day and dataset in this tab. They survive a reload, stay outside the database and exports, and can disappear when the tab closes. Delete individual copies with confirmation. After a change to the saved plan, earlier copies remain available for comparison only.

### Restore an earlier schedule

In **Review changes**, select an earlier saved version and choose **Preview restore**. The preview compares the current saved plan to the proposed new revision. Check the removed blocks as well as time changes. **Back to history** leaves the plan alone. **Save as new revision** appends the previewed schedule once and records its source. Existing versions remain available. Save or discard the current draft first. Past dates stay read-only.

A restore cannot move, remove or overlap a current fixed commitment. Shared blocks keep current attachments and voluntary feedback. Blocks absent from the source remain available in prior revisions. Newly restored blocks use their saved details from the chosen version. If the plan changes during preview, return to history to review the latest changes.

## Fixed time and interruptions

The interactive planner treats confirmed blocks as fixed by default. Check Fixed time on any block or clear it to explicitly allow movement. Overrides are stored as block metadata with the revision. A cancelled block can be moved even if it was fixed. Restoring its status protects its time again. A move, resize or cascading edit that would displace a fixed time is rejected before staging. Creation checks overlaps with fixed commitments. The editor offers the next gap when one fits. Flexible blocks can share time on creation. Their moves still shift overlapping blocks. Replan after an interruption can select the remaining flexible blocks in one step. Review the proposed times and add them to the draft as a single undoable change. Fixed time governs planner interactions. It does not prevent explicit deletion, external API or CLI edits.

## Adjust without dragging

Focus an editable calendar block and press Alt+Up or Alt+Down to move it by one snapping interval. Add Shift to shorten or lengthen the block. The controls announce the updated time or explain a rejected change. The editor also has an Adjust time menu with Earlier, Later, Shorter and Longer buttons. These buttons update fields until Apply to draft. Keyboard changes to a focused calendar block stage edits directly and support undo. Both paths respect fixed times.

## Recover a closed draft

After a staged edit, the planner keeps a recovery copy in local storage for this browser profile, dataset and date. Reopen the same day and choose **Recover draft** or **Delete recovery copy**. Copies across windows appear newest first. Recovery never sends a save request. A changed base requires conflict review. A failed or interrupted save keeps the checkpoint, including when a response was lost. If the plan already contains that save, the planner says so and closes the draft. Edits made after it stay for you to apply and save.

Saving, discarding or undoing the final edit removes that working copy. A storage warning means the latest edits may only exist in the open window. Recovery copies contain planning data in plain text and exclude the block's tracker evidence. They are separate from named alternatives, [terminal recovery](terminal-planner.md) and portable exports. Clearing site data removes them.

## Move or repeat a saved block

Open **Plan actions → Move or repeat a block** after saving the current draft. Move a flexible commitment to another day, or add 1–52 daily or weekly occurrences. Set an exact start, or choose **Find the first free slot** and a latest acceptable start. DeepBlock uses local calendar dates and wall times. It keeps existing blocks in place. The window applies to this proposal only.

Inspect the times, skip individual repeats or edit the proposal. A date that already has this repeat shows **Already added** and is left as it is, so you can extend a series or try again after a failed save. Each saved occurrence is independent and can be edited or deleted through the usual draft. A repeat carries the label, duration, type, next action, project, goal and time protection. Attachments, recorded outcomes and task links stay with the original. A move keeps block identity and references. Protected blocks, cancelled work and blocks with outcomes cannot move.

The local `POST /plan/schedule` endpoint previews a finite list of dates. Commit rechecks the proposal and all active plans under ordered date locks, then appends all affected heads, undo snapshots, projections and intent changes in one SQLite transaction. Conflicts require a fresh preview. A preview lists the start of each copy that already exists in `repeated`. Commit leaves those days alone and adds the rest. After a failed save the dialog checks whether the change is already there. If the server cannot be reached, preview the repeat again once it is back. A moved block will be on its new day. Later undo and revision restoration still act on one day at a time.

## Restore selected changes

In **Review changes**, select any earlier saved revision. **Choose blocks to restore** compares the current plan with that earlier version, including their recorded reasons, scheduled minutes and block counts. The first track shows the saved day. The second shows the earlier revision. Select a block name to highlight its path and compare both intervals on the same 24-hour scale.

Check the changes you want. A block present only in the earlier version can return. A block present only in the current revision can be removed explicitly. Unchecked blocks keep their current details. **Preview selection** shows the actual revision that would result, including retained outcomes and attachments on shared blocks. A time or type change clears incompatible audit data. If a partial change would overlap another block, include the related change or revise the selection. Protected times remain in place.

**Edit selection** returns to the choices. **Save as new revision** rechecks both snapshots and appends once. The existing full restore remains available through **Preview restore**.
