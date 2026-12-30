# Privacy in Stillflow 0.12

Stillflow is a local, read-only monitor for macOS. It does not call a model, connect to a messaging service, start agents, send replies, register hooks, run a local server or collect analytics. The embedded WebKit page uses a nonpersistent data store and loads bundled resources.

## Your choices

First-time users must confirm the picker before monitoring begins. Version 0.12.2 keeps your existing 0.12.x choices. The app remembers the four agent selections, session sort direction, language, appearance and menu bar and Dock preferences in macOS user defaults. macOS can also remember window geometry. The app uses a local lock file in its Application Support directory. Deselect every provider and save to stop monitoring, or quit Stillflow. When menu bar or Dock indicators are enabled, counts can continue updating with the window closed.

## What can be read

Each selected provider enables a specific set of local readers.

| Selection | Local records |
| --- | --- |
| Claude | Claude process names and start times, matching live PID metadata under `~/.claude/sessions`, and the end of the corresponding project transcript while input is pending. Also checks live Claude registrations under `~/Library/Application Support/orca/claude-profiles/<id>/home` and the corresponding Claude project record. |
| Codex | Recent rollout files beneath `~/.codex/sessions` and names in the tail of `~/.codex/session_index.jsonl`. |
| Gemini | Recent `session-*.jsonl` or legacy JSON chats in `~/.gemini/tmp/<project>/chats`. |
| Grok | Recent Grok Build session summaries and updates under `~/.grok/sessions`. |

Stillflow checks known bundle identifiers for selected apps. App presence alone is never treated as a question. It does not read screen pixels, browser tabs, terminal text, account credentials, Orca’s task list or bot mail. Claude profile lookup is limited to known directory layouts and active Claude processes. It does not read account settings. A link to Claude’s known shared directory is handled by reading the default location directly. Other profile links are not followed.

Local logs can include private information. The readers parse bounded portions of those files, which may contain prompts, answers, paths and tool output. Only session identity, display names, timestamps, source, status, navigation availability and relevant question text and choices reach the page. In-memory scan positions and pending Codex requests live in the native process for the current selection. Explicitly secret prompts are excluded from question text. Ordinary question text, task titles and choices may still contain sensitive information. Review the screen before sharing it.

## Local history

The app keeps a summary of each observed session in `~/Library/Application Support/Stillflow/History.sqlite3`, a database restricted to the current user. Stored fields are the session ID, agent, client, task title, project label, timestamps and a completed, stopped or past status. No question text, options, replies, transcripts, folder paths, terminal handles or process identities are archived. Task titles and project labels can still contain private information.

The archive includes sessions observed since 0.12.0. Start, first observation and last activity times let Stillflow preserve session order between launches. Entries remain on this Mac across restarts. Deselecting a provider hides its entries and stops recording new activity for it. To reset history, quit Stillflow and move only `History.sqlite3` and any matching SQLite sidecar files out of the app's support directory. Sessions still within the live window can reappear after launch.

## Leaving the board

Opening a destination is optional. Stillflow may activate an app, open a Codex thread link or check process ancestry, file identity, TTY, tmux and cmux metadata to identify a supported terminal. For a verified Orca host, an explicit click can pass the local session ID to the bundled Orca CLI to look up the associated terminal. Only its identity and location fields are decoded. Extra CLI response fields are discarded. Stillflow requests a switch only for one matching local terminal and checks Orca's navigation response. If the exact tab cannot be verified it can activate the host app instead. Terminal switching can require macOS Automation permission. A destination can be unavailable. Stillflow never enters an answer or approves an operation. The destination app follows its own privacy policy.

## Older installations

Existing libraries, prior integrations and third-party settings are not migrated or deleted. Old opt-in helpers may continue operating independently. To retire them, use the earlier version’s controls before upgrading. For a manual audit, look for Stillflow-owned SessionStart or Stop hooks referring to `StillflowContext` in Claude settings or Codex hooks, and a marked Stillflow Slack routing block in the affected bot’s `SOUL.md`. Helper files may remain under `~/Library/Application Support/Stillflow`. Do not remove unrelated hooks, agent settings or personal files.
