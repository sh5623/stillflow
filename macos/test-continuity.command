#!/bin/zsh
set -eu
cd "${0:A:h}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
swiftc -swift-version 6 -parse-as-library Stillflow/{Local,KnowledgeVault,MemoryAccess,Continuity,ProjectLearning,Playbook,ContextHooks,AgentPicture,OrcaLink,SlackLedger,SlackResult,SlackBridge,InterviewBatches,AutomationResult,SessionFeed,SessionWindow,QuestionRoute}.swift Tests/{ContinuityCheck,SlackResultCheck}.swift -o "$stage/check"
"$stage/check"
swiftc -swift-version 6 -parse-as-library Stillflow/{SlackLedger,SlackResult}.swift Slack/Main.swift -o "$stage/record"
python3 Tests/SlackResultCLI.py "$stage/record"
swiftc -swift-version 6 -parse-as-library Stillflow/KnowledgeVault.swift Tests/VaultCheck.swift -o "$stage/vault-check"
"$stage/vault-check"
swiftc -swift-version 6 -parse-as-library Stillflow/AttentionLedger.swift Tests/AttentionLedgerCheck.swift -o "$stage/ledger"
"$stage/ledger"
swiftc -swift-version 6 -parse-as-library Stillflow/{AttentionLedger,PendingWork}.swift Tests/PendingWorkCheck.swift -o "$stage/pending"
"$stage/pending"
swiftc -swift-version 6 -parse-as-library Stillflow/{Local,KnowledgeVault,MemoryAccess,Continuity,ProjectLearning,Playbook,LearningRunner,ContextHooks}.swift Tests/LearningCheck.swift -o "$stage/learning"
swiftc -swift-version 6 -parse-as-library -D ISOLATED_HOOK_CHECK Stillflow/{Local,KnowledgeVault,MemoryAccess,Continuity,ProjectLearning,Playbook}.swift Context/Main.swift -o "$stage/context"
"$stage/learning" "$stage/context"
swiftc -swift-version 6 -parse-as-library Stillflow/LibraryRecovery.swift Tests/LibraryRecoveryCheck.swift -o "$stage/library"
"$stage/library"
