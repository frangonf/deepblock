# Open-source activity tracking and local AI

> **Dated record.** Written on November 25, 2026. The sources were checked again on December 23, 2026. This compares published documentation, source code and benchmarks. None of the recorders or models were run for it. Only the ActivityWatch connection exists in DeepBlock.

DeepBlock already has an optional [desktop recorder](../features/local-recording.md). It samples the application in front and deliberately leaves out window titles, text and screenshots. This page looks at tools that could add what was on screen, and at models that could sort it into projects.

**Recommendation:** Keep ActivityWatch as the lightweight baseline. Try Dayflow first for AI summaries on a Mac. Try TotalRecall first for searchable screen text on Windows. Do not build on OpenRecall unless its development resumes.

## Recorders

| Project                 | Platforms                                                                                                       | What it records                                                | AI                                                                                                                                    | Last release or change                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| ActivityWatch (MPL-2.0) | macOS, Windows, Linux and Android                                                                               | Apps, window titles, idle time and optional browser activity   | None needed                                                                                                                           | v0.14.5, December 21, 2026                  |
| Dayflow (MIT)           | macOS 14 or later. Windows has a waitlist                                                                       | Periodic screenshots, turned into a timeline and summaries     | Local through Ollama or LM Studio, your own cloud provider, or Dayflow Pro at $20 a month. Cloud options receive selected screenshots | v2.9.11, December 13, 2026                  |
| TotalRecall (GPL-3.0)   | Windows                                                                                                         | Window screenshots and their text, in an encrypted local index | None built in. An assistant can query the index                                                                                       | v1.2.0, June 30, 2026                       |
| OpenRecall (AGPL-3.0)   | macOS, Windows and Linux. [Wayland support](https://github.com/openrecall/openrecall/issues) is an open request | Screenshots and their text                                     | Local text recognition and semantic search                                                                                            | No releases. Last commit September 24, 2025 |

### How DeepBlock could read them

- **ActivityWatch** is [already connected](../how-to/connect-activitywatch.md) through its [local REST API](https://docs.activitywatch.net/en/latest/api/rest.html). Since [v0.14](https://docs.activitywatch.net/en/latest/changelog.html) it can sync between desktops and Android through a folder you share yourself. Its authors call sync early and opt-in. ActivityWatch can also require an [API key](https://docs.activitywatch.net/en/latest/configuration.html), which is off by default. DeepBlock has no setting for one, so leave it off.
- **Dayflow** has a [local MCP helper](https://www.dayflow.so/integrations/) that reads the timeline and daily summaries. Turn **Allow edits** off. Exporting Markdown by hand is the fallback. Check how closely its timestamps match DeepBlock blocks. A cloud assistant that reads the timeline receives that data, even when the analysis was local. See the [product details](https://www.dayflow.so/product-details/).
- **TotalRecall** has an optional [local MCP server](https://github.com/ilyafainberg/TotalRecall) that searches captured text by app and date, so DeepBlock would not need to open its database.
- **OpenRecall** offers a local web page and a [SQLite table](https://github.com/openrecall/openrecall/blob/main/openrecall/database.py) with the app, title, text and time. That table is internal and nobody has changed the project for more than a year, so we would end up maintaining the adapter alone.

Screenpipe remains an architecture reference in the [advanced vision](advanced-deepblock-vision.md#activitywatch-and-screenpipe-references). Its [license](https://github.com/screenpipe/screenpipe/blob/main/LICENSE.md) makes the source available and requires a paid plan for commercial use, including self-compiled builds.

## Models for a 16 GB M4 Mac

**Start with rules and text.** Match known repositories, domains and window titles. For what remains, a small text model of 2 to 4 billion parameters could sort short excerpts into a known project or leave them unresolved.

**Use images only when text is not enough.** Three candidates:

| Model                                     | Runs on                                  | Published result                                                                                                                                                                                          | Limits                                                                                                                                                                                                                                     |
| ----------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Qwen3.5-4B, Q4, thinking off (Apache-2.0) | Any platform through `llama.cpp`, 3.2 GB | 75.5 out of 100 in an [independent test](https://github.com/froggeric/llm/blob/main/benchmark/vlm/BENCHMARK-REPORT-v5.md), against 73.1 for the 9B version. About 20 seconds an image on the tester's Mac | June 2026, 30 images, mostly scored by another model. The larger Q8 version timed out more often. Use Q4                                                                                                                                   |
| LFM3-VL-2B                                | Any platform through `llama.cpp`         | 63.5 on English OCRBench v2, against 65.7 for Qwen3.5-4B, as [measured by its maker](https://huggingface.co/LiquidAI/LFM3-VL-2B)                                                                          | The [license](https://huggingface.co/LiquidAI/LFM3-VL-2B/blob/main/LICENSE) excludes commercial use by companies with annual revenue of $10 million or more                                                                                |
| Apple AFM 3 Core Advanced, through `fm`   | macOS 27 only                            | 79% on ScienceQA and 48.3% on MMStar, against 77% and 49.2% for Gemma 4 E4B, in one [personal comparison](https://ndurner.substack.com/p/apple-foundation-model-3-and-siri)                               | Subsets of 100 and 120 questions, largely automated and published without guarantees. The author found Gemma stronger overall, but slower and heavier. Apple publishes no standard scores. The model may need a Siri AI waitlist and terms |

These tests use different questions, so they do not rank the three models. None of them measures sorting work into projects.

Qwen's later releases, up to Qwen4 in December 2026, include no general model of this size. Qwen3.5-4B is still its current small one.

**Keep recording and analysis apart.** If DeepBlock ever runs a model, run it on request or while the computer is idle, one job at a time, and pause it when memory or temperature is a problem. Check each recorder's own analysis schedule before leaving it running. Use a remote endpoint only by explicit choice, start with selected text, and keep raw screenshots local. See the [module contracts](../features/advanced-module-contracts.md).

## Fit with the roadmap

The first steps of the [advanced vision](advanced-deepblock-vision.md#implementation-phases-and-acceptance-criteria) now have a basic version in the desktop app: recording, project rules, a comparison with your intention, and a manual focus card. The recorder knows which app was in front, and its workspace on Linux X11. Optional helpers can add a Git checkout or tmux pane. ActivityWatch adds window titles. Screen text and summaries could tell two repositories or clients apart inside the same app.

For a first trial, take one completed block, suggest a project with timestamped evidence, and let the person correct it or leave it unresolved. Compare it with a review that uses only ActivityWatch: how often the project was right, how much stayed unresolved, and how much correcting it took. Measure the cost of capture and of the model separately. DeepBlock keeps the plan, the corrections and any later decision to assist.
