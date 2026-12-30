# Build Stillflow

Use an Apple silicon Mac with macOS 14 or later, Xcode Command Line Tools, stable Rust with the 2024 edition, Node.js 24 or newer and the pnpm version in [web/package.json](web/package.json).

```sh
git clone https://github.com/sh5623/stillflow.git
cd stillflow
(cd web && pnpm install --frozen-lockfile && pnpm exec playwright install chromium)
./macos/build.command
open macos/.build/Stillflow/Stillflow.app
```

The script builds the Rust collector and React interface, renders the application icon with local Chromium, compiles the Swift host and creates a locally signed app and ZIP. It does not install a login item. Quit any running copy before opening another build.

## How the pieces fit

- The [macOS host](macos/Stillflow/Stillflow.swift) serves the bundled page in WKWebView. Its bridge commands load and save preferences, read the current snapshot and session history, and open a verified destination.
- The [session feed](macos/Stillflow/SessionFeed.swift) coalesces concurrent reads, keeps Codex cursors in memory and computes the count shown in the menu bar and Dock.
- [Task history](macos/Stillflow/TaskHistory.swift) saves whitelisted session metadata locally. The [Orca terminal lookup](macos/Stillflow/OrcaTerminal.swift) is only used for navigation on demand.
- The [collector](src/live.rs) accepts a bounded request over standard input. It reads selected agent records and groups snapshots by provider and session ID.
- The [board](web/src/stillflow/Stillflow.tsx) renders the picker, flow, read-only details and preferences. A browser-only preview via `pnpm --dir web dev` has no access to native sessions.

Use synthetic records in isolated temporary directories. The [browser fixtures](web/e2e/support/fixtures.mjs) supply a fictional bridge for testing. Never use a personal workspace, agent account or chat archive as a fixture.

## Code and artwork

Original Stillflow code is available under the [MIT License](LICENSE). See [NOTICE.md](NOTICE.md) for assets with separate terms. Keep the notices with distributed code. For an independent public build, replace the product name, bundle identifier, Grove wordmarks and icon sources in `web/src/stillflow/assets`, including the SVG used by `macos/Stillflow/Icon.cjs`. Supply your own screenshots and verify the rights to any third-party marks you retain.

## Before submitting a change

```sh
./macos/test-continuity.command
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
(cd web && pnpm check && pnpm test && pnpm build)
```

Use synthetic records in test fixtures and screenshots. Do not include personal task names, chat logs, tokens or local paths. For UI changes, check both themes, both languages and the minimum window size of 860 × 540. Describe the behavior you verified in your pull request.

## Verify the public links

After publishing both the Mac release and the landing page, run [Check public release links](https://github.com/sh5623/stillflow/actions/workflows/release-links.yml) manually. It checks the public landing page, permanent redirect, media types and release assets. It requires no credentials or account data.
