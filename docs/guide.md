# Using Stillflow

[Quick start](../README.md) · [한국어](guide.ko.md)

## Start with just the board

The **Orca sessions** checkbox works without a bot. With no tools selected, try the example or open **Source settings**. Same-name tasks have a number and, when available, a question preview. If Stillflow cannot verify a destination, return to the original window yourself.

A **?** means coverage is incomplete. Stillflow checks up to the newest 48 Codex files from the last two days and shows records changed within six hours. Excluded files are not a count of questions. Previously seen waits that disappear without a confirmed resolution are marked unverified. Short sessions, plain-text questions and missing logs can be missed.

**Review results** separates a finished turn from your review. When you open a structured Codex CLI question, Stillflow follows that turn if it can identify the terminal and turn. Disable this in Settings. **Track result** follows a session separately. Choose **Later** on a returned turn to revisit it in 1, 4 or 24 hours. When a new turn starts or the source disappears, the original time and unverified status remain. Stillflow will not open a different turn in its place. No separate reminder notification is sent.

## Keep one decision

1. Check the result, mark it reviewed and expand **Save a local decision**. Stillflow does not import your terminal reply.
2. Choose an unconnected project and type a sentence. **Save on this Mac** keeps the decision in an app profile without installing hooks, calling AI or writing to the project.
3. **Copy guideline** reuses the text. **Guideline and delivery settings** lets you connect future sessions separately. For a connected project, use **Keep a project guideline** to review scope and exceptions. Bot-owned projects continue to use the bot’s own process.
4. To get AI suggestions, review the tools, reviewer, what gets shared and CLI usage before enabling learning. Check actual use separately from delivery.

## Get started

