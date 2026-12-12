# Desktop observations

In the desktop sidebar, open Recording. Collection starts off every launch. Optionally enter comma-separated, case-insensitive exact identifiers before choosing Start local recording. Pause and resume begin separate observation epochs. Stop ends the session. Hiding the desktop window keeps an active session running. Quit ends it. The header indicates an active, paused or unavailable session.

The macOS adapter requests the frontmost bundle identifier from NSWorkspace. Linux X11 uses /usr/bin/xprop to read the active window class. Wayland is unsupported. No window titles, URLs, text, screenshots, audio or input events are requested. Fixed commands run with a three-second timeout. The desktop samples roughly every 15 seconds. Exclusions leave the identifier empty. A missing identifier, clock jump, long gap, application transition or session boundary yields unknown time. The timeline only covers intervals between samples and cannot measure attention.

The desktop owns observations.sqlite3 in its local app data directory. This separate SQLite file uses local filesystem protection and contains plaintext identifiers, dataset generation, session UUID, sequence, elapsed milliseconds and UTC timestamps. Only Tauri commands serve these records, scoped to the current dataset and a single local day. Portable planning exports omit them. Records older than seven days are pruned on access, including writes. Delete observations stops recording and deletes records across all datasets. Deletion does not erase filesystem snapshots or external backups.

The API's optional module registry still describes server processors. Desktop observation status is independent. A failed sample has no planning write path. ActivityWatch remains a separate optional source.

## Isolated test

The ignored synthetic_x11_foreground test requires a private Xvfb display with an xmessage window selected as _NET_ACTIVE_WINDOW. Never point it at a live user desktop. The default Rust tests exercise pause, deletion, stale epochs and dataset separation using temporary storage. UI tests cover interval boundaries and unknown coverage.
