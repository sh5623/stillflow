<p align="center"><img src="web/src/stillflow/assets/Grove-Symbol.svg" width="56" alt=""></p>
<h1 align="center">Stillflow</h1>
<p align="center"><strong>Switch AI tools. Keep your project guidelines.</strong><br>See what needs your reply in Claude Code, Codex and Orca. Choose which decisions to carry into the next session.</p>
<p align="center">English · <a href="README.ko.md">한국어</a></p>
<p align="center">
  <a href="https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-macOS.zip"><strong>Download for Mac</strong></a> · <a href="https://github.com/sh5623/stillflow/releases/download/v0.6.2/Stillflow-en.mp4">Download MP4 (26s)</a>
</p>

[![Open the pink knot on an invitation task, read why the date gets cut off on phones and edit the reply before sending it through Orca.](media/stillflow-en.gif)](https://github.com/sh5623/stillflow/releases/download/v0.6.2/Stillflow-en.mp4)

<p align="center"><sub>v0.6.2 · Fictional tasks<br><a href="media/light-en.png">Light</a>　<a href="media/dark-en.png">Dark</a>　<a href="media/question-en.png">Question and context</a>　<a href="media/reply-en.png">Reply preview</a></sub></p>

A bot preparing a gallery invitation asks, **“The date gets cut off on phones. Which subject line should we use?”** Open the pink knot to see the context and options.

For this invitation, you reply, “Move the date to the front.” If that should apply to future shows, save **“Start invitation subject lines with the date”** as a project guideline. You can draft in Claude Code and give Codex the same guideline for the next show.

## Get started

Unzip the [Mac download](https://github.com/sh5623/stillflow/releases/latest/download/Stillflow-macOS.zip) and open **Stillflow.app**. Requires **Apple silicon and macOS 14 or later**. This locally signed beta has no Apple notarization, so macOS may block it. See the [release checksums](https://github.com/sh5623/stillflow/releases/latest) or [build from source](CONTRIBUTING.md).

| Choose a starting point | What you get |
| --- | --- |
| **Use default agent** | Pick the tools you work with and choose a project folder. Review the changes to enable one reviewer for that project. |
| **Use existing bot** | Keep your bot's memory, interviews, schedules, permissions and Slack connection. Stillflow pauses local reviews when the bot manages your work. |
| **View only** | Start without AI calls or hooks. Other sources and an existing knowledge folder are also available. |

**Upgrading?** Quit Stillflow before replacing the app. Existing knowledge folders open read-only. To save notes there again, check **Source settings → Allow writing notes here**. Stillflow keeps the folder read-only if a bot manages all projects.

**Source settings** controls which work you see. Hiding a feed leaves approved reviews and delivery active. Stop each separately under **agent → Rules & delivery**. In **Profile → Assigned bot**, leave the folder blank to assign all projects or choose a folder to limit the assignment. A paused or disconnected bot never triggers local reviews.

### From a finished result to the next session

1. Choose **Review connection** to check the project, tools, reviewer, cost and settings. After confirmation, Stillflow registers session start and stop hooks. The CLI may require trust approval.
2. Keep Stillflow running and open a new session at that project's root. After two quiet minutes, the designated AI can review the most recent result. Each project allows three calls per rolling 24 hours, one per session. Review sooner or turn it off under **agent → Rules & delivery**.
3. Open **Review** for a proposal and its supporting quote. A short question can clarify scope or a change to an existing rule. Approve, edit or choose **Just once**. These proposals do not increase the pending reply count.
4. Approved rules appear under **Memory → Guidelines** and reach connected tools in new project sessions. Revisions require approval again. Keep, edit or revoke a rule. Rules come up for review after 30 days. Delivery and confirmed use are tracked separately.

**What the reviewer receives** includes the last response, approved guidelines and up to eight previous proposals to avoid repeats. Choosing a reviewer from another provider can share data across services. Displaying a conversation does not save it to Memory. [Review data and permissions](PRIVACY.md)

<details>
<summary>First launch, profiles and Slack</summary>

![First launch with an existing manager available](media/setup-en.png)

- **Source settings** lets you choose active Claude Code sessions, recent local Codex activity, Orca sessions and the selected bot’s tasks and assignments. With the Orca CLI installed, use **Add integration** to select a profile.
- Set the model and effort per tool during setup or under **Profile → Model and effort**. Stillflow passes only explicit options to the local CLI. Unset options use the isolated CLI defaults. The account or model may differ from your terminal. Orca manages model and effort for existing bots.
- Click **agent** or the connected profile at the top for **Rules & delivery** and **Profile**. Manual requests and opt-in project learning can incur provider charges.
- A connected profile follows the bot’s name and uploaded photo. Choose **Customize on this Mac** to keep a separate name or picture. Use PNG, JPEG, WebP, GIF or AVIF up to 10 MB, with both sides at least 128 pixels. Stillflow saves a centered 512 × 512 PNG from the first frame.
- Orca manages the Slack identity. Creating a local profile or changing its photo leaves Slack unchanged. Create your first bot in Orca. To connect an existing bot to Slack, request a connection card from **Profile** and approve it in Orca.

</details>

### Share a guideline across Claude Code and Codex without a bot

1. Select **Use default agent**, choose a project folder and pick a reviewer. You can start with just one tool.
2. Under **agent → Rules & delivery**, enter “Start invitation subject lines with the date.” Choose **Add candidate → Save as guideline**. Choose **Just once** to leave it out of future sessions.
3. Under **Automatic context**, choose **Connect sessions** for each tool that should receive the guideline. Review the hook in your CLI, then start a fresh session at the project root.

Each connected session receives approved guidelines. A handoff note goes to the next new session once. Choose **Disconnect** to stop delivery to a tool or **Revoke** to retire one guideline.

## When it’s your turn

**Your turn** shows tasks awaiting a reply across all sources in the current space. Several questions on one task count once. Read the summary, then expand the original request, completion criteria or attached report when available. Knowledge suggestions under **Review later** stay out of the reply count.

| Where the question came from | How to respond |
| --- | --- |
| Verified Orca conversation, with or without a Slack link | Choose **Review reply**, check the destination and edit the message, then choose **Send via Orca**. **View in Slack** opens the source without copying or sending a draft. |
| The question came from another chat or the recipient is unclear | If the bot linked the Slack message, choose an option or write a reply. Select **Copy and open thread in Slack**, then paste and send it there. [See the reply panel](media/thread-en.png) |
| Registered owner action | **Needs attention** can mean a manual step or an unverified destination. Check the item number in Orca Items. |
| Codex or Claude desktop | Codex opens the matching thread when verified. Stillflow can bring an identified Claude app forward. Select the conversation there. |
| Claude Code or Codex CLI | Open the matching terminal, then paste your reply or select an option. Handle execution approvals in the original window. |
| A task you added | Your reply stays on this Mac. |

**Reply in one place.** Before sending, Stillflow checks the conversation, question version, local marks and any confirmed Slack response. When multiple items in a chat need your reply, use the original conversation. Stillflow never automatically retries an uncertain delivery. Bot confirmation of Slack replies can take time.

**An accepted reply is only the first step.** Stillflow checks separately for the agent’s response. The board reflects completion when the source updates. A connected Slack thread may also show the message with “via Orca” next to the sender. To post as yourself, use **Copy reply only** and paste into the Slack thread that asked the question.

<details>
<summary>Missing a question or having trouble opening a window?</summary>

- **Can’t send a reply?** If a bot registers a question from a different conversation than the one linked to the task, Stillflow blocks direct delivery. If the bot linked the exact Slack message, choose **Open thread in Slack**. You can also select an option or write a reply and choose **Copy and open thread in Slack**. Paste and send it once in the thread. Opening the thread leaves the question pending.
- Chat wording never creates a pending item. A bot should register decisions as **Needs you** on the original item and include structured choices where appropriate.
- Explicitly snoozed items and manual actions without a reply route that have an active scheduled wake appear under **Waiting**. The original state is checked again when due.
- If Orca is minimized or has multiple windows, follow the message by the button and check the conversation title. If the question or connection has changed, refresh before trying again.
- Terminal, iTerm2 and Ghostty 1.4 or later with tty and PID support may request macOS Automation access. cmux needs a reachable CLI with surface tty information. tmux needs one attached client on its default server and a supported outer terminal. For ambiguous, remote or restored sessions, open the right window yourself. Stillflow never types into a terminal or presses Return.
- Interviews follow the connected bot’s own workflow. If it supports interviews, enable **Source settings → Interview questions and answers** to browse previous records in **Memory → Decisions**.

</details>

### Answer in Slack

Bot instructions require registration and verification before asking for a decision. If registration fails, the bot should report the failure in its usual channel. Status messages and optional suggestions do not qualify. Numbered interviews keep their existing queue.

1. Connect a Slack-enabled Orca bot. In **Profile** or **Rules & delivery**, select **Review setup**. Expand **Review bot instructions** to inspect the change before choosing **Apply**. Existing connections may offer **Review decision tracking update**. [Preview the confirmation](media/slack-en.png).
2. For numbered interviews, optionally turn on **Source settings → Interview questions and answers → Link interviews to Slack**.
3. To reply in Slack, choose **View in Slack** or **Open thread in Slack**. If a thread has multiple questions, check the task number and title shown with the text to copy. Send your reply in that thread. Once the bot confirms the answer, Stillflow clears the matching question.

A queued post or a scheduled summary may have no confirmed message location. For supported numbered interviews, **Find Slack original** lets you review a request to your connected bot to check the original delivery in your private DM. The request uses your bot’s permissions and may use model credits. Your draft stays local. A link in the body might just be a reference. In these cases, use the original Orca conversation. If you already answered, choose **Already replied elsewhere**. You can undo this under **Your turn → Answered questions** while the question is still at its source. These marks last up to 24 hours and do not complete the underlying task.

**Remove question tracking** removes the local helper and the section it added to the bot’s instructions. The bot’s own Slack connection stays in place. A new local agent includes setup guidance and can use tracking once connected to a Slack-enabled Orca bot.

### Numbered interviews

When the selected bot supplies the original question numbers and IDs for a single delivery, **Your turn** counts it once. Open it to see each question, its context and any options. Write only the answers you’re ready to give. Copying preserves the original numbers, even when only question 2 remains. Each item keeps its own history in Memory. The bot’s interview queue determines which questions remain open.

### While you’re in another app

Open **Settings (⌘,) → Reply notifications**, allow macOS notifications and choose **Test notification**. New requests show a count while you’re in another app or Stillflow is minimized. Tasks already waiting at startup stay quiet. [See notification settings](media/alerts-en.png)

Click the menu bar icon to open **Your turn**. Menu bar and Dock counts cover all visible spaces. By default, closing the window keeps background checks running. If Slack already alerts you, you can mute just the connected bot’s notifications in Stillflow. **⌘Q** stops monitoring and notifications. External bots and installed session hooks run independently.

## Keep what helps next time

**Sending a reply does not automatically save it to Memory.** Permission to send one invitation applies once. A guideline such as “Start with the date and check the subject line on a phone” can help with every show.

[![Write a guideline for invitation titles, approve it and link the reviewed version to a local agent’s Gallery project.](media/memory-en.gif)](media/memory-en.png)

1. Open **Memory → New note**, write what will help next time and choose **Save for review**. On supported tasks, you can also start with **Save what you learned**.
2. Open **Your turn → Review later**. Edit the candidate, choose a category and select **Approve and save**. Archive one-time exceptions.
3. Open the saved note in **Memory** and choose **Review and reuse → Use in a project**. Choose a local agent’s project and select **Link**. [See the linked project](media/memory-en.png)

Each project can use up to three notes of 400 characters each, excluding evaluations. The linked revision is available to local drafts and startup hooks you enable. Editing or pausing a note stops new delivery until you link it again. **An external Orca bot manages its own memory.**

<details>
<summary>Existing Markdown folders and knowledge categories</summary>

**Source settings → Connect existing folder** reads your Markdown in place. Switching folders leaves both collections intact.

A new default agent can start with a fresh collection in <code>~/.stillflow/knowledge</code>. Existing folders open read-only. Review write access again in **Source settings** after upgrading. A bot assigned to all projects locks folder writes. Project learning rules are stored separately in the project profile.

**Allow writing notes here** adds the required folders and <code>.stillflow</code>. Stillflow edits only notes it created. Keep the folder read-only if another tool acts on files in <code>inbox</code>.

Memory groups project maps (<code>areas</code>), workflows (<code>loops</code>), guidelines (<code>judgment</code>), lessons (<code>lessons</code>), candidates (<code>inbox</code>), evaluations (<code>evals</code>) and templates (<code>kit</code>). Search the text, follow <code>[[links]]</code> or reveal a file in Finder.

Stillflow may suggest reviewing answers or recurring instructions you recorded on completed work tasks. Personal tasks and external chat transcripts are excluded. You can revisit flagged notes and app-created notes last verified at least 30 days ago.

</details>

<details>
<summary>Leave a one-time note for the next session</summary>

1. Choose **Note what's left** for interrupted work or **More actions → Note for a later session** on other supported tasks. The source stays read-only. Only the text in the separate note field goes to the recipient.
2. Stillflow preselects the original AI when it can identify one. Use **Copy note** to deliver it yourself or enable automatic delivery for the next fresh session. Optional AI drafting shares the note with your selected agent.
3. Under **agent → Rules & delivery**, connect just the tools you want. Review the settings change and the CLI’s <code>/hooks</code> entry, then approve any required trust prompts. Start a fresh session at the exact project root. Subfolders and other worktrees do not match. A hook receipt cannot tell you whether the model followed the note.

</details>

## Data and limits

Stillflow reads selected sources on your Mac. Sign in with each AI tool directly. Requests you initiate run through the selected CLI or Orca bot and are subject to that service’s policies. Manual tasks and replies are stored in local JSON, and notes in Markdown, without additional encryption. Hiding personal tasks leaves the files intact. [See storage and permissions](PRIVACY.md)

The visible board refreshes about every three seconds. Short or unlogged sessions may be missed. Assignments and workers share a row when their identifiers match. Unverified matches may appear separately. **Live** shows connection status. **All sources** clears the source filter. Switching between English and Korean preserves the original task titles.

[Report an issue](https://github.com/sh5623/stillflow/issues/new/choose) · [Build and contribute](CONTRIBUTING.md) · [Release notes](CHANGELOG.md) · [Third-party notices](NOTICE.md)
