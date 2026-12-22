# Calendar Ingestion (`.ics` / WebCal)

**Week and month support local files and one-time read-only feeds.** Use Fetch once to load a trusted HTTPS or WebCal URL. The client requests HTTPS without credentials, redirects or referrer. The provider must allow the browser origin. A feed URL may contain a private token. DeepBlock keeps it in memory only. Re-fetch manually to refresh. The availability calculation excludes existing blocks and imported events, including all-day events. Adjust the daily window and choose an eligible task for a proposal. A cross-day copy leaves its source intact. No recurring background fetch or automatic multi-day move is enabled. Open a local .ics file up to 2 MiB. A short-lived worker uses ical.js to expand the visible week or month, with a five-second timeout and limits on iterations and output. Floating local times, UTC, embedded timezone definitions, all-day dates, recurrence rules and exclusions are supported. Moved occurrences appear at their new time, including those moved from another week. Cancelled occurrences are left out. An invitation to a single date appears without its series. Include VTIMEZONE for named zones. Leaving Week drops the file. A user can explicitly copy an occurrence into a new planner form, review it and save a separate draft. The file is never uploaded.

## Large estimates

A task estimate can exceed the duration of a single block. Choose an estimated task and expand Preview sessions across days. The calculation subtracts saved, non-cancelled blocks linked to the task in the visible period. It proposes up to one session per available day, skips past times and respects existing blocks, loaded events and the selected hours. Sessions fit the planner's configured bounds and the full editor's 15–480 minute range. A short remaining estimate may round up to the minimum. The remaining estimate is shown when the period lacks capacity. These times are alternatives to the individual day links. Open and save each proposal separately. Unsaved drafts and linked work outside the visible dates are excluded.

The remaining sections describe the proposed subscription and grid workflow. Calendar feeds are optional context for the integrated planner. Apply the [product principles](../project-analysis/mindful-self-direction.md); connecting an external calendar is not required to plan or reflect.

## Why this document exists

Meetings may already live in Google/Outlook/iCloud calendars. Showing them in DeepBlock helps users judge available capacity and revise a plan with its constraints visible. This spec defines how external calendar events enter DeepBlock **read-only**, without OAuth, webhooks, or cloud infrastructure.

## The core guardrail

External events are a **read-only overlay — never blocks inside revisions**.

- revisions record _your_ deliberation; the overlay records _the world's constraints_
- ingested events must never mutate revision history or pollute plan-vs-reality variance
- refreshing, staling, or removing a feed changes nothing in any revision
- review compares chosen DeepBlock commitments with voluntary feedback and available activity evidence; overlay events remain context
- unused calendar space remains neutral; feed import does not automatically fill it or schedule backlog tasks

This is the single most important decision in the document. Every future contribution must preserve it.

## Source model

- the user pastes a private `.ics`/WebCal URL into Settings (Google "secret address in iCal format", iCloud subscription URL, any `webcal://`/`https://…​.ics` endpoint)
- the Rust server fetches and caches each feed on a configurable interval (default 15 minutes), plus a manual "refresh now"
- failures degrade gracefully: serve the last good cache, show a stale indicator in the UI, never block the planner

## Parsing requirements (RFC 5545)

- use a proven Rust crate (`icalendar-rs` or the `ics` family) — do not hand-roll the parser
- must support: `VEVENT`, recurring events (`RRULE`/`EXDATE` expanded to concrete occurrences for the visible window), timezone and DST shifts, all-day events
- occurrence expansion is bounded to a fetch window of today ± `lookahead_days` (default 7)

## Rendering

- overlay events render on the Schedule-X grid via its events-service as a **separate, read-only event source**
- visual treatment: hatched/locked styling, clearly distinct from DeepBlock blocks; not draggable, not resizable, not editable
- creating a block on top of an overlay event shows a soft overlap warning — the user decides, DeepBlock does not hard-block

## Configuration

`config.toml` gains a `[calendar]` section:

```toml
[calendar]
poll_interval_minutes = 15
lookahead_days = 7

[[calendar.feeds]]
name = "Work"
url = "https://calendar.google.com/calendar/ical/…/basic.ics"
enabled = true
```

Optional CLI surface: `deepb calendar status` / `deepb calendar refresh`.

## Deliberately rejected

- **Google OAuth + push webhooks** — per the [Google Calendar push notifications documentation](https://developers.google.com/workspace/calendar/api/guides/push), webhook receiver URLs must be publicly reachable HTTPS endpoints; `localhost` is not eligible. A localhost-first app always falls back to polling anyway. Polling a secret `.ics` URL is 10× simpler and works offline.
- **Writing external events into revisions** — violates revision-over-mutation (see guardrail above).
- **EventKit (native macOS store)** — zero-OAuth and attractive, but macOS-only; it deepens the platform asymmetry that already blocks adoption. Optional later spike on top of this overlay layer; never the only ingestion path.

## Non-goals

- two-way sync or writing back to external calendars
- free/busy negotiation or scheduling links
- OAuth token pipelines of any kind
