import Foundation

// Stable starter content. These same instructions are used by the runner
// and written into a new profile for inspection. No scripts or auto-schedules.
enum Playbook {
  static let decisionRule = """
    Ask for an owner decision only when the answer changes the next action. State the decision, options and the next step for each option. Separate reports, optional suggestions and acknowledgments from requests. A reply applies only to that question. Never treat silence as approval or automatically save a reply as a lasting rule.
    """

  // Only the connected manager can register items. Local agents prepare drafts.
  static let registration = """
    \(decisionRule)
    Use the owner's language and your normal voice. Stillflow reads registered events only. An ordinary message, heading, emoji, quoted example or suggested reply never registers a question.
    Before asking for a decision, including at the end of a scheduled run, use the existing Orca item in its own chat or create a decision item there when none exists. Use the expected version; set Needs you with --comment for context, --ask for the actual question and --option for each meaningful choice. Preserve numbering, open decisions and the next step for each outcome. Keep free-form requests on an explicit Needs you item without inventing choices. Use Needs you without a choice for a required owner action such as signing in. Do not register optional suggestions or informational reports. Waiting is for external dependencies.
    Re-read the item before reporting success. Verify its owner, chat, current question event and pending status. Reuse a matching open decision rather than re-asking or reposting. If registration is unconfirmed, check for an existing item before retrying, surface the registration problem once in the normal report and keep the action paused. Never treat a message alone as registration.
    The existing interview queue owns numbered interviews. Never duplicate them as items. Preserve the current channels, schedule, permissions and approval boundaries. In the normal delivery path post only once. Bind the exact Slack receipt to that question event when available. Never resend for tracking.
    Before acting on any answer, verify the pending decision and version. Process the first verified owner response once across all channels. If answers conflict, ask for clarification before further action. Preserve unanswered questions and all remaining work. Do not mirror an Orca reply to Slack or impersonate the owner.
    """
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
    rules.map(\.1) + [decisionRule] + [p.purpose].filter { !$0.isEmpty } + p.guidelines
  }
  static func files() -> [String: String] {
    var files = [
      "AGENTS.md": """
      # Project agent

      Read the role in SOUL.md and the approved guidelines in MEMORY.md. Classify the requested work, identify evidence and unresolved decisions, then prepare a handoff or a short question for the user. Stop when authority is unclear.

      \(decisionRule)
      Prepare decisions as drafts in the user’s language. Only a connected manager with existing permission can register them. See skills/slack/SKILL.md.

      Edit the profile and approve rules in Stillflow. state/profile.json is the authoritative local record. SOUL.md and MEMORY.md are views of that record. The skill notes document the built-in behavior. Editing these files does not run code or change an external bot. A connected external manager owns its own memory, skills and communication.

      """,
      "skills/slack/SKILL.md": """
      # Slack conversations

      Local drafts have no posting privileges. When connecting an Orca bot, enable Slack question tracking in its Stillflow profile after reviewing the changes. Only the connected bot can report an exact Slack message and a direct owner answer. Keep existing permissions and schedules. Never resend a question to record a link. If the original message is uncertain, leave it for manual review.

      ## Connected Orca manager only

      \(registration)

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
