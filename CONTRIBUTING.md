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

- [macOS host](macos/Stillflow/Stillflow.swift) serves the bundled page in WKWebView, handles folder selection and stores the library.
- [Session feed](macos/Stillflow/SessionFeed.swift) coalesces concurrent reads and holds per-source cursors in memory.
- [Collector](src/live.rs) joins live local events and assignments. It accepts a single typed request over standard input and has no HTTP listener.
- [Board](web/src/stillflow/Stillflow.tsx) renders tasks, questions, details, workspaces, settings and local records.

For a browser-only preview of manual tasks, run `pnpm --dir web dev`. Native sources require the Mac app.

- The profile store and session helper share `macos/Stillflow/Continuity.swift`. The helper is installed only after confirmation. The native test command runs in an isolated directory.
- Local AI requests use the collector's agent mode with bounded JSON on stdin. Test doubles must never use a real provider account or send messages.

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
