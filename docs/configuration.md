# Configuration reference

The server reads shared settings from `~/.config/deepblock/config.toml` when it starts. **Settings** in the app and `deepb config` change some of them while it runs. `deepb config set` covers reminders only. After editing the file by hand, restart the server.

## File

This example shows every default except `editor`, which is unset, and the ActivityWatch category lists.

```toml
[server]
host = "127.0.0.1"
port = 8000

[client]
editor = "code"
default_revision_copy_mode = "all"

[client.revision]
strategy = "manual"
grace_minutes = 5

[client.display]
start_hour = 0
end_hour = 24
pixels_per_minute = 2
show_current_time_line = true
toast_duration_ms = 4000
time_format = "24h"

[client.blocks]
default_duration = 60
default_type = "shallow"
rounding_interval = 15
min_duration = 15
max_duration = 480

[activitywatch]
enabled = true
url = "http://localhost:5600"
launch_bundled_components = true

[notifications]
enabled = true
sound_enabled = false
notify_minutes_before = 5
notify_on_block_start = true
notify_on_block_end = true
urgency = "normal"
```

### `[server]`

| Key    | Default     | Notes                                                                        |
| ------ | ----------- | ---------------------------------------------------------------------------- |
| `host` | `127.0.0.1` | A loopback address such as `127.0.0.1` or `::1`. Other addresses are refused |
| `port` | `8000`      | Server port                                                                  |

To reach a backend on another machine, keep it on loopback there and use an SSH tunnel.

### `[client]`

| Key                          | Default | Notes                        |
| ---------------------------- | ------- | ---------------------------- |
| `editor`                     | unset   | Used by note workflows       |
| `default_revision_copy_mode` | `all`   | `all`, `from_now` or `empty` |

### `[client.revision]`

| Key             | Default  | Notes                                                                                                    |
| --------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `strategy`      | `manual` | `manual`, `timed`, `every_change` or `never`. See [revision strategies](features/automatic-revisions.md) |
| `grace_minutes` | `5`      | Used by `timed`                                                                                          |

### `[client.display]`

| Key                      | Default | Notes                                     |
| ------------------------ | ------- | ----------------------------------------- |
| `start_hour`             | `0`     | 0–23, earlier than `end_hour`             |
| `end_hour`               | `24`    | 1–24                                      |
| `pixels_per_minute`      | `2`     | Starting height of the calendar           |
| `show_current_time_line` | `true`  | Marks the current time                    |
| `toast_duration_ms`      | `4000`  | How long notifications in the app stay up |
| `time_format`            | `24h`   | `24h` or `12h`                            |

### `[client.blocks]`

| Key                 | Default   | Notes                                       |
| ------------------- | --------- | ------------------------------------------- |
| `default_duration`  | `60`      | 15–480 minutes, within the two limits below |
| `default_type`      | `shallow` | `focus`, `shallow`, `urgent` or `break`     |
| `rounding_interval` | `15`      | Snapping interval, at least 1 minute        |
| `min_duration`      | `15`      | At least 1 minute                           |
| `max_duration`      | `480`     | At most 480 minutes                         |

At startup, values outside these ranges move to the nearest allowed one and the server logs a warning. The file keeps its original values until a settings change is saved.

### `[activitywatch]`

