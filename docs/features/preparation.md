# Preparing a block

Expand Prepare a block below the planner and choose an upcoming commitment. A local lookup can surface up to five related daily notes. The lookup uses the selected label and only runs on request.

For recurring work, load a personal JSON plugin. Preview the full file, including its URLs and search terms, then enable it. One plugin is active per browser and dataset. Replacing it leaves the original file alone. Remove it to clear the local preference. The plugin is separate from the portable bundle.

```json
{
  "version": 1,
  "name": "Review preparation",
  "rules": [
    {
      "when": { "contains": "review", "type": "focus" },
      "reminder": "Read the decision record and agree on the scope.",
      "search": "Decision",
      "resources": ["https://github.com/frangonf/deepblock/pulls"]
    }
  ]
}
```

All conditions must match. Text is a case-insensitive substring. Project, when supplied as `project`, uses a project ID. The type can be focus, shallow, urgent or break. The file may contain 1–20 rules. Each requires a reminder and at least one condition. Use at most five HTTPS resource links per rule. Keep credentials and tokens out of these files. Only open links you trust. No plugin can run code, read unrelated files, change a plan or request a network resource in the background.

The public TypeScript interface lives in [briefs.ts](../../apps/desktop/ui/src/lib/briefs.ts). Import BriefPlugin for types and definePlugin for runtime validation. Serialize its result as UTF-8 JSON, maximum 32 KiB. Integrations can generate these documents offline. The companion [workspace adapter](local-recording.md) and [MCP tools](mcp-server.md) use separate explicit permissions.
