# Using Stillflow

[한국어](guide.ko.md) · [Overview](../README.md) · [Build instructions](../CONTRIBUTING.md)

## Install the 0.12.3 beta

On an Apple silicon Mac running macOS 14 or later, download the [ZIP](https://github.com/sh5623/stillflow/releases/download/v0.12.3/Stillflow-macOS.zip), unzip it and move Stillflow into Applications. Quit the previous app first. This beta is locally signed and not notarized by Apple. If macOS blocks launch, review the [checksums](https://github.com/sh5623/stillflow/releases/download/v0.12.3/SHA256SUMS) and [Apple guidance](https://support.apple.com/en-us/102445). You can also [try the board](https://seungho-apps.vercel.app/stillflow#turn) in a browser.

## Get started

Choose Claude, Codex, Gemini or Grok and click **View flow**. Only then does Stillflow start reading the selected local sessions. You can use your existing setup without installing hooks or signing in.

![Agent picker](../media/setup-en.png)

- **Choose a direction for session creation time.** The toolbar defaults to **Newest session first**. Select **Oldest session first** to reverse the flow. Stillflow remembers your choice. A new request, log update or question leaves that session in place. History stays sorted by latest activity. Three strands in motion represent a working session. Their length and speed do not measure progress.
- If the original session start is missing, the first recorded observation fixes the position. Sessions missing both times appear last in either direction. Read **Created** at the top of each row to check the order. Older sessions include the date. **First seen** identifies a missing creation time.
- The clock next to the status shows elapsed time since the current task began, including time waiting for input. A new task in the same session resets the timer. If the task start is missing, **Session** or **Seen** identifies a timer based on the session start or first observation.
- The left side shows working sessions and requests that need input, approval or a status check. Idle, completed and stopped sessions appear only in History. Resuming a task brings it back into the flow.
- **History** previews up to six recent sessions including current work. Use **See all** or **⌘F** to browse everything and search by task name, project, agent or status. Close a detail to return to the same search.
- Use the moon or sun button to switch between dark and light mode. Choose **Appearance → System** in Settings to follow macOS again.
- A **pink knot** marks a request for input. Open the row to see the question and available options. Click **Needs you** to show only those sessions. A session with three questions counts once.
- A dashed line marks a permission request or a request whose status needs checking. Permissions, ordinary prose and completion never turn into knots.
- Open Settings to change agents, language, appearance, menu bar or Dock badge. Deselect every agent and save to pause detection.

![Four fictional sessions in dark mode](../media/dark-en.png)

## What stays in History

Stillflow keeps one local summary per observed session starting with version 0.12.0. It does not import entire chat histories or save questions or answers. Confirmed completed or stopped sessions retain that status after leaving the live window. If the outcome is unknown, the record becomes a **Past session**. Deselecting an agent hides its history. [Storage details](../PRIVACY.md)

## How sessions are counted

Orca, terminal apps and editors can host an agent. Stillflow does not scan their task lists. One provider and session ID produce one row. Two sessions with the same project and title stay separate. Selecting Claude includes live Claude registrations in [Orca account profiles](https://github.com/stablyai/orca/issues/35957). Codex uses its [default shared history](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/codex.mdx). Isolated extra accounts and custom directories may be invisible.

## Coverage

| Agent | What shows up |
| --- | --- |
| Claude Code | A live process matched to session metadata. While waiting, Stillflow looks for an unanswered `AskUserQuestion` in the session tail. An explicit input marker can appear without text. |
| Codex | Local CLI and desktop events, synchronous or asynchronous input requests and matching answers by call and question index. Explicit internal and delegated work is excluded. |
| Gemini CLI | Unresolved `ask_user` calls in the latest message of a local chat. |
| Grok Build | Structured question calls matched to subsequent tool updates by ID in local session data. |

**App only** means Stillflow recognizes a running app without readable session details. It does not read window contents or browser chats. Cloud-only threads, custom data directories, delayed writes and records beyond read limits can leave gaps.

Codex, Gemini and Grok use a six-hour activity window, with at most 48 Codex files and 24 files per other provider inspected for session state. Watch for limited coverage and read errors on the board. A crash can leave an unanswered request behind. Stillflow switches requests to a gray **Check original conversation** state after 30 minutes without a Codex file update, or 30 minutes after a Gemini or Grok question. A Codex turn ending without an observed answer to an asynchronous question also gets this state. The preview disappears until a live request can be verified.

A `?` in the menu bar or Dock means there is an unconfirmed request or incomplete coverage. A `1+` means one confirmed session needs input and there could be others.

## Return to the conversation

Questions and choices are read-only. If available, use **Go to app** or **Go to terminal**. The Codex app opens a thread link. Claude activates the running app. Supported Claude Code and Codex terminal sessions are rechecked before switching. macOS may ask for Automation permission the first time you choose to switch terminal tabs. Detection works without it. When you choose to switch, Stillflow can [resolve an Orca session](https://github.com/stablyai/orca/blob/main/src/main/runtime/agent-conversations/agent-conversation-address.ts) and select a uniquely verified local tab. For ambiguous tabs or terminals inside other editors, it may only bring the host app forward. If the session or host cannot be verified, switching stops.

![Read a question and return to its app](../media/question-en.png)

## Upgrading

Version 0.12.3 keeps preferences and history from earlier 0.12.x releases. Select **Oldest session first** for the 0.12.1 ordering. For earlier releases, the picker preselects any saved Claude and Codex choices. Confirm them before detection starts. Previous task and knowledge files remain in place and are outside the new board.

Hooks and Slack bot integrations that you opted into in older versions may still run independently. If you no longer use them, disable them in the earlier version before upgrading. Stillflow leaves external settings untouched. [Storage and migration details](../PRIVACY.md)
