# DeepBlock shared UI

The React and Vite app used by both the browser and the Tauri desktop app. See [shared UI runtime](../../../docs/shared-ui-runtime.md) for how it is put together and [testing](../../../docs/testing.md) for the full test guide.

Run these from this directory after `mise run install`:

| Command                   | Purpose                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `pnpm run dev`            | Start the frontend. The Rust server must run separately    |
| `pnpm run build`          | Build the files used by the browser and desktop app        |
| `pnpm run lint`           | Lint the source                                            |
| `pnpm run typecheck`      | Check types                                                |
| `pnpm run test:unit`      | Run unit tests                                             |
| `pnpm run test:e2e`       | Run browser tests against a temporary server               |
| `pnpm run test:e2e:tauri` | Run native desktop checks where the platform supports them |

To start the frontend and server together, use `mise run dev` from the repository root.
