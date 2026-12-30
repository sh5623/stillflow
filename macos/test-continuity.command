#!/bin/zsh
set -eu
cd "${0:A:h}"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos14.0 -typecheck Stillflow/*.swift
swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos14.0 Stillflow/{Local,Settings,SessionFeed,SessionWindow,OrcaTerminal,TaskHistory}.swift Tests/{ContinuityCheck,HistoryCheck}.swift -o "$stage/check"
"$stage/check"