Unzip the [Mac download](https://github.com/sh5623/stillflow/releases/download/v0.11.0/Stillflow-macOS.zip), move **Stillflow.app** to Applications and open it. Requires **Apple silicon and macOS 14 or later**. This locally signed beta has no Apple notarization. If macOS blocks the app, review the [release and SHA-256 checksums](https://github.com/sh5623/stillflow/releases/tag/v0.11.0) and [Apple’s guidance](https://support.apple.com/guide/mac-help/mh40616/mac). You can also [build from source](../CONTRIBUTING.md).

Select your tools and choose **View work only → Open board**. You can start without a bot, learning hooks, AI reviews or a knowledge folder. Choose **Try an example** to rehearse the order retry with fictional sessions. Nothing is sent, saved or run.

Personal is hidden on new installations. Use **Settings → Show personal space** to bring it back. Record a task from Settings or use **Record a task** on a board with manual entries. Existing preferences and records are preserved.

[First screen](../media/setup-en.png) · [Orca bot reply example · 26s](https://github.com/sh5623/stillflow/releases/download/v0.6.2/Stillflow-en.mp4) · [Data and permissions](../PRIVACY.md)

## When you face the same decision twice

After checking the result, keep the decision for this task or choose **Keep a project guideline**. Specify the project, scope and exceptions. Guidelines work without a Markdown folder.

**Decide → review the result → approve a guideline → check delivery → confirm use or revise.** A retry policy you chose in Codex can reach a new Claude Code session in the same project. Check the result before choosing **Confirm use**. Asked again? Link the rule under **Already decided?** and open **Revisit a repeated decision** in Activity. Keep it, edit its exceptions or revoke it.

| Goal | Where to start | Who manages it |
| --- | --- | --- |
| Follow sessions and results | Open the board | Answer and approve in the original tool |
| Reuse a decision | **More connections → AI reviews and delivery**, or use **Settings → Project guidelines and memory** | A local project profile, with explicit consent for reviews and delivery |
| Keep an existing bot and work-brain | **More connections → Connect existing Orca bot**, then optionally select a folder | Your bot keeps its memory and delegation. Existing documents open read-only in place |
| Manage Markdown notes | Create or link a collection in **Source settings** | Only app-created documents in a folder with write access can be edited |

<details>
<summary>Existing bots, Slack and project assignments</summary>

**Already working with a bot and shared knowledge?** Your bot keeps its delegation, interviews, schedules, permissions, Slack connection and memory. A bot connected during initial setup manages all projects. Bot-managed scopes exclude local reviews and session delivery. Linking a shared knowledge folder keeps files in place and does not copy them into project guidelines. Enable interview history only for a bot that uses it.

**To add a bot**, choose **Add agent → Connect an existing bot** and pick an available bot. If needed, create one in Orca and click **Refresh bots**. If a bot already manages all projects, choose a project folder for the new bot. To reuse a bot, choose **Already connected → Add to another project**. Your board sources stay the same.

**Upgrading?** Quit Stillflow before replacing the app. Existing knowledge folders open read-only. To save notes there again, check **Source settings → Allow writing notes here**. Stillflow keeps the folder read-only if a bot manages all projects.

**Source settings** controls which work you see. Hiding a feed leaves approved reviews and delivery active. Stop each separately under **Managers → Rules & delivery**. In **Profile → Assigned bot**, leave the folder blank to assign all projects or choose a folder to limit the assignment. A paused or disconnected bot never triggers local reviews.

</details>

### Save your first guideline and check delivery

1. Choose **More connections → AI reviews and delivery** on the first screen or start after reviewing a result. Your existing board sources and knowledge permissions stay intact.
2. Select tools and a project folder, then choose **Review connection**. Check which AI will receive your final responses. **Enable learning** registers session start and stop hooks in the selected tools. Reviews may share results across providers and use CLI quota.
3. Choose **Write your first guideline** on the board or open **Managers → Rules & delivery**. Enter “Return the existing order for retries with the same key and payload.” Choose **Review guideline**, check the wording, then choose **Save as guideline** or **Just once**. You can do this before you receive any suggestions.
4. Under **Automatic context**, check for **Hook registered**. Use **Connect sessions** only for tools that are still disconnected. Check `/hooks` in each CLI and approve only hooks you trust. Open a new session at the exact project root. Subfolders and other worktrees are outside its scope.
5. Open **Memory → Guidelines → Check delivery, edit or revoke** to see delivery receipts. **Use unconfirmed** means you still need to check whether the AI followed the guideline. Choose **Confirm use** after seeing it in the result. Choose **Revoke** to stop future delivery.

**Suggestions from your work** are optional. With Stillflow running, the selected AI can review the final response after two quiet minutes. Reviews are limited to one per session and three per project in a rolling 24 hours. Use **Managers → Rules & delivery** to review a pending result sooner or stop learning. Very short or long results and some sensitive patterns are skipped. A review may find no new evidence.

Open **Review** to read the evidence, edit or approve the proposal. Suggestions stay separate from the pending reply count. Revisions also require approval. Revisit guidelines after 30 days.

The reviewer receives the final response, approved guidelines and up to eight earlier proposals to prevent duplicates. [Review data and permissions](../PRIVACY.md)

<details>
<summary>First launch, profiles and Slack</summary>

![First launch with local tools available](../media/setup-en.png)

- **Source settings** lets you choose active Claude Code sessions, recent local Codex activity, Orca sessions and the selected bot’s tasks and assignments. With the Orca CLI installed, use **Add integration** to select a profile.
- Set the model and effort per tool during setup or under **Profile → Model and effort**. Stillflow passes only explicit options to the local CLI. Unset options use the isolated CLI defaults. The account or model may differ from your terminal. Orca manages model and effort for existing bots.
- Click **Managers** or the connected profile at the top for **Rules & delivery** and **Profile**. Manual requests and opt-in project learning can incur provider charges.
- A connected profile follows the bot’s name and uploaded photo. Choose **Customize on this Mac** to keep a separate name or picture. Use PNG, JPEG, WebP, GIF or AVIF up to 10 MB, with both sides at least 128 pixels. Stillflow saves a centered 512 × 512 PNG from the first frame.
- Orca manages the Slack identity. Creating a local profile or changing its photo leaves Slack unchanged. Create your first bot in Orca. To connect an existing bot to Slack, request a connection card from **Profile** and approve it in Orca.

</details>

## When it’s your turn

**Your turn** shows tasks awaiting a reply across all sources in the current space. Several questions on one task count once. Read the summary, then expand the original request, completion criteria or attached report when available. Knowledge suggestions under **Review later** stay out of the reply count.

| Where the question came from | How to respond |
| --- | --- |
| Verified Slack original with bot reporting enabled | Choose **Review reply**, check the asking conversation and original thread, then **Send via Orca**. The bot reports the outcome in the thread. |
| Other verified Orca conversation | Choose **Send via Orca**. When the original DM is missing, leave the checkbox off to skip a thread report. Select it only if you want the bot to verify the recipient and original question before reporting there. |
| Several decisions share a chat or a different chat asked the question | Review the actual asking conversation and the first line of the message. The item number, question ID and version identify which decision you’re answering. |
| Registered owner action | **Needs attention** can mean a manual step or an unverified destination. Check the item number in Orca Items. |
| Codex or Claude desktop | Codex opens the matching thread when verified. Stillflow can bring an identified Claude app forward. Select the conversation there. |
| Claude Code or Codex CLI | Open the matching terminal, then paste your reply or select an option. Handle execution approvals in the original window. |
| A task you added | Your reply stays on this Mac. |

**Reply in one place.** Before sending, Stillflow checks the conversation, question version, local marks and any confirmed Slack response. Stillflow never automatically retries an uncertain delivery. Bot confirmation of Slack replies can take time.

**The knot marks your turn.** When Orca accepts your answer to a registered question, the knot unties and the question leaves the **Your turn** count. Unconfirmed replies stay knotted. The bot’s Slack report and completion of the original item are tracked separately. Check the item and thread before taking further action. A queued or unconfirmed post is never automatically retried.

If the question remains open after the bot responds, fails or takes too long to confirm the outcome, it returns to **Your turn** for inspection. The reply was already accepted. Check the original item in Orca without resending.

<details>
<summary>Missing a question or having trouble opening a window?</summary>

- **Can’t send a reply?** If the asking chat closed or the connection changed, refresh and check the item number in Orca Items. If you have a confirmed Slack original, you can reply in its thread.
- Chat wording never creates a pending item. A bot should register decisions as **Needs you** on the original item and include structured choices where appropriate.
- Explicitly snoozed items and manual actions without a reply route that have an active scheduled wake appear under **Waiting**. The original state is checked again when due.
- If Orca is minimized or has multiple windows, follow the message by the button and check the conversation title. If the question or connection has changed, refresh before trying again.
- Terminal, iTerm2 and Ghostty 1.4 or later with tty and PID support may request macOS Automation access. cmux needs a reachable CLI with surface tty information. tmux needs one attached client on its default server and a supported outer terminal. For ambiguous, remote or restored sessions, open the right window yourself. Stillflow never types into a terminal or presses Return.
- Interviews follow the connected bot’s own workflow. If it supports interviews, enable **Source settings → Interview questions and answers** to browse previous records in **Memory → Decisions**.

</details>

### Report outcomes in the original Slack thread

Stillflow uses the existing Orca bot and its Slack permissions. No additional Slack app or personal sign-in is needed. A thread notice in **Review reply** means the bot will be asked to report the outcome there. In a channel or group, other members can see the result. Check **View in Slack** before confirming.

**“via Orca” in the DM** comes from Orca’s per-chat mirroring setting. Your reply may also appear there when mirroring is on. Stillflow leaves this preference alone. The Slack menu under the Orca composer has a **Post this chat to Slack** switch that also affects other messages in that chat. The bot posts results separately using its existing permissions.

The bot is instructed to register decisions before asking, including choices in scheduled reports that affect the next action. Reports without decisions stay out of the count. Numbered interviews keep their existing queue.

1. Connect a Slack-enabled Orca bot. Choose **Review setup** on the board after setup, in **Your turn** or in **Profile**. Expand **Review bot instructions** before choosing **Apply**. Existing connections may offer **Review decision tracking update**.
2. For numbered interviews, optionally turn on **Source settings → Interview questions and answers → Link interviews to Slack**.
3. Review the answer and choose **Send via Orca** once. To answer manually instead, choose **View in Slack** before sending and reply only in the thread. Viewing the original leaves your draft and clipboard unchanged.

**Missing a question from a scheduled report?** Under **Your turn → Reply to a recent automation**, choose the result yourself. Eligible results are from the selected bot’s scheduled Slack DM runs in dedicated, unchanged chats within the past 24 hours. Reports stay out of notifications and pending counts. Use the original item for registered questions. For a report you already answered, **View receipt** shows its status and any verified original while the report remains available.

When delivery details are missing, **Find Slack original** lets you review a request to your connected bot to match that delivery to your private DM. This can use model credits. Your draft stays local. For an automation, choose **Refresh results** after the lookup. Related Slack links may be references. If you already answered a question, choose **Already replied elsewhere**. You can undo this under **Your turn → Answered questions** while the question is still at its source. Marks last up to 24 hours and do not complete the task.

**Remove question tracking** removes the local helper and the section it added to the bot’s instructions. The bot’s own Slack connection stays in place. A new local agent includes setup guidance and can use tracking once connected to a Slack-enabled Orca bot.

### Numbered interviews

When the selected bot supplies the original question numbers and IDs for a single delivery, **Your turn** counts it once. Open it to see each question, its context and any options. Write only the answers you’re ready to give. Copying preserves the original numbers, even when only question 2 remains. Each item keeps its own history in Memory. The bot’s interview queue determines which questions remain open.

### While you’re in another app

Open **Settings (⌘,) → Reply notifications**, allow macOS notifications and choose **Test notification**. New requests show a count while you’re in another app or Stillflow is minimized. Tasks already waiting at startup stay quiet. [See notification settings](../media/alerts-en.png)

Click the menu bar icon to open **Your turn**. Menu bar and Dock counts cover all visible spaces. By default, closing the window keeps background checks running. If Slack already alerts you, you can mute just the connected bot’s notifications in Stillflow. **⌘Q** stops monitoring and notifications. External bots and installed session hooks run independently.

## Keep a document in Memory

Use **Rules & delivery** for a project guideline. The steps below are for writing a Markdown note in a folder you have allowed Stillflow to manage and reusing it across projects. Permission to send one invitation applies once. A guideline such as “Start with the date and check the subject line on a phone” can help with every show.

[![Write a guideline for invitation titles, approve it and link the reviewed version to a local agent’s Gallery project.](../media/memory-en.gif)](../media/memory-en.png)

1. Open **Memory → New note**, write what will help next time and choose **Save for review**. On supported tasks, you can also start with **Save what you learned**.
2. Open **Your turn → Review later**. Edit the candidate, choose a category and select **Approve and save**. Archive one-time exceptions.
3. Open the saved note in **Memory** and choose **Review and reuse → Use in a project**. Choose a local agent’s project and select **Link**. [See the linked project](../media/memory-en.png)

Each project can use up to three notes of 400 characters each, excluding evaluations. The linked revision is available to local drafts and startup hooks you enable. Editing or pausing a note stops new delivery until you link it again. **An external Orca bot manages its own memory.**

<details>
<summary>Existing Markdown folders and knowledge categories</summary>

**Source settings → Connect existing folder** reads your Markdown in place. Switching folders leaves both collections intact.

The board and project guidelines work without creating a knowledge folder. Select **Also create a Markdown notes folder** during initial setup or create one later in Source settings to add sections and templates under <code>~/.stillflow/knowledge</code>. Existing folders open read-only. Review write access again in **Source settings** after upgrading. A bot assigned to all projects locks folder writes. Project learning rules are stored separately in the project profile.

**Allow writing notes here** adds the required folders and <code>.stillflow</code>. Stillflow edits only notes it created. Keep the folder read-only if another tool acts on files in <code>inbox</code>.

Memory groups project maps (<code>areas</code>), workflows (<code>loops</code>), guidelines (<code>judgment</code>), lessons (<code>lessons</code>), candidates (<code>inbox</code>), evaluations (<code>evals</code>) and templates (<code>kit</code>). Search the text, follow <code>[[links]]</code> or reveal a file in Finder.

Stillflow may suggest reviewing answers or recurring instructions you recorded on completed work tasks. Personal tasks and external chat transcripts are excluded. You can revisit flagged notes and app-created notes last verified at least 30 days ago.

</details>

<details>
<summary>Leave a one-time note for the next session</summary>

1. Choose **Note what's left** for interrupted work or **More actions → Hand off this task** on other supported tasks. The source stays read-only. Only the text in the separate note field goes to the recipient.
2. Review the tool and receiving session. Use **Copy note** to deliver it yourself or choose a session verified by both the board and the project hook. Only that session can receive the note when started or resumed in the same folder within seven days. Choosing **Next new session in this folder** explicitly lets the next session for that tool take the note, even if you start another task first. Existing queued notes retain their original behavior. Optional AI drafting shares the note with your selected agent.
3. Under **Managers → Rules & delivery**, connect just the tools you want. Review the settings change and the CLI’s <code>/hooks</code> entry, then approve any required trust prompts. Start a fresh session at the exact project root. Subfolders and other worktrees do not match. A hook receipt cannot tell you whether the model followed the note.

</details>

## Data and limits

Stillflow reads selected sources on your Mac. Sign in with each AI tool directly. Requests you initiate run through the selected CLI or Orca bot and are subject to that service’s policies. Manual tasks and replies are stored in local JSON, and notes in Markdown, without additional encryption. Hiding personal tasks leaves the files intact. [See storage and permissions](../PRIVACY.md)

The visible board refreshes about every three seconds. Short or unlogged sessions may be missed. Assignments and workers share a row when their identifiers match. Unverified matches may appear separately. **Live** shows connection status. **All sources** clears the source filter. Switching between English and Korean preserves the original task titles.

[Report an issue](https://github.com/sh5623/stillflow/issues/new/choose) · [Build and contribute](../CONTRIBUTING.md) · [Release notes](../CHANGELOG.md) · [Third-party notices](../NOTICE.md)

<details>
<summary>0.10.0 features and recovery</summary>

## [What’s new in 0.10.0](https://github.com/sh5623/stillflow/releases/tag/v0.10.0)

**Three strands represent one task.** A pink knot marks your turn. A dashed line marks a wait or interruption. Assignment counts and the last update time appear separately. Open a task to see the available creation, session or turn time.

- Tasks stay in place by default. Turn on **Sort by update** to keep new and updated tasks at the top of each space. Stillflow remembers the setting across launches. Turn it off to stop sorting at the current positions.
- Activity shows whole rows that fit. **See all** opens the searchable list and remembers your place when you close a detail.
- Source settings show the actual bot name. Changing the visible source preserves the project manager. After 30 seconds away, you can inspect tasks whose state changed.
- **Recent replies** shows the current Orca item and available closing note or assignment reports. Where several questions share an item, the report is shown as related work. For a session, select **Track result** from its details. A finished turn is separate from a reviewed result.
- Under **Review results**, compare the request with available evidence. Check a phrase in a file you select or an excerpt you paste. **Follow up** prepares an editable decision, next step and check. **Later** returns a result to the list in 1, 4 or 24 hours without sending another notification.
- After review, choose a local project, scope and exceptions to propose a guideline. Replacements still require approval. Link repeated questions yourself to see their 30-day count.
- If saved tasks are damaged, preview readable records or the previous copy. Continue read-only or confirm a restore. Recovery preserves the original separately.

</details>
