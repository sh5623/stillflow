#!/bin/zsh
set -eu
cd "${0:A:h}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
swiftc -swift-version 6 -parse-as-library Stillflow/{Local,KnowledgeVault,MemoryAccess,Continuity,Playbook,ContextHooks,AgentPicture,OrcaLink,SessionFeed,QuestionRoute}.swift Tests/ContinuityCheck.swift -o "$stage/check"
"$stage/check"
swiftc -swift-version 6 -parse-as-library Stillflow/KnowledgeVault.swift Tests/VaultCheck.swift -o "$stage/vault-check"
"$stage/vault-check"
