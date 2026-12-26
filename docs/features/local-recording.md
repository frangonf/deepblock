# Desktop observations

In the desktop sidebar, open Recording. Collection starts off every launch. Optionally enter comma-separated, case-insensitive exact identifiers before choosing Start local recording. Pause and resume begin separate observation epochs. Stop ends the session. Hiding the desktop window keeps an active session running. Quit ends it. The header indicates an active, paused or unavailable session.

The macOS adapter requests the frontmost bundle identifier from NSWorkspace. Linux X11 uses /usr/bin/xprop to read the active window class. Wayland is unsupported. No window titles, URLs, text, screenshots, audio or input events are requested. Fixed commands run with a three-second timeout. The desktop samples roughly every 15 seconds. Exclusions leave the identifier empty. A missing identifier, clock jump, long gap, application transition or session boundary yields unknown time. The timeline only covers intervals between samples and cannot measure attention.

The desktop owns observations.sqlite3 in its local app data directory. This separate SQLite file uses local filesystem protection and contains plaintext identifiers, dataset generation, session UUID, sequence, elapsed milliseconds and UTC timestamps. Only Tauri commands serve these records, scoped to the current dataset and a single local day. Portable planning exports omit them. Choose one through seven days for each new session. Existing samples keep their original retention, with seven days for legacy rows. Expiration runs on access, including writes. Remove interval asks for confirmation and deletes both endpoints within the current dataset. Adjacent spans may lose those endpoints. Linux also skips foreground collection when logind reports the session locked or idle. Where no hint is available, a foreground identifier still cannot establish presence. Delete observations stops recording and deletes records across all datasets. Deletion does not erase filesystem snapshots or external backups.

The API's optional module registry still describes server processors. Desktop observation status is independent. A failed sample has no planning write path. ActivityWatch remains a separate optional source.

## Isolated test

The ignored synthetic_x11_foreground test requires a private Xvfb display with an xmessage window on _NET_WM_DESKTOP 2 selected as _NET_ACTIVE_WINDOW. Never point it at a live user desktop. The default Rust tests exercise pause, deletion, stale epochs and dataset separation using temporary storage. UI tests cover interval boundaries and unknown coverage.

## Project context

X11 also reads the window's numeric workspace when supplied by the window manager. Sticky windows, missing properties and macOS produce app-only context. The timeline groups stable observations by exact app and workspace. Switching workspaces breaks the interval even if the foreground app stays the same.

In Automatic project context, associate a source with an existing project. Rules are local to the current dataset and immediately reclassify matching retained samples. Original observations and plans stay intact. Unassign to clear a rule. The mapping retains the source identifier, project ID and change time until cleared or all observations are deleted. Missing projects are unresolved. Apps that host multiple repositories on the same workspace need more specific context before they can be distinguished.

## Reflection

Desktop Review compares adjacent samples with the immutable intent effective at the time. A single planned project must cover the interval, with the same intent version and block at both ends. Competing blocks, switches, missing mappings, missing samples inside the observation window and changed intentions are unresolved. There is no extrapolation before the first or after the last sample.

Inspect the samples and intent version behind each comparison. Correct the current app mapping in Recording to recompute the comparison or open a voluntary reflection in Notes. Project matches and differences are deterministic context clues. They cannot establish productivity, focus or task completion.

## Review work context

Open **Review → Review work context** and choose the whole day or a saved block. The timeline shows the latest saved plan. A block selection limits observations to that time and shows the full times of overlapping events. If the selected block moves or disappears, choose a period again. For the intention in force at the time, use the separate reflection comparison.

- **Calendar** accepts a local [calendar file](../how-to/preview-calendar-events.md) up to 2 MB. Loading a file reads the selected date and creates no plan entries. All-day events remain visible for any period. Closing the panel or switching dates clears the file.
- **Foreground** appears on desktop for retained stable intervals. The rows show the original source, including any Git, tmux or editor alias, sample IDs, workspace when available and the current project mapping. Switches and missing observations stay unknown. Times outside the sample window are unmeasured. On a clock-change day, inspect the raw timeline in Recording.
- **Find references in the saved daily note** shows matching lines only. It checks exact `[[block:YYYY-MM-DD/id]]` and `[[project:id]]` links for visible blocks and mapped sources. A meeting heading such as `## 09:15 Design review` matches a timed event by time and title only. This can match a different meeting with the same title. Open Notes to read a line in context. Changing the selected period hides the references.

