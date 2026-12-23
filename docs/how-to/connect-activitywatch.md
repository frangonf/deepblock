# Compare a day with ActivityWatch

ActivityWatch is optional. It describes computer activity. It cannot tell how long a task took or how focused you were. Planning, notes and review work without it.

## Connect it

1. Install and start the standard [ActivityWatch](https://activitywatch.net/) app. It starts its own server and watchers.
2. Keep `url` under `[activitywatch]` at `http://localhost:5600`, or [change it](../configuration.md#activitywatch) and restart the DeepBlock server.
3. Check the connection.

   ```bash
   deepb aw status
   deepb aw doctor
   ```

   `doctor` prints setup steps for your operating system. An **ActivityWatch** page also appears in the app when the server responds.

The packaged macOS app can start ActivityWatch for you when the [conditions](../desktop-distribution.md#runtime-behavior-on-macos) are met.

## Audit today and review it

1. Run `deepb check`, or run the audit on the **Reality** page. It looks at today's elapsed blocks and leaves your plan and outcomes unchanged.
2. Run `deepb review`, or open **Review**. Minutes and ratings you reported come first. Activity only fills in the category mix.

If a block stays **Not assessed**, ActivityWatch had no matching activity. That is missing evidence, not a zero.

## Match your own apps

Add a rule that names a category, then say which block type the category supports. This one files development apps under a new category and counts it as focus.

```toml
[activitywatch.category_mapping]
focus = ["Work"]

[[activitywatch.category_rules]]
path = ["Work", "Development"]
regex = "Code|Xcode|iTerm"
ignore_case = true
```

Your list replaces the built-in rules. DeepBlock does not read categories from the ActivityWatch web interface. Restart the server, then run `deepb check` again.
