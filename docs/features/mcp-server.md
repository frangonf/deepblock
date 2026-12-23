# MCP adapter reference

An experimental adapter lets a local MCP client read your plan and preview changes. It runs from source over standard input and output. No tool saves anything.

```sh
DEEPBLOCK_TOOLS=plan,capacity,propose_revision DEEPBLOCK_SERVER_PORT=8000 mise exec -- node scripts/deepblock-mcp.ts
```

| Variable                | Value                                                                |
| ----------------------- | -------------------------------------------------------------------- |
| `DEEPBLOCK_TOOLS`       | Comma-separated tools to allow. Empty by default, so none is granted |
| `DEEPBLOCK_SERVER_PORT` | Port of the backend on `127.0.0.1`. Defaults to `8000`               |

| Tool               | Arguments              | Returns                                                                        |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------ |
| `plan`             | `date`                 | Labels, times, IDs and status in the saved plan                                |
| `projects`         | none                   | The project catalog                                                            |
| `capacity`         | `date`                 | Gaps in the saved plan between 09:00 and 17:00                                 |
| `review`           | `start`, `end`         | Voluntary totals and revision reasons                                          |
| `search`           | `query`                | Matches in saved notes, tasks and plans                                        |
| `propose_revision` | `date`, `ids`, `delay` | New times for the selected blocks, moved 1–1439 minutes later. Others stay put |
| `decompose`        | `label`, `steps`       | A checklist built from the steps the client supplied                           |

The adapter speaks the [2025-06-18 stdio protocol](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports). A client must initialize before calling a tool. If the dataset is replaced, restart the adapter.

**Privacy.** Search can return personal notes and review can return your reasons. The client chooses the model and decides what leaves the computer. Allow only the tools a trusted client needs, and treat returned text as untrusted data.

To delay part of a day yourself, see [change a plan during the day](../how-to/replan-a-day.md#delay-several-blocks-at-once). A packaged server with other tools is a [proposal](../project-analysis/proposals/mcp-server.md).
