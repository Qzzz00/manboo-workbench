#!/bin/bash
# Isolated real WebKit tests: no workbench profile, helper or external services.
set -euo pipefail
cd "$(dirname "$0")"
output="$(mktemp -d)/install-handoff-tests"
sdk_args=()
if [[ -n "${SWIFT_SDK_PATH:-}" ]]; then sdk_args=(-sdk "$SWIFT_SDK_PATH"); fi
swiftc -module-cache-path "${SWIFT_MODULE_CACHE_PATH:-$(dirname "$output")/module-cache}" "${sdk_args[@]}" Sources/InstallHandoff.swift Tests/install-handoff/main.swift -o "$output" -framework AppKit -framework WebKit
"$output"
