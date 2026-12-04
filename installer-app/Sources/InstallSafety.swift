import Foundation
import Darwin

enum InstallerPreflightDecision { case install, openExisting, update, refuseOlder, refuseUnknown }
enum InstallerPreflight {
    static func version(_ text: String) -> [Int]? {
        let parts = text.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3, parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy(\.isNumber) }) else { return nil }
        let numbers = parts.compactMap { Int($0) }
        return numbers.count == 3 ? numbers : nil
    }
    static func decide(target: String, installed: [String], complete: Bool) -> InstallerPreflightDecision {
        guard let targetVersion = version(target) else { return .refuseUnknown }
        let versions = installed.compactMap(version)
        guard versions.count == installed.count else { return .refuseUnknown }
        if versions.contains(where: { targetVersion.lexicographicallyPrecedes($0) }) { return .refuseOlder }
        if complete && !versions.isEmpty && versions.allSatisfy({ $0 == targetVersion }) { return .openExisting }
        if versions.contains(where: { $0.lexicographicallyPrecedes(targetVersion) }) { return .update }
        return .install
    }
}

struct InstallerRunLifecycle {
    private(set) var isRunning = false
    private(set) var exitRequested = false
    var canClose: Bool { !isRunning }
    mutating func begin() -> Bool {
        guard !isRunning else { return false }
        isRunning = true
        exitRequested = false
        return true
    }
    mutating func requestExit() { exitRequested = true }
    mutating func finish() -> Bool { isRunning = false; return exitRequested }
}

/// Advisory lock stays on the same inode; never unlink it while another process may wait.
/// The kernel inherits this handle as stdin, retaining exclusivity if the UI is force-quit.
final class InstallerProcessLock {
    let handle: FileHandle
    private var closed = false
    init(path: String) throws {
        try FileManager.default.createDirectory(at: URL(fileURLWithPath: path).deletingLastPathComponent(), withIntermediateDirectories: true)
        let fd = Darwin.open(path, O_CREAT | O_RDWR | O_NOFOLLOW, S_IRUSR | S_IWUSR)
        guard fd >= 0 else { throw NSError(domain: "InstallerLock", code: 1) }
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else {
            Darwin.close(fd)
            throw NSError(domain: "InstallerLock", code: 2)
        }
        handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }
    func close() {
        guard !closed else { return }
        closed = true
        // Closing our reference must not unlock the handle still inherited by a child.
        try? handle.close()
    }
    deinit { close() }
}

struct InstalledWorkbenchInspection {
    let decision: InstallerPreflightDecision
    let appPath: String?
    let appVersion: String?
    static func inspect(home: String, target: String, systemApplications: String = "/Applications") -> InstalledWorkbenchInspection {
        let fm = FileManager.default
        let profile = home + "/.dsh/profiles/web/node_modules/@ben/dsh-workbench"
        let manifestPath = profile + "/package.json"
        var versions: [String] = []
        var selected: (path: String, version: String)?
        for directory in [systemApplications, home + "/Applications"] {
            let path = directory + "/工作台.app"
            guard fm.fileExists(atPath: path) else { continue }
            let data = fm.contents(atPath: path + "/Contents/Info.plist")
            let plist = data.flatMap { try? PropertyListSerialization.propertyList(from: $0, format: nil) as? [String: Any] }
            let v = plist?["CFBundleShortVersionString"] as? String ?? "unknown"
            versions.append(v)
            if selected == nil || selected!.version.compare(v, options: .numeric) == .orderedAscending { selected = (path, v) }
        }
        var pluginVersion: String?
        if fm.fileExists(atPath: manifestPath) {
            let data = fm.contents(atPath: manifestPath)
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            pluginVersion = json?["version"] as? String ?? "unknown"
            versions.append(pluginVersion!)
        }
        let required = [home + "/.dsh/node/bin/node", home + "/.dsh/runtime/node_modules/@deepseek-ai/dsh/lib/bin.js", profile + "/lib/index.js", profile + "/lib/client.js"]
        let complete = selected?.version == target && pluginVersion == target
            && !fm.fileExists(atPath: home + "/.dsh/profiles/web/.install-store-recovery.json")
            && !fm.fileExists(atPath: home + "/.dsh/profiles/web/node_modules.install-backup")
            && required.allSatisfy { fm.isReadableFile(atPath: $0) }
            && fm.isExecutableFile(atPath: home + "/.dsh/node/bin/node")
            && selected.map { fm.isExecutableFile(atPath: $0.path + "/Contents/MacOS/workbench") } == true
        return InstalledWorkbenchInspection(decision: InstallerPreflight.decide(target: target, installed: versions, complete: complete), appPath: selected?.path, appVersion: selected?.version)
    }
}
