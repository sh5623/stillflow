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
| **Just the board** | Pick the sources to follow or add tasks to an empty board. You can set up an agent later. |
| **Create an agent** | Choose a project folder and a signed-in Claude Code or Codex CLI. The local agent drafts handoff notes and suggests guidelines. Change its name, image, role, model or effort at any time. |
| **Connect an existing bot** | Available when Stillflow finds the Orca CLI and a profile. Your bot keeps its memory, automations, permissions and Slack connection. |

Use **Source settings** to choose which tools appear on the board. Displaying a conversation does not save it to Memory. If a bot or another tool manages your Markdown folder, choose **Connect existing folder** and leave **Save new knowledge here too** off.

<details>
<summary>First launch, profiles and Slack</summary>

![First launch with an existing bot available, a new agent option and a board-only option](media/setup-en.png)

- **Source settings** lets you choose active Claude Code sessions, recent local Codex activity, Orca sessions and the selected bot’s tasks and assignments. With the Orca CLI installed, use **Add integration** to select a profile.
- Under **Profile → Model and effort**, Stillflow passes only the options you set to the local CLI. Unset options use the isolated CLI defaults. The account or model may differ from your terminal. Orca manages model and effort for existing bots.
- Click **agent** or the connected profile at the top for **Rules & delivery** and **Profile**. Local agents call the CLI when requested. Provider charges may apply.
- A connected profile follows the bot’s name and uploaded photo. Choose **Customize on this Mac** to keep a separate name or picture. Use PNG, JPEG, WebP, GIF or AVIF up to 10 MB, with both sides at least 128 pixels. Stillflow saves a centered 512 × 512 PNG from the first frame.
- Orca manages the Slack identity. Creating a local profile or changing its photo leaves Slack unchanged. Create your first bot in Orca. To connect an existing bot to Slack, request a connection card from **Profile** and approve it in Orca.

</details>

### Share a guideline across Claude Code and Codex without a bot

1. Select **Create an agent**, choose a project folder and pick a CLI. You can start with just one tool.
2. Under **agent → Rules & delivery**, enter “Start invitation subject lines with the date.” Choose **Add candidate → Save as guideline**. Choose **Just once** to leave it out of future sessions.
3. Under **Automatic context**, choose **Connect sessions** for each tool that should receive the guideline. Review the hook in your CLI, then start a fresh session at the project root.

Each connected session receives approved guidelines. A handoff note goes to the next new session once. Choose **Disconnect** to stop delivery to a tool or **Revoke** to retire one guideline.

<details>
<summary>In development · Automatic project reviews and manager settings, unavailable in v0.6.4</summary>

