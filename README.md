<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="56" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>When an agent asks you a question, its thread ties a pink knot.</strong><br>See Claude, Codex, Gemini and Grok working side by side on your Mac.</p>
<p align="center">English · <a href="README.ko.md">한국어</a></p>

<p align="center"><a href="https://github.com/sh5623/stillflow/releases/download/v0.12.3/Stillflow-macOS.zip"><strong>Download for Mac</strong></a> · <a href="https://seungho-apps.vercel.app/stillflow#turn">Try the live demo</a> · <a href="https://github.com/sh5623/stillflow/releases/download/v0.12.3/Stillflow-en.mp4">Watch 18 seconds</a></p>

[![Choose agents, open a Codex question and find the finished task in History](media/stillflow-en.gif)](https://seungho-apps.vercel.app/stillflow#turn)

**0.12.3 public beta · Apple silicon · macOS 14+**
Locally signed and not notarized by Apple. macOS may block launch. [Release](https://github.com/sh5623/stillflow/releases/tag/v0.12.3) · [Checksums](https://github.com/sh5623/stillflow/releases/download/v0.12.3/SHA256SUMS) · [Build from source](CONTRIBUTING.md) · [Guide](docs/guide.md) · [Apple guidance](https://support.apple.com/en-us/102445)

## From live work to History

1. **Pick your agents.** Click **View flow** to start watching their local sessions. No account, hooks or API key required.
2. **Choose your order.** Start with **Newest session first** or switch to **Oldest session first**. Each row shows when the session was created. The timer beside its status tracks the current task. A new task resets the timer and keeps the session in place.
3. **Open a pink knot.** Read the question and choices when available. The menu bar and Dock count sessions that need your input.
4. **Answer in the original conversation.** Jump to a supported window when available. A recorded answer or end of turn clears the knot.
5. **Find past work.** Completed tasks move out of the flow. Open **History → See all** or press **⌘F** to search local session summaries.

![Live work and a question on the left, searchable History on the right](media/developer-en.png)

## What Stillflow can see

| Agent | Local signals |
| --- | --- |
| Claude | Running Claude Code sessions, explicit input requests and recorded question text and choices |
| Codex | Local CLI and desktop events, synchronous and asynchronous questions and responses |
| Gemini | Gemini CLI activity and unresolved `ask_user` calls |
| Grok | Grok Build activity and unresolved `AskUserQuestion` calls in local session records |

An agent running inside Orca or another terminal counts once under its own name. A question mark in a chat message or a permission request never triggers a knot.

Web chats and clients that keep requests exclusively in memory are outside the reader’s view. Stillflow lists recognized apps with no session data separately. If only the input signal is available, check the original window for details. [Coverage and limits](docs/guide.md) · [Privacy](PRIVACY.md)

Earlier opt-in hooks and bot integrations may run independently of Stillflow. See [Upgrading](docs/guide.md#upgrading).

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [Brand and third-party notices](NOTICE.md)
