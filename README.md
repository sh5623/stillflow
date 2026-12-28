<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="60" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>Many agents. One clear view.</strong><br>See what’s running on your Mac and where your reply is needed.</p>
<p align="center">English · <a href="README.ko.md">한국어</a></p>
<p align="center">
  <a href="https://github.com/sh5623/stillflow/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/sh5623/stillflow?color=12603e&label=Mac%20beta"></a>
  <img alt="macOS 14 and later, Apple silicon" src="https://img.shields.io/badge/macOS_14%2B-Apple_silicon-163f2b">
</p>

<p align="center"><a href="https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-macOS.zip"><strong>Download for Mac</strong></a>　·　<a href="https://seungho-apps.vercel.app/stillflow?watch=1">Watch the 16s tour</a>　·　<a href="https://seungho-apps.vercel.app/stillflow">Try the interactive preview</a></p>

[![A Mac board follows a deployment, a catalog import and a search task in light and dark mode. A pink knot marks the deployment that needs a reply.](media/stillflow-en.gif)](https://seungho-apps.vercel.app/stillflow?watch=1)

<p align="center"><sub>Sample tasks · <a href="media/light-en.png">Light</a> · <a href="media/dark-en.png">Dark</a> · <a href="https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-en.mp4">MP4</a></sub></p>

## A board you can leave open

Your build is running in Claude Code, Codex is fixing search, and a task you delegated through Orca is waiting for a decision. Glance at Stillflow to find the pink knot. Open that row for context, then reply in the original session.

- **Follow the work.** Lines show active tasks. A knot means it’s your turn. A check marks completed work.
- **See a handoff once.** An agent assignment and its worker share one row when their identifiers match.
- **Keep your place.** Details open on the right. Pick one source or one space without moving the time axis.
- **Use either language.** The interface switches between English and Korean. Your task titles stay in their original language.

## Get started

1. Download the [latest release](https://github.com/sh5623/stillflow/releases/latest), unzip it and open **Stillflow.app**. Requires an Apple silicon Mac with macOS 14 or later.
2. Select the sources you want to read. You can also start with an empty board and add tasks yourself.
3. Keep working in your usual apps. The board checks for activity about every three seconds while visible, including on a second display. Open **Settings** with **⌘,**.

The beta is locally signed and has no Apple notarization. macOS may block a downloaded copy. You can [build it locally](CONTRIBUTING.md). Each release includes SHA-256 checksums.

| Source | What appears |
| --- | --- |
| Claude Code | Active local sessions |
| Codex | Task events from recent local sessions |
| Orca | Sessions reported by the installed Orca CLI |
| agent | Tasks, assignments and questions from the selected Orca profile |
| Local folder | Markdown notes from a folder you choose |

## Know when you are needed

Click the menu bar icon to open **Your turn**. The menu bar and Dock count waiting tasks across visible spaces. Closing the window keeps the app running by default. Reopen from the Dock or menu bar. **⌘Q** stops monitoring and local notifications. Connected bots keep running independently. Installed session hooks can still deliver previously approved context.

Turn on **Settings → Reply notifications** and allow notifications in macOS. Alerts show counts only and appear for new waits when Stillflow is in the background or minimized. Use **Test notification** to check Notification Center delivery. Startup and previously seen requests are quiet. Short terminal waits get a grace period. Turn off bot alerts separately if another service already notifies you. Menu bar, Dock and background checks can be adjusted here. Control-click the menu bar icon for settings or Quit.

## Set up an agent

![Choose an existing bot, a new agent or a standalone board](media/setup-en.png)

On first launch, create an agent or just use the board. If an existing bot is available you can connect it. Use the **agent** icon or linked profile at the top for guidelines, delivery status and settings. Start handoffs from a task.

- **Existing bot.** Choose an Orca profile in **Source settings → Add integration**. The controls appear when the local CLI is available. The selected bot keeps its memory, permissions, model and Slack connection. A draft request goes to the existing home chat only after confirmation. Use **Profile** to request a Slack connection card if disconnected.
- **New agent.** Choose a project folder and a signed-in Claude Code or Codex CLI. Set a role, icon, name, model and effort. Keep the CLI defaults or try one test question. Provider usage charges may apply. This manager drafts and suggests. It does not provision a separate Slack bot.
- **Board only.** Skip agent setup. You can add a manager later.

### Pictures and Slack

The default profile follows the selected bot’s name and uploaded image while connected. Older custom names and photos are preserved. **Customize on this Mac** lets you set a separate name and image or make a one-time copy. Use PNG, JPEG, WebP, GIF or AVIF up to 10 MB, with both sides at least 128 pixels. Stillflow centers the first frame and saves a 512 × 512 PNG. The original file and the Orca profile stay unchanged.

Slack displays the identity configured in Orca. Request a bot creation card from a saved local profile and review it in the connected home chat. If you have no bot yet, create your first one in Orca. Choose **Profile folder → avatar.png** in Orca and approve its Slack connection there. Select the new profile in Sources and switch to **Existing Orca bot**. Local name and picture changes do not automatically update Slack.

## Build knowledge and use it again

New installations start with a private Markdown collection at `~/.stillflow/knowledge`. Upgrading preserves a previously selected folder. Use **Source settings → Connect existing folder** to read a collection in place. Enable **Save new knowledge here too** only if the folder can accept new files. Switching collections leaves both sets of files where they are.

1. Use **Memory → New note** or **Save what you learned** on a work task. **Your turn → Review later** can suggest reviewing an answer or a recurring instruction you recorded on a completed task. Personal tasks and external chat transcripts are excluded.
2. Edit, approve and classify a candidate or archive it. Revisit notes flagged during use and notes last verified at least 30 days ago.
3. In an approved note select **Review and reuse** to link the reviewed revision to a local agent’s project. Link up to three short notes, excluding evaluations. Local drafts and enabled session hooks can use them. A changed or paused note must be linked again. An external bot keeps its own process.

### Leave a note for a later session

1. Find pending questions under **Your turn**. For interrupted work, choose **Note what's left**. For other tasks, open **More actions → Note for a later session**. The source is read-only. Only text in the separate note field goes to the recipient.
2. The original AI is preselected when unambiguous. With automatic delivery off, **Copy note** and paste it yourself. With delivery enabled, the next fresh session can receive your note once. Drafting with an AI is optional and shares the note with the selected manager.
3. Add a suggestion to **Your turn → Review later**. Edit, skip or approve it. Approved local guidelines appear in **Memory → Guidelines**. An existing bot keeps its original interview process.
4. Under **agent → Rules & delivery**, enable only the tools you want. Review the settings change and the entry in `/hooks` in the relevant CLI. Where trust is required, the hook will not run until you approve it. Start a fresh session at the exact project root. Subfolders and other worktrees do not match. An offer to the session hook does not prove that the model followed a guideline.

## Trace a decision

**Live** shows collector status. **All sources** resets the source filter in this space. **Memory** shows the root README, project maps (`areas`), workflows (`loops`), guidelines (`judgment`), and lessons (`lessons`). Candidates in `inbox`, evaluations in `evals`, and templates in `kit` stay separate. Search across records or follow an internal `[[link]]`. Finder can reveal a file in the selected folder.

A task can link to several assignments, interviews and draft notes. The links use recorded IDs and explicit file paths. Two tasks with similar titles stay separate. A link to a project guide means the guide is available. It does not prove that a session used it.

**Your turn** counts tasks awaiting a reply in the current space across all sources. Opening it clears the source filter. Several questions in one task count once. **Review later** holds knowledge suggestions separately, hidden in Personal. Previous interviews are in **Memory → Decisions**.

Review the summary, criteria, original question and available Markdown report. A pending question stays open until the source updates. Replies to manual tasks stay on this Mac.

### Questions outside tracked work

**Source settings → Detect requests in bot conversations** is off by default. For the selected bot, Stillflow checks the most recent reply in conversations active within 24 hours for explicit requests. A pending task in the same conversation takes precedence. Copy your answer and respond in the original thread. **Hide this request** applies for this app session.

Later messages or ambiguous phrasing can hide a request. For important decisions, ask the bot to register the question as a task waiting for your reply in its original thread.

### Where replies go

- **Orca bot thread.** Edit the final message directly in the task panel, then choose **Send via Orca**. The bot can act on the reply. A single choice is sent without the question or an internal label. For multiple questions the choices keep their numbers. Acceptance, an observed agent response and completion of the task are separate.
- **Slack.** A linked thread may also display the message under the sender name with “via Orca”. To post from your own account, choose **Copy reply only**, find the matching Slack thread and paste it yourself. Check the destination before posting. A related Slack link may point to supporting material.
- **Codex desktop.** Stillflow requests the matching thread. **Claude desktop** can be brought forward when identified, but you select the conversation there.
- **Terminal clients.** For supported local Claude Code and Codex CLI sessions, Stillflow looks for one matching active terminal. Terminal, iTerm2 and Ghostty 1.4 or later with tty and PID support may request macOS Automation access. cmux requires a reachable CLI with surface tty information. tmux requires a unique attached client on the default server and a supported outer terminal. If the session is ambiguous, return to the original window manually.

A shared daemon, restored or remote terminal, missing local permissions, a restricted cmux socket or multiple tmux clients can prevent matching. Copy and open never types into a terminal or presses Return. Paste your draft or make the selection in the original client. Handle approvals there.

## Data and limits

The app reads local sources and runs the installed Orca CLI. It does not ask for AI passwords. Optional agent requests run through a local CLI or the selected Orca bot. External approvals stay in their original app. Manual tasks and saved replies are stored in a local JSON file without additional encryption. Hiding personal tasks only changes what is displayed. See [data and permissions](PRIVACY.md).

Very brief or unlogged sessions can be missed. Some completed sessions leave the live list. If the link between two sessions cannot be verified, they can appear separately. Pickle, Meta Muse and dots are labels for manually added tasks. The website includes concept previews of future workflows.

[Report an issue](https://github.com/sh5623/stillflow/issues/new/choose) · [Build and contribute](CONTRIBUTING.md) · [Release notes](CHANGELOG.md) · [Third-party notices](NOTICE.md)
