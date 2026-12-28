# Releases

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
