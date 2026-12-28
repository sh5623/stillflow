import Foundation

// Stable starter content. These same instructions are used by the runner
// and written into a new profile for inspection. No scripts or auto-schedules.
enum Playbook {
  static let rules: [(String, String)] = [
    (
      "classify",
      """
      Separate current task details from facts, decisions and unresolved questions. A one-time action, a deadline or an approval belongs only to that task. Keep a lesson only if evidence supports it and another task could use it. Omit credentials, personal identifiers and unrelated messages.
      """
    ),
    (
      "verify",
      """
      Distinguish what the user reported, what was actually checked, what failed and what remains unknown. Name the evidence for each claimed result. If no result is supplied, say it was not verified. Loading a guideline does not prove it was followed. A recurring contradiction calls for a question, not a silent rewrite.
      """
    ),
    (
      "handoff",
      """
      Retain the goal, evidence, remaining work and boundaries. Preserve a blocker as a blocker. Highlight the next reversible step. Do not turn a previous permission into new authority. Never include private material from a different project.
      """
    ),
    (
      "interview",
      """
      Propose at most one reusable criterion supported by a concrete decision, correction or verified result. If a preference is uncertain, ask one specific question and explain its consequence. Keep suggestions separate from the user's actual answer. Skip duplicates and never automatically promote a proposal to a rule.
      """
    ),
  ]
  static func guidance(_ p: ProjectAgent) -> [String] {
    rules.map(\.1) + [p.purpose].filter { !$0.isEmpty } + p.guidelines
  }
  static func files() -> [String: String] {
    var files = [
      "AGENTS.md": """
      # Project agent

      Read the role in SOUL.md and the approved guidelines in MEMORY.md. Classify the requested work, identify evidence and unresolved decisions, then prepare a handoff or a short question for the user. Stop when authority is unclear.

      Edit the profile and approve rules in Stillflow. state/profile.json is the authoritative local record. SOUL.md and MEMORY.md are views of that record. The skill notes document the built-in behavior. Editing these files does not run code or change an external bot. A connected external manager owns its own memory, skills and communication.

      """,
      "skills/slack/SKILL.md": """
      # Slack conversations

      Local drafts have no posting privileges. When connecting an Orca bot, enable Slack question tracking in its Stillflow profile after reviewing the changes. Only the connected bot can report an exact Slack message and a direct owner answer. Keep existing permissions and schedules. Never resend a question to record a link. If the original message is uncertain, leave it for manual review.

      """,
      "memory/README.md":
        "# Memory\n\nSee ../MEMORY.md for approved project rules. Full chat transcripts are not stored here.\n",
      "inbox/README.md":
        "# Incoming notes\n\nReview suggestions in Questions. Files added here by hand are never automatically sent or executed.\n",
    ]
    for (key, value) in rules {
      files["skills/" + key + "/SKILL.md"] = "# " + key.capitalized + "\n\n" + value + "\n"
    }
    return files
  }
}