Review never starts recording, saves a copy of the timeline or writes to a plan or note. A time overlap or reference cannot establish attendance, focus or completion.

## Optional workspace assistance

In desktop Focus mode, choose Pin for 15 minutes on a current, saved block to show the intention and next action in a small always-on-top window. This manual action works independently of recording. The native executor checks the current dataset and saved block against the loopback server and refuses stale or unsaved targets. It never activates other applications, changes projects, closes documents or modifies the plan.

Choose Unpin intention in either window or close the card to reverse the action. Only one card is allowed. Every ten seconds the executor rechecks the block, dataset, and elapsed time. It removes the card after a change, connection loss, block end or fifteen minutes. Closing a card is final until the next explicit request. Window manager support for always-on-top varies.

On Linux, set DEEPBLOCK_TEST_FOCUS_CARD=1 when running the Tauri E2E suite to include a pin and undo check against an isolated embedded server. The extra fixture is opt-in so the base native smoke test remains compatible with older builds.

## Optional context adapter

For one foreground application per recording session, enter its exact identifier, such as kitty. First test with a dedicated terminal window and a single visible tmux client. Run one producer explicitly from a trusted checkout. The producer runs independently of the recorder. Stop it with Ctrl+C. Keep the local rules file outside the repository.

```sh
mise exec -- node scripts/work-context.ts kitty tmux /path/to/local-rules.json
mise exec -- node scripts/work-context.ts kitty git /path/to/local-rules.json
```

Run one of them per foreground app. Rules are an array such as `[{"root":"/absolute/current/directory","alias":"personal"}]`. Git mode observes only the command's checkout and optionally matches an exact branch field. Tmux mode compares the current pane path to a root without executing anything there. It cannot determine the working directory on a remote host. Multiple clients and windows may be ambiguous. Only use these helpers where the producer owns that app's foreground context.

An explicitly authorized local integration can call `publish({source:'ssh',app:'kitty',surface:'pane3',alias:'work'},desktopDirectory())` from scripts/work-context.ts. The producer must check active visibility and publish every four seconds. Only use aliases. The same interface accepts nvim, vscode, browser, github, gitlab and agent signals. Those producers require separate integration. Never send titles, raw URLs, hostnames, commands, prompts or tokens.

Each source keeps its latest alias in its own file under the local desktop data directory, such as context-tmux.json or context-browser.json. A producer replaces or clears only the files of its own sources, so a terminal and a browser producer can run together. When several sources describe the same app, the newest valid hint wins. Avoid this, since the result can alternate between them. Two producers of the same source still share a file. Stop a producer before removing its file. Earlier builds used a single context.json. It is no longer read and can be deleted. DeepBlock reads it only during opted-in sampling with the matching app in front, after exclusions. Missing, pre-session, future and older-than-ten-second hints yield gaps. The combined source replaces the bare identifier for mapping. Assign it explicitly in Recording. The file is local input from trusted software, with no identity verification. It cannot establish presence or create a separate clock.

## Interpreting sessions

Review groups evidence from adjacent surfaces within the same recording session, intention and project when a switch took at most twenty seconds. The intervening interval stays unresolved. Inspect the underlying samples separately. Mark a session as project work, supporting research, other or unclassified while reviewing. These interpretations are temporary and expire when the evidence changes or the view closes. Record any lasting insights in Notes. Project changes describe transitions within a commitment. No cost, loss of focus or personal score is inferred.

## Manual workspace focus

