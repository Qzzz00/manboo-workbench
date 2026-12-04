import AppKit
final class ControlledKernel: Kernel {
    var runs = 0
    var event: ((KernelEvent) -> Void)?
    var ended: ((Int32) -> Void)?
    func run(onEvent: @escaping (KernelEvent) -> Void, onExit: @escaping (Int32) -> Void) { runs += 1; event = onEvent; ended = onExit }
    func cancel() { fatalError("UI must not kill active writes") }
}
final class ExitObserver: NSObject, NSApplicationDelegate {
    var requests = 0
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply { requests += 1; return .terminateCancel }
}
func check(_ condition: Bool, _ message: String) { if !condition { print("FAIL: \(message)"); exit(1) } }
func views(_ view: NSView) -> [NSView] { [view] + view.subviews.flatMap(views) }
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let observer = ExitObserver()
app.delegate = observer
let kernel = ControlledKernel()
let window = InstallerWindow(kernel: kernel, resources: "/nonexistent", queryPermissions: { _, done in done([:]) })
window.showOffscreen()
window.startInstall(); window.startInstall()
check(kernel.runs == 1, "double start spawned another installer")
DispatchQueue.main.async {
    window.nsWindow.performClose(nil)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
        check(window.nsWindow.isVisible, "active installation window closed")
        guard let sheet = window.nsWindow.sheets.first,
              let button = views(sheet.contentView!).compactMap({ $0 as? NSButton }).first(where: { $0.title == "安装结束后退出" }) else { fatalError("missing safe-exit action") }
        button.performClick(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            check(observer.requests == 0, "exit requested before kernel completed")
            kernel.event?(.done(shellApp: "test", workRepo: "test"))
            let text = views(window.nsWindow.contentView!).compactMap { ($0 as? NSTextField)?.stringValue }.joined()
            check(!text.contains("让工作台更好地配合你"), "permission page opened before child exit")
            check(observer.requests == 0, "done event alone triggered termination")
            kernel.ended?(0)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                check(observer.requests == 1, "safe completion did not honor queued exit")
                print("PASS: actual close button waits for kernel exit; duplicate start and premature done are blocked")
                exit(0)
            }
        }
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 10) { print("FAIL: lifecycle UI timeout"); exit(2) }
app.run()
