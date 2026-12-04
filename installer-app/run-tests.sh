#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
output="$(mktemp -d)/installer-policy-tests"
sdk_args=()
if [[ -n "${SWIFT_SDK_PATH:-}" ]]; then sdk_args=(-sdk "$SWIFT_SDK_PATH"); fi
swiftc -module-cache-path "${SWIFT_MODULE_CACHE_PATH:-$(dirname "$output")/module-cache}" "${sdk_args[@]}" Sources/InstallHandoff.swift Sources/InstallSafety.swift Sources/Kernel.swift Tests/main.swift -o "$output"
"$output"
