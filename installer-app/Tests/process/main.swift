import Foundation
let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
try "printf '%s\\n' '{\"t\":\"done\",\"shell_app\":\"test\",\"work_repo\":\"test\"}'; sleep 0.4\n".write(to: root.appendingPathComponent("stage0.sh"), atomically: true, encoding: .utf8)
let first = ProcessKernel(resources: root.path, home: root.path, targetVersion: "999.0.0")
let second = ProcessKernel(resources: root.path, home: root.path, targetVersion: "999.0.0")
var gotDone = false
var blocked = false
first.run(onEvent: { event in
    if case .done = event {
        gotDone = true
        second.run(onEvent: { _ in }, onExit: { code in blocked = code == -2 })
    }
}, onExit: { code in
    guard code == 0 && gotDone && blocked else { print("FAIL: exit ordering or concurrent write protection"); exit(1) }
    do {
        let unlocked = try InstallerProcessLock(path: root.path + "/.dsh/install-session.lock")
        unlocked.close()
        try FileManager.default.removeItem(at: root)
        print("PASS: actual ProcessKernel drains final events, blocks competing process and releases lock")
        exit(0)
    } catch { print("FAIL: lock not released"); exit(1) }
})
DispatchQueue.main.asyncAfter(deadline: .now() + 10) { print("FAIL: ProcessKernel timeout"); exit(2) }
dispatchMain()
