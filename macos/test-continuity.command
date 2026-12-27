#!/bin/zsh
set -eu
cd "${0:A:h}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
swiftc -swift-version 6 -parse-as-library Stillflow/{Local,Continuity,Playbook,ContextHooks,AgentPicture,OrcaLink,SessionFeed,QuestionRoute}.swift Tests/ContinuityCheck.swift -o "$stage/check"
"$stage/check"