In the [public v0.6.4 release](https://github.com/sh5623/stillflow/releases/tag/v0.6.4), you add guidelines yourself as shown above. The development build adds **Use default agent** to assign a reviewer to a project. The current download does not include automatic reviews.

- **Review and approval** — While Stillflow is running, the reviewer can check the last response from a connected session after two quiet minutes. Open **Review** to see the proposal and a short supporting quote. Edit it if needed. Only approved guidelines reach future sessions.
- **Usage and sharing** — Reviews are limited to one per session and three per project in a rolling 24 hours. The reviewer’s provider may receive the last response, approved guidance and up to eight previous proposals to avoid repeats. Choosing a different reviewer can share data across services and use your quota.
- **Sources and managers** — Sources control what you see. Hiding a feed leaves review and delivery active. Stop each separately under **Rules & delivery**. In **Profile → Assigned bot**, choose a folder to pause local reviews there. Leave the folder blank to assign all projects to the bot. Losing the connection never restarts them automatically.
- **Knowledge folders** — Existing folders open read-only, even at the built-in location. To restore write access, review **Source settings → Allow writing notes here**. Assigning all projects to a bot blocks folder writes by Stillflow. Project guidelines stay in the profile.
- **Model and effort** — Set these per tool during onboarding or in the profile. Existing bots use Orca’s conversation and automation settings.

</details>

## When it’s your turn

**Your turn** shows tasks awaiting a reply across all sources in the current space. Several questions on one task count once. Read the summary, then expand the original request, completion criteria or attached report when available. Knowledge suggestions under **Review later** stay out of the reply count.

| Where the question came from | How to respond |
| --- | --- |
| Slack question with a bot-provided message location | Choose **Open thread in Slack**. You can copy a draft, then send it yourself in the thread. |
| Tracked Orca task without a Slack location | If Stillflow verifies the original conversation, choose **Review reply**. Check the destination, edit the exact message and choose **Send via Orca**. The bot can act on your reply. |
| Bot conversation without a Slack location | Choose **Open original conversation in Orca** and reply there. If you have a draft, you can copy it on the way. Opening the conversation sends nothing. |
| Codex or Claude desktop | Codex opens the matching thread when verified. Stillflow can bring an identified Claude app forward. Select the conversation there. |
| Claude Code or Codex CLI | Open the matching terminal, then paste your reply or select an option. Handle execution approvals in the original window. |
| A task you added | Your reply stays on this Mac. |

**An accepted reply is only the first step.** Stillflow checks separately for the agent’s response. The board reflects completion when the source updates. A connected Slack thread may also show the message with “via Orca” next to the sender. To post as yourself, use **Copy reply only** and paste into the Slack thread that asked the question.

<details>
<summary>Missing a question or having trouble opening a window?</summary>

- **Can’t send a reply?** If a bot registers a question from a different conversation than the one linked to the task, Stillflow blocks direct delivery. Reply once in the conversation or Slack thread where you received the question.
- **Source settings → Detect requests in bot conversations** is off by default. It checks the last bot response in each conversation active within 24 hours for explicit requests. This can include shared conversations. A tracked question in the same thread takes priority. Enable this again when you switch bots.
- Later messages or ambiguous wording can hide a question. For important decisions, ask the bot to register a task awaiting your reply in the original conversation.
- If Orca is minimized or has multiple windows, follow the message by the button and check the conversation title. If the question or connection has changed, refresh before trying again.
- Terminal, iTerm2 and Ghostty 1.4 or later with tty and PID support may request macOS Automation access. cmux needs a reachable CLI with surface tty information. tmux needs one attached client on its default server and a supported outer terminal. For ambiguous, remote or restored sessions, open the right window yourself. Stillflow never types into a terminal or presses Return.
- Interviews follow the connected bot’s own workflow. If it supports interviews, enable **Source settings → Interview questions and answers** to browse previous records in **Memory → Decisions**.

</details>

### Answer in Slack

1. Connect a Slack-enabled Orca bot. In **Profile** or **Rules & delivery**, select **Review setup**. Expand **Review bot instructions** to inspect the change before choosing **Connect**. [Preview the confirmation](media/slack-en.png).
2. To include questions outside tracked work, also enable **Source settings → Detect requests in bot conversations**. This is a separate choice for the selected bot.
3. Open a linked question in Slack. The bot can report a direct reply from the owner to that specific message. Stillflow then removes the question from **Your turn**. A new question in the same thread can appear again.

A queued post or a scheduled summary may have no confirmed message location. On supported questions, **Find Slack original** lets you review a request to your connected bot to check the original delivery in your private DM. The request uses your bot’s permissions and may use model credits. Your draft stays local. A link in the body might just be a reference. In these cases, use the original Orca conversation. If you already answered, choose **Already replied elsewhere**. You can undo this under **Your turn → Answered questions** while the question is still at its source. These marks last up to 24 hours and do not complete the underlying task.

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

New installations store notes in <code>~/.stillflow/knowledge</code>. Upgrades preserve your selected folder. **Source settings → Connect existing folder** reads your Markdown in place. Switching folders leaves both collections intact.

**Save new knowledge here too** adds the required folders and <code>.stillflow</code>. Stillflow edits only notes it created. Keep the folder read-only if another tool acts on files in <code>inbox</code>.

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
