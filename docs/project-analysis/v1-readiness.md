# 1.0 release candidate

**Feature freeze.** Use the [pinned 1.0.0-rc.1 source and evidence](../reference/review-baseline.md) for [review week](../how-to/review-candidate.md). This page tracks production readiness. The table records the original milestones. The [roadmap](roadmap-status.md) covers the additional work in the frozen stack.

| Sprint | Candidate behavior                                                                                                                                                                                                    | Boundaries                                                                                                                |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0.4    | [OpenAPI and generated client types](../features/openapi-contract.md), [Week, commands, templates and reflection](../features/week-and-reflection.md), [local calendar preview](../how-to/preview-calendar-events.md) | Five HTTP operations, device-local named templates and local .ics files. No calendar credentials or subscription polling. |
| 0.5    | [Opt-in foreground recording](../features/local-recording.md) and timeline                                                                                                                                            | Desktop only. Linux X11 and a macOS adapter. No capture on Wayland or collection by the browser.                          |
| 0.6    | Project attribution from explicit app and workspace mappings                                                                                                                                                          | No repository inference across SSH or terminal panes. Missing workspace evidence stays separate.                          |
| 0.7    | Compare a mapped project with the effective intent and inspect evidence                                                                                                                                               | A deterministic comparison. No trained classifier, productivity score or external processor.                              |
| 0.8    | User-initiated floating focus card with undo and automatic expiry                                                                                                                                                     | DeepBlock owns the card. Other windows stay untouched.                                                                    |
| 1.0    | Versioned candidate, dependency notices, native and recovery checks                                                                                                                                                   | Production distribution requires the remaining release evidence below.                                                    |

## Reproduce the checks

Use a clean project environment with the locked tools. Run the normal checks in [testing](../testing.md). The following commands exercise the candidate boundary.

```sh
mise run version:check
mise run licenses:bundle
mise exec -- cargo test --locked -p deepblock-server --test candidate_recovery --test planning_baseline -- --nocapture
DEEPBLOCK_TEST_FOCUS_CARD=1 DEEPBLOCK_TEST_LOCAL_OBSERVATIONS=1 mise exec -- pnpm -C apps/desktop/ui run test:e2e:tauri
```

The extra focus-card and recording controls tests run on Linux. The recording test checks for an isolated Xvfb server and needs xmessage, xwininfo and xprop. For an upgrade rehearsal, supply trusted server executables with the storage and replan endpoints. Without overrides, the recovery test uses the current server at every step. It launches only in temporary XDG roots, checks the runtime identity and runs a restart, export, replacement, recovery and restart. Use a previously shipped binary to establish evidence for that specific upgrade path.

```sh
DEEPBLOCK_PREVIOUS_SERVER=/path/to/previous/deepblock-server \
DEEPBLOCK_CANDIDATE_SERVER=/path/to/candidate/deepblock-server \
mise exec -- cargo test --locked -p deepblock-server --test candidate_recovery -- --nocapture
```

The synthetic storage and loopback tests report p50 and p95 in microseconds. Record the workload, build profile and hardware alongside timings. Compare like profiles under similar load. The local storage smoke test fails if the 95th of 100 sorted plan or note writes reaches 250 ms. This generous regression budget includes debug builds. An empty editable day offers a dismissible first-step guide. Its dismissal stays local to the current dataset and browser.

## Before stable distribution

- Recheck [Dependabot alert 1](https://github.com/frangonf/deepblock/security/dependabot/1) for the Linux desktop. The candidate locks glib 0.18.5 through GTK 0.18. The [upstream advisory](https://github.com/advisories/GHSA-wrw7-89jp-8q8g) lists 0.20.0 as the first patched release. A direct 0.20 dependency would leave the transitive 0.18 copy in place. Track a compatible upstream fix and verify the resolved dependency tree.
- Record the final source SHA and per-platform package checksums. Follow [release QA](../releases.md) for a Debian 12 build and its Debian 12 and 13 installation, reinstall and removal tests. A locally built Debian 13 package establishes no Debian 12 compatibility.
- Verify macOS ARM64 launch, bundle identifier collection, permissions, pause, deletion, tray and focus-card behavior. Require Developer ID signature, notarization and stapling for a production macOS package. Never distribute ad-hoc builds as signed production releases.
- Exercise screen reader and keyboard navigation in both languages on physical desktops. Verify mixed-DPI displays, sleep, workspace switching, offline use and removal of private observations. Check that the selected window manager honors the focus card.
- Review actual upgrade paths and the recovery copy before rollout. Back up the current dataset first. Portable data excludes named templates and desktop observations. Restore the backup using compatible software if rollback is needed. Avoid pointing an older binary at a newer database.
- Collect consented ordinary-use feedback before extending attribution or automating workspace changes. Keep optional processing disabled by default.