In desktop Focus mode, expand Switch workspace under a saved current block. The experimental adapters expect [AeroSpace](https://nikitabobko.github.io/AeroSpace/commands) at /opt/homebrew/bin/aerospace or [swaymsg](https://man.archlinux.org/man/swaymsg.1.en) at /usr/bin/swaymsg in a Sway session. Use plain numeric names from 1 to 99 for both workspaces. This feature works independently of recording.

The adapter checks the saved block, dataset and current workspace before switching. It verifies the destination afterward. It never relocates windows, executes project commands or closes documents. A switch may hide DeepBlock. Use the window manager to bring it to the target workspace if needed. Review the last ten switches under Settings during this session. Undo can restore the most recent source for 15 minutes while the destination is focused. An intervening manual switch away prevents undo while elsewhere. New requests have a 30-second cooldown.

No automated interventions are enabled. A manager timeout may leave the change unconfirmed. In that case use native workspace controls. Physical validation on both managers is outstanding.

## Neovim and a dedicated tmux client

An optional Lua adapter identifies a buffer's repository by the nearest .git marker and an exact canonical-path allowlist. It writes one private alias file per pane, containing a timestamp and the alias. Other buffers and [focus loss](https://neovim.io/doc/user/autocmd/) clear the hint. The file stays local to the editor host. You can try it from a trusted checkout in a fresh Neovim session.

```lua
local start = dofile("/absolute/path/to/deepblock/scripts/editor-context.lua")
local stop = start("/absolute/private/hints", {
  ["/absolute/path/to/first-repo"] = "home",
  ["/absolute/path/to/second-repo"] = "office",
})
-- Call stop() to end the adapter before closing the session.
```

Choose the same directory for the producer. With Node from the locked toolchain, run this pipeline on a single machine. Use one producer at a time for the configured foreground application.

```sh
node scripts/editor-context.ts emit /absolute/private/hints tmux |
  node scripts/editor-context.ts receive kitty home office
```

For a standalone editor outside tmux replace tmux with direct. For a remote editor run the emit command on the editor host and pipe its stdout over an existing trusted authenticated SSH connection to the local receive command. Routes, working directories and the connection itself remain under your control. This assumes aligned clocks and a single dedicated visible terminal. The receiver takes a local app identifier and a second allowlist of approved aliases. Configure that app in Recording, then associate the resulting sources with projects.

The tmux mode requires one client and an active pane running nvim. Multiple clients, unknown aliases, stale hints and disconnection invalidate context. DeepBlock uses the original timestamp, so a delayed packet cannot extend the measured interval. The transport carries only alias, timestamp and pane alias. Stop the pipeline and editor adapter when finished. Do not mix multiple tmux servers or editors sharing the same hint path. This adapter cannot prove that a particular Kitty tab or remote client is visible. Desktop sampling still requires explicit consent.

## Chromium context

This optional unpacked extension for Linux and macOS sends a short project alias only after a toolbar click on a matching tab. [ActiveTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) and [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) are its two permissions. It has no history or broad host permissions. DeepBlock does not install it or register a native host automatically.

1. In a private directory create rules.json containing an array such as `[{"prefix":"https://github.com/frangonf/deepblock","alias":"personal"}]`. Use HTTPS prefixes and simple aliases. The unpacked extension contains the rules. Keep credentials, private tokens, query strings and fragments out of the file.
2. Run `mise exec -- node scripts/browser-addon.ts build /absolute/private/addon /absolute/private/rules.json`. Use a new output directory. Review the generated files before loading that folder as an unpacked extension. Copy the ID assigned by your browser.
3. Run `mise exec -- node scripts/browser-addon.ts host /absolute/private/host Chromium YOUR_EXTENSION_ID` with another new directory, your exact foreground app identifier and that ID. Follow the browser's native messaging documentation to register only the generated com.deepblock.context.json for your user. The host wrapper depends on the local repository and Node installation. Rebuild if either moves.
4. Choose the same app identifier in Recording and start a local session if desired. Click the extension action on an approved tab. A dot indicates an active signal. A dash means no unique match. An exclamation mark indicates a connection failure. Click again to stop. Changing tabs, navigating, losing window focus or reaching 15 minutes ends the signal. Remove the extension and the user manifest to uninstall.

The worker matches one exact HTTPS prefix at a path boundary. It rejects incognito and ambiguous matches. GitHub and GitLab route patterns distinguish review, issue, CI and repository pages. Other matching pages use the reference category. Every four seconds the worker sends the alias, category, provider and timestamp. The URL, title and tab ID stay out of the native message. This classifies a page, with no access to issue contents, CI results or review state. As with other producers, toolbar activation and desktop recording are separate actions. Closing the port clears the hint on normal disconnect. Stale data expires from consideration even on abrupt termination.
