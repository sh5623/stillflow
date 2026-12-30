#!/bin/zsh
# Build on an Apple silicon Mac.
set -eu
cd "${0:A:h}"
if [[ -x ../.tools/cargo/bin/cargo ]]; then
  export CARGO_HOME="${PWD:h}/.tools/cargo" RUSTUP_HOME="${PWD:h}/.tools/rustup"
  export PATH="$CARGO_HOME/bin:$PATH"
fi
root="$PWD/.build/Stillflow"
mkdir -p "$root"
stage=$(mktemp -d "$root/build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
bundle="$stage/Stillflow.app"
contents="$bundle/Contents"
resources="$contents/Resources"
mkdir -p "$contents/MacOS" "$resources/Dashboard" "$stage/Stillflow.iconset"
(cd .. && export RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$PWD=/src" && MACOSX_DEPLOYMENT_TARGET=14.0 cargo build --release --locked)
# A package build must not empty web/dist while a preview is serving it.
(cd ../web && pnpm exec tsc --noEmit && pnpm exec vite build --outDir "$stage/web")
cp -R "$stage/web"/{index.html,assets,*LICENSE.txt} "$resources/Dashboard/"
cp ../target/release/stillflow "$contents/MacOS/collector"

node Stillflow/Icon.cjs "$stage/Stillflow.iconset"
iconutil -c icns "$stage/Stillflow.iconset" -o "$resources/Stillflow.icns"
cp Info.plist "$contents/Info.plist"
cp ../LICENSE ../NOTICE.md "$resources/"
cp ../web/src/stillflow/assets/Grove-Symbol.svg "$resources/MenuIcon.svg"
# The private WebKit bridge accepts only the bundled page and locally selected sources.
swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos14.0 -O Stillflow/*.swift -o "$contents/MacOS/Stillflow"
swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos14.0 -O Stillflow/{Continuity,ProjectLearning,Playbook,KnowledgeVault,MemoryAccess,Local}.swift Context/Main.swift -o "$contents/MacOS/StillflowContext"
swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos14.0 -O Stillflow/{SlackLedger,SlackResult}.swift Slack/Main.swift -o "$contents/MacOS/StillflowSlack"
codesign -s - --timestamp=none --options runtime "$contents/MacOS/StillflowSlack"
codesign -s - --timestamp=none --options runtime "$contents/MacOS/StillflowContext"
codesign -s - --timestamp=none --options runtime "$contents/MacOS/collector"
codesign -s - --timestamp=none --options runtime --entitlements TerminalFocus.entitlements "$bundle"
codesign --verify --strict --deep "$bundle"
ditto -c -k --norsrc --keepParent "$bundle" "$stage/Stillflow-macOS.zip"
if [[ -d "$root/Stillflow.app" ]]; then mv "$root/Stillflow.app" "$stage/previous.app";fi
mv "$bundle" "$root/"
mv -f "$stage/Stillflow-macOS.zip" "$root/Stillflow-macOS.zip"
echo "$root/Stillflow-macOS.zip"
