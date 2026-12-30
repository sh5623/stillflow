<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="56" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>Many agents. Your turn.</strong><br>Find the session waiting for you in Claude Code, Codex or Orca. Answer in the tools you already use.</p>
<p align="center">English · <a href="README.ko.md">한국어</a></p>
<p align="center"><a href="https://github.com/sh5623/stillflow/releases/download/v0.11.0/Stillflow-macOS.zip"><strong>Download the Mac beta</strong></a> · <a href="https://seungho-apps.vercel.app/stillflow#turn">Try it in your browser</a> · <a href="https://github.com/sh5623/stillflow/releases/download/v0.11.0/Stillflow-en.mp4">Watch 15 seconds</a></p>

[![A sample run through a retry decision in Codex CLI, the original test output, and a local guideline](media/return-en.gif)](https://seungho-apps.vercel.app/stillflow#turn)

**0.11.0 beta · Apple silicon · macOS 14+ · Locally signed, not Apple-notarized.** [Release and checksums](https://github.com/sh5623/stillflow/releases/tag/v0.11.0) · [Build from source](CONTRIBUTING.md) · [Apple’s guidance](https://support.apple.com/en-us/102445)

## Leave the windows behind

1. **Check the menu bar.** One task needs you. Open the pink knot to see Codex asking what to return when a client retries the same order.
2. **Answer in the original window.** When the turn ends, return to the original output to check for two requests and one order. Defer the review and its reminder stays visible even if the session moves on.
3. **Keep a decision if useful.** Save a sentence for a project on this Mac. Sharing with a new session and AI reviews are separate choices.

![A Codex retry question, two running tasks and a button to open Terminal](media/developer-en.png)

## What works where

| Tool | What you can do |
| --- | --- |
| Claude Code | Find waits and permissions. Jump to a supported terminal or open the Claude app and select the chat. |
| Codex CLI | See structured questions and choices. Open a verified terminal to **follow just that turn automatically**. |
| Codex app | Open a verified thread. Track results manually. |
| Orca | Connect sessions without a bot. Send a bot reply after checking the receiving conversation. |

Supported destinations include Terminal, iTerm2, and compatible Ghostty, tmux and cmux configurations. Approve commands at the source. **?** means coverage is partial. Stillflow checks up to 48 recent Codex files and displays records changed within six hours. Plain-text questions can be missed.

## Start on your Mac

Unzip the app, move it to Applications, choose your tools and click **Open board**. The board reads selected local records without installing learning hooks or requesting AI reviews. Bots and knowledge folders are optional. [First screen](media/setup-en.png) · [User guide](docs/guide.md) · [Data and permissions](PRIVACY.md)

Original code is [MIT licensed](LICENSE). The Stillflow name, logo, brand, media and third-party assets have [separate terms](NOTICE.md). [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/sh5623/stillflow/issues/new/choose)
