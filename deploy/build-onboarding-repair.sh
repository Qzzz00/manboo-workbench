#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/dist/onboarding-repair}"
APP="$OUT/首次对话修复2.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/deploy" "$APP/Contents/Resources/workbench-plugin/src/server/setup"
cp "$ROOT/deploy/onboarding-repair.mjs" "$APP/Contents/Resources/deploy/"
cp "$ROOT/workbench-plugin/src/server/setup/previewProfile.mjs" "$APP/Contents/Resources/workbench-plugin/src/server/setup/"
SDK="${SDKROOT:-/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk}"
swiftc -sdk "$SDK" -target arm64-apple-macos14.0 -module-cache-path "${TMPDIR:-/tmp}/onboarding-repair-swift-cache" "$ROOT/deploy/onboarding-repair-app/main.swift" -o "$APP/Contents/MacOS/OnboardingRepair" -framework AppKit
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>OnboardingRepair</string>
<key>CFBundleIdentifier</key><string>local.workbench.onboarding-repair.v2</string>
<key>CFBundleName</key><string>首次对话修复</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>2</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$OUT/首次对话修复2-保留0.4.193.zip"
printf '%s\n' "$APP" "$OUT/首次对话修复2-保留0.4.193.zip"