| Key                         | Default                             | Notes                                                                                                                                |
| --------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `enabled`                   | `true`                              | Turns audits and the explorer on or off                                                                                              |
| `url`                       | `http://localhost:5600`             | ActivityWatch server                                                                                                                 |
| `launch_bundled_components` | `true`                              | Lets the packaged macOS app [start ActivityWatch](desktop-distribution.md#runtime-behavior-on-macos) for the default local address   |
| `category_mapping`          | Built in for all four types         | Which categories support `focus`, `shallow`, `break` and `urgent`                                                                    |
| `category_rules`            | Work, Communication and Media rules | A list of `path`, `regex` and `ignore_case` (default `true`). A path needs at least one name. An empty list turns categorization off |

[Connect ActivityWatch](how-to/connect-activitywatch.md) has the setup steps and an example rule. A request times out after five seconds and a whole audit after thirty.

### `[notifications]`

Reminders are sent by the desktop app at set times. They do not depend on ActivityWatch.

| Key                     | Default  | Notes                                 |
| ----------------------- | -------- | ------------------------------------- |
| `enabled`               | `true`   | Turns block reminders on or off       |
| `notify_minutes_before` | `5`      | `0` means exactly at the start or end |
| `notify_on_block_start` | `true`   | Remind before a block begins          |
| `notify_on_block_end`   | `true`   | Remind before a block ends            |
| `sound_enabled`         | `false`  | Stored but not used yet               |
| `urgency`               | `normal` | Stored but not used yet               |

## Interface language

In **Settings → Language on this device**, choose English (default) or Español.
The selection takes effect immediately, including while editing other settings.
Both translations ship with the application and work offline.

The browser and desktop app remember their choices independently in local
storage under `deepblock.language`. If storage is unavailable, the selection
lasts until the page reloads. Data bundles and shared TOML settings exclude this
preference. Changing language leaves existing plans, notes and labels intact.

The CLI defaults to English. Run `DEEPBLOCK_LANGUAGE=es deepb list` for one
command or use `export DEEPBLOCK_LANGUAGE=es` for the current shell. Command
names, flags and machine-readable identifiers stay the same.

Clients send their choice in `Accept-Language`. The server uses Spanish when
the first language tag is Spanish (including `es-ES`) and English otherwise.
This controls application error details, new daily note templates and new
automatic revision reasons. Existing Markdown and revision history keep their
original wording. System dialogs and third-party diagnostics may use the
operating system's language or English.

## Settings API

`GET /config` reads the shared settings and `PATCH /config` changes the fields you send. A change to another field made at the same time survives. The server, ActivityWatch, `editor`, `sound_enabled` and `urgency` values can only be edited in the file.

An update needs the current storage generation. This example uses `jq` to read it.

```bash
base_url=http://127.0.0.1:8000
if generation=$(curl --fail --silent --show-error "$base_url/storage/status" | jq -er '.generation | strings'); then
  curl --fail-with-body --request PATCH "$base_url/config" \
    --header "Content-Type: application/json" \
    --header "X-DeepBlock-Dataset-Generation: $generation" \
    --data '{"default_duration":45}'
fi
```

Without the header the server answers 428, and 409 when the generation is out of date. See [request safety](storage-and-request-safety.md#whole-dataset-replacement) and the [API contract](features/openapi-contract.md).

## Environment variables

| Variable                | Purpose                             |
| ----------------------- | ----------------------------------- |
| `XDG_CONFIG_HOME`       | Config root override                |
| `XDG_DATA_HOME`         | Data root override                  |
| `XDG_STATE_HOME`        | State root override                 |
| `DEEPBLOCK_SERVER_HOST` | Process-only loopback host override |
| `DEEPBLOCK_SERVER_PORT` | Process-only server port override   |
| `DEEPBLOCK_SERVER_URL`  | Client-side server URL override     |
| `DEEPBLOCK_LANGUAGE`    | CLI language, `en` or `es`          |

`deepb serve` flags take precedence over the environment, which takes precedence over `[server]`. Saving Settings does not persist the process overrides.

### Development-only network configuration

`mise run dev` selects a private Vite interface and keeps Rust on loopback. `DEEPBLOCK_DEV_BIND`, `DEEPBLOCK_DEV_LOCAL=1`, `DEEPBLOCK_DEV_HOSTNAMES`, and `DEEPBLOCK_DEV_PORT` control frontend access; `DEEPBLOCK_SERVER_PORT` sets the proxy/backend port. Additional backend origins require `DEEPBLOCK_DEV_MODE=1` plus the exact comma-separated `DEEPBLOCK_DEV_ORIGINS`; the helper sets these consistently. See [Linux/LAN development](linux-development.md) for commands and security limits.

## How clients find the server

HTTP commands and the desktop app try these in order:

1. `--server` or `DEEPBLOCK_SERVER_URL`.
2. The running server that owns the data directory, on any port.
3. The configured host and port, then `127.0.0.1:8000`.

If another process owns the data directory but does not answer, the search stops there instead of using a different server.

The desktop app can also start its own backend. [Desktop distribution](desktop-distribution.md#desktop-backend-selection) has those rules. `deepb serve`, `deepb stop` and `deepb aw` do not use this search. [Storage and request safety](storage-and-request-safety.md#one-writer-per-storage-root) explains why a data directory has a single owner.
