import AppKit

func check(_ condition: Bool, _ message: String) { if !condition { print("FAIL: \(message)"); exit(1) } }
final class CountingKernel: Kernel {
    var starts = 0
    func run(onEvent: @escaping (KernelEvent) -> Void, onExit: @escaping (Int32) -> Void) { starts += 1 }
    func cancel() {}
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
let pasteboard = NSPasteboard.withUniqueName()
var saveURL = directory.appendingPathComponent("report.txt")
var mailCalls = 0
let support = InstallerSupport(pasteboard: pasteboard, openMail: { url in
    check(url.absoluteString == "mailto:Qzzz00@gmail.com", "wrong support destination")
    mailCalls += 1
    return false
}, chooseSave: { _, completion in completion(saveURL) })
let installer = InstallerWindow(kernel: SilentKernel(), resources: "/nonexistent", queryPermissions: { _, done in done([:]) }, support: support)
installer.showOffscreen()
installer.startInstall()
installer.handle(.fail(key: "plugin", title: "internal", error: "secret /Users/private/token", tail: []))
func allViews(_ view: NSView) -> [NSView] { [view] + view.subviews.flatMap(allViews) }
func click(_ title: String, in window: NSWindow) {
    guard let view = window.contentView, let button = allViews(view).compactMap({ $0 as? NSButton }).first(where: { $0.title == title }) else { print("FAIL: missing button \(title)"); exit(1) }
    button.performClick(nil)
}
func wait(_ next: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: next) }
func sheet() -> NSWindow { guard let sheet = installer.nsWindow.sheets.first else { fatalError("missing native sheet") }; return sheet }
let blockedKernel = CountingKernel()
let blocked = InstallerWindow(kernel: blockedKernel, resources: "/nonexistent", inspectionProvider: {
    InstalledWorkbenchInspection(decision: .refuseOlder, appPath: "/test/工作台.app", appVersion: "0.4.10")
})
blocked.showIntro()
blocked.startInstall()
check(blockedKernel.starts == 0, "old package started native installer")
let existing = InstallerWindow(kernel: CountingKernel(), resources: "/nonexistent", inspectionProvider: {
    InstalledWorkbenchInspection(decision: .openExisting, appPath: "/test/工作台.app", appVersion: "0.4.10")
})
existing.showIntro()
let existingActions = allViews(existing.nsWindow.contentView!).compactMap { ($0 as? NSButton)?.title }
check(existingActions.contains("打开工作台") && existingActions.contains("重新检查并安装"), "existing installation has no repair exit")
DispatchQueue.main.async {
    click("查看问题信息", in: installer.nsWindow)
    wait {
        click("复制问题信息", in: sheet())
        wait {
            let copied = pasteboard.string(forType: .string) ?? ""
            check(copied.contains("问题编号") && copied.contains("Qzzz00@gmail.com"), "native copy did not contain report")
            check(!copied.contains("secret") && !copied.contains("/Users/private"), "raw diagnostic leaked")
            click("查看问题信息", in: installer.nsWindow)
            wait {
                click("保存问题信息", in: sheet())
                wait {
                    check((try? String(contentsOf: saveURL, encoding: .utf8)) == copied, "saved report differs from preview/copy")
                    saveURL = directory // writing to a directory must fail without overwriting data
                    click("查看问题信息", in: installer.nsWindow)
                    wait {
                        click("保存问题信息", in: sheet())
                        wait {
                            let strings = allViews(installer.nsWindow.contentView!).compactMap { ($0 as? NSTextField)?.stringValue }.joined()
                            check(strings.contains("未能保存"), "save failure feedback absent")
                            click("联系支持", in: installer.nsWindow)
                            wait {
                                click("打开邮件", in: sheet())
                                wait {
                                    check(mailCalls == 1, "mail action not invoked")
                                    let strings = allViews(installer.nsWindow.contentView!).compactMap { ($0 as? NSTextField)?.stringValue }.joined()
                                    check(strings.contains("没能打开邮件"), "mail failure must offer address")
                                    pasteboard.releaseGlobally()
                                    try? FileManager.default.removeItem(at: directory)
                                    print("PASS: native report preview/copy/save, failed save, mail fallback; personal clipboard untouched")
                                    exit(0)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 20) { print("FAIL: native support timeout"); exit(2) }
app.run()
