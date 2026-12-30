# Releases

## [0.12.3 beta](https://github.com/sh5623/stillflow/releases/tag/v0.12.3)

- Show the exact session creation time on every active row, using the same timestamp that determines its position. Label a first observation separately if needed.
- Show elapsed task time beside the status. The session order stays fixed as the task clock restarts.

## [0.12.2 beta](https://github.com/sh5623/stillflow/releases/tag/v0.12.2)

- Choose **Newest session first** (the default) or **Oldest session first** on the board. Stillflow remembers the direction across launches.
- Both directions use session creation time. Starting another task resets its clock without moving the session. Hover over the clock to compare the task and session start times.
- History continues to show the most recent activity first.

## [0.12.1 beta](https://github.com/sh5623/stillflow/releases/tag/v0.12.1)

- Keep the left-hand flow in session start order, oldest first. Activity and questions no longer reshuffle the list. History still shows the latest activity first.
- Display elapsed time for the current task. Label session-start and first-observation fallbacks when the provider omits the task start.
- Preserve existing history and preferences. Keep the original session time across new turns and restarts.

## [0.12.0 beta](https://github.com/sh5623/stillflow/releases/tag/v0.12.0)

- Show active work on the left, sorted by latest activity. Search all observed sessions in a local history panel. Switch appearance from the board.
- Verify the current Claude process across profiles and activate its terminal or host app. Use exact Orca tab navigation when the agent maps to a unique local handle.
- Choose Claude, Codex, Gemini and Grok on one screen. Monitoring starts only after confirmation.
- Follow local work as threads. Pink knots count sessions with input requests. Read questions and choices, then return to the source conversation.
- Group records by agent and session ID. Recognize live Claude registrations in hosted profiles without a second host feed. Separate app presence, approvals and uncertain requests from confirmed questions.
- Remove Slack and bot messaging, in-app replies, manual tracking, gallery, knowledge, automation and review workflows from the app and its packaged helpers. Previous user files and third-party settings remain in place. See [Upgrading](docs/guide.md#upgrading).

## [0.11.0 beta](https://github.com/sh5623/stillflow/releases/tag/v0.11.0)

- Check the menu bar and board for incomplete coverage. The Codex scan reports excluded files, failed reads and previously seen waits that cannot be verified.
- Deferred Codex CLI reviews keep a time and an opaque key when the original turn moves on. An unavailable reminder never opens a later response.
- Open the original window from the top of the details pane. Same-name sessions include a number and available question preview. Connect Orca sessions without configuring a bot.
- Save a project decision locally without AI calls, learning hooks or a Markdown folder. Sharing and AI reviews remain separate opt-ins.
- Original code is available under the MIT license. See [notices](NOTICE.md) for branding, media and third-party assets. This Apple silicon beta is locally signed and not notarized.

- Open a board without connecting a knowledge folder, adding a bot or enabling project learning. New installations hide Personal. Existing tasks, preferences and project assignments stay in place.
- Rehearse a duplicate order decision in the bilingual sample. Check the outcome, approve a reusable guideline or use it once, then distinguish delivery from confirmed use.
- Follow an identified Codex CLI turn after opening its structured question in the verified terminal. Reopen the original for review when that turn ends. Turn tracking off independently from manual reviews.
- Revisit a guideline from Activity after linking a repeated question. Review its exceptions, keep it or revoke it. See the current folder in Finder and disconnect it without moving files or changing the bot’s own settings.

## [0.10.0](https://github.com/sh5623/stillflow/releases/tag/v0.10.0)

- Keep board rows in place across session updates. Sort once on demand. The three strands show activity, the pink knot marks a pending reply, and the Updated column shows the time.
- Read recent activity without a second scrollbar. Open **See all** to search the full list and return to your place. Choose Orca sources by bot name.
- Follow your replies from the board, compare a request with the available result, defer review or mark it reviewed. An agent ending its turn does not confirm the work.
- Target an individual verified session for a one-time handoff. Keep approved project guidelines separate. Review scope and exceptions before approving a new or replacement guideline.
- Preview a damaged library, keep browsing readable tasks and choose whether to restore. Retain the previous saved copy and preserve damaged originals during recovery.

## [0.9.0](https://github.com/sh5623/stillflow/releases/tag/v0.9.0)

- Review the exact Orca conversation and question before sending, including when several questions share a chat or the asking chat differs from the task.
- Follow the bot’s result in the original Slack thread. When the DM has yet to be linked, a later thread report requires a separate choice in the preview.
- Browse recent scheduled Slack DM reports under **Your turn**. Reports stay out of counts and alerts. Changed chats and already registered questions are excluded.
- Hide accepted replies from the pending count while the bot works. If the question remains open after the turn or the check times out, inspect it without sending twice.
- Show structured Codex questions in the desktop app and CLI. Keep secret prompts and permissions in the original window.

## [0.8.0](https://github.com/sh5623/stillflow/releases/tag/v0.8.0)

- Try a sample decision and see how choosing Just once or saving a guideline changes the next session. The example makes no AI calls and saves no data.
- Start with the board or keep an existing Orca bot and link a knowledge folder read-only. Existing bots retain their assignments, interviews and memory.
- Set up a first local project from an unassigned board without changing existing feeds or folder permissions. Cancelling the initial learning prompt leaves the built-in notes folder untouched.
- Write a first guideline, review it and check delivery from the board or Memory. Delivery and confirmed use remain separate.

## [0.7.0](https://github.com/sh5623/stillflow/releases/tag/v0.7.0)

- Choose a project reviewer, keep an existing Orca bot, or start in view-only mode. Set local model and effort options per tool. Existing bots keep their own settings.
- Opt in to reviewing final results from selected CLI sessions. Check the evidence, edit or decline proposals, and share approved guidelines with future sessions.
- Choose what to display independently of project assignments. Existing knowledge folders open read-only. Review write access in Source settings after upgrading.
- Track registered bot decisions and numbered interviews. Ordinary chat wording no longer creates a pending reply. Review Slack question tracking in the bot profile if you previously enabled conversation detection.
- Send a reviewed reply to a verified Orca conversation. If the destination is ambiguous, prepare the reply in Stillflow and open the verified Slack thread to send it yourself. Keep delivery receipts across restarts.

## [0.6.4](https://github.com/sh5623/stillflow/releases/tag/v0.6.4)

- Detect explicit Korean choices and reply instructions without a question mark.
- Group recorded interview deliveries, preserve question numbers on partial replies, and keep the original records separate.
- Review a scoped request to the selected bot to recover an original Slack thread.

## [0.6.3](https://github.com/sh5623/stillflow/releases/tag/v0.6.3)

- Open the Slack thread when a connected bot reports the exact question location. Review and remove optional tracking in the agent profile.
- Clear a bot-confirmed answer, mark a question answered elsewhere, or undo that decision from Your turn.
- Review bot instructions, messages, folder access and profile changes in Stillflow’s own confirmation panel.

## [0.6.2](https://github.com/sh5623/stillflow/releases/tag/v0.6.2)

- Bring the original Orca conversation forward from a pending reply. Explain when the window is minimized, ambiguous or unavailable.
- Keep each reply knot continuous as the window resizes and the task is resolved.

## [0.6.1](https://github.com/sh5623/stillflow/releases/tag/v0.6.1)

- Opt into detecting explicit reply requests in the selected bot’s recent conversations, including messages longer than the conversation preview.
- Review these requests in Your turn and answer in the verified original conversation.
- Allow alerts while another app has focus, even if part of Stillflow remains visible. Check macOS delivery from notification settings.

## [0.6.0](https://github.com/sh5623/stillflow/releases/tag/v0.6.0)

- See pending tasks from the menu bar and Dock. Opt into private macOS alerts for new requests. Quit with ⌘Q to stop background checks.

- Edit and review the exact reply in the task panel. Keep internal IDs and question text out of outgoing replies.
- Distinguish acceptance from an observed agent response. Copy a clean reply to use in the original app.
- Distinguish desktop and terminal sessions. Navigate to supported local windows, tmux panes and cmux surfaces when identifiable.
- Keep optional provider controls out of local-only setup.

## [0.5.1](https://github.com/sh5623/stillflow/releases/tag/v0.5.1)

- One Your turn panel separates urgent replies from optional knowledge review. History is available in Memory.
- Put the summary and available report alongside question cards. Keep criteria and source text accessible.
- Review and send replies to a verified Orca thread. A changed question blocks delivery. An uncertain result is never sent again automatically.
- Adjust spacing, reading width and narrow-window layouts in both languages.

## [0.5.0](https://github.com/sh5623/stillflow/releases/tag/v0.5.0)

- Start a local Markdown collection automatically or connect an existing folder in place. Existing sources default to read-only.
- Capture lessons from work, review candidates in Questions, approve a category and revisit older notes.
- Link approved revisions to selected local projects. Pause knowledge that no longer applies and confirm actual use separately from hook delivery.
- Keep question replies at the source. Prepare a separate next-session note with a read-only reference and the original AI preselected when identifiable.

## [0.4.1](https://github.com/sh5623/stillflow/releases/tag/v0.4.1)

- Follow a linked Orca profile on this Mac and check Slack connection status without sending messages.
- Filter with All sources. Live shows connection status. Source settings has its own button.
- Return to the original conversation for pending questions or copy a draft. Start handoffs only from active or completed work.
- Replaced the separate Chat tab with task-based handoffs. Review registered hooks, queued notes, delivery receipts and confirmed use separately.

## [0.4.0](https://github.com/sh5623/stillflow/releases/tag/v0.4.0)

- Set up a named local agent with Claude Code or Codex, connect an existing Orca bot, or keep using the board alone.
- Review a one-time handoff, choose the recipient and share it with a future session.
- Approve, edit, skip or revoke project guidelines. Optional session hooks provide approved context without changing a repository.
- Reuse a connected bot’s home chat and Slack connection. Existing bot settings and documents stay in place.

## [0.3.0](https://github.com/sh5623/stillflow/releases/tag/v0.3.0)

- Browse task requests, completion criteria, assignments and linked decisions in Memory.
- Read local Markdown, follow wiki links and search across records. Draft notes, current guidelines, evaluations and templates stay separate.
- See pending Codex questions separately from agent interviews. Reply in the original app.
- Open source settings from Live without displaying local folder or profile names.

## [0.2.2](https://github.com/sh5623/stillflow/releases/tag/v0.2.2)

The board and examples now use `agent` in both languages. The profile picker uses numbered labels and keeps existing connections.

## [0.2.1](https://github.com/sh5623/stillflow/releases/tag/v0.2.1)

First standalone public beta for Apple silicon Macs running macOS 14 or later.

- Follow Claude Code, Codex, Orca sessions and agent assignments on one board.
- Use subtle task gradients in one space and distinct colors across two spaces.
- Open settings with ⌘, and switch between English and Korean or light and dark appearance.
- Pause periodic reads when the board is hidden and reuse recent assignment metadata.
- Use the right panel to inspect work without shifting the timeline.

The connectors are read-only. Replies and approvals still happen in the source app. The archive is locally signed and has not been notarized by Apple.
