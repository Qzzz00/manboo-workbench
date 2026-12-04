#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
sdk_args=()
if [[ -n "${SWIFT_SDK_PATH:-}" ]]; then sdk_args=(-sdk "$SWIFT_SDK_PATH"); fi
compiler=(swiftc -module-cache-path "${SWIFT_MODULE_CACHE_PATH:-$work/module-cache}" "${sdk_args[@]}")
"${compiler[@]}" Sources/InstallHandoff.swift Sources/InstallSafety.swift Sources/Kernel.swift Tests/process/main.swift -o "$work/process-tests"
"$work/process-tests"
"${compiler[@]}" Sources/InstallHandoff.swift Sources/InstallSafety.swift Sources/InstallerSupport.swift Sources/Kernel.swift Sources/Grants.swift Sources/InstallerWindow.swift Sources/Screenshot.swift Tests/ui/main.swift -o "$work/ui-tests" -framework AppKit
"$work/ui-tests"
"${compiler[@]}" Sources/InstallHandoff.swift Sources/InstallSafety.swift Sources/InstallerSupport.swift Sources/Kernel.swift Sources/Grants.swift Sources/InstallerWindow.swift Sources/Screenshot.swift Tests/lifecycle/main.swift -o "$work/lifecycle-tests" -framework AppKit
"$work/lifecycle-tests"
