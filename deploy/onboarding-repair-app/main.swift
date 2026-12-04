import AppKit

final class RepairDelegate: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    let status = NSTextField(wrappingLabelWithString: "修复首次对话的执行配置与内部凭据同步。保留当前版本、已有密钥和引导答案。\n\n只在必要时备份配置并重启服务。收到模型真实回复后，才确认恢复。")
    let repairButton = NSButton(title: "修复并继续", target: nil, action: nil)
    let rollbackButton = NSButton(title: "还原执行配置", target: nil, action: nil)
    let progress = NSProgressIndicator()
    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 300), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "首次对话修复 2 · 验证真实回复"
        window.isReleasedWhenClosed = false
        let title = NSTextField(labelWithString: "恢复首次对话")
        title.font = .systemFont(ofSize: 24, weight: .semibold)
        title.frame = NSRect(x: 28, y: 240, width: 500, height: 36)
        status.frame = NSRect(x: 28, y: 90, width: 500, height: 140)
        status.font = .systemFont(ofSize: 15)
        status.isSelectable = true
        repairButton.frame = NSRect(x: 375, y: 28, width: 155, height: 34)
        repairButton.bezelStyle = .rounded
        repairButton.target = self
        repairButton.action = #selector(repair)
        rollbackButton.frame = NSRect(x: 28, y: 28, width: 155, height: 34)
        rollbackButton.bezelStyle = .rounded
        rollbackButton.target = self
        rollbackButton.action = #selector(rollback)
        rollbackButton.isEnabled = FileManager.default.fileExists(atPath: NSHomeDirectory() + "/.dsh/workbench-repair/onboarding-session/receipt.json")
        progress.frame = NSRect(x: 195, y: 36, width: 24, height: 24)
        progress.style = .spinning
        progress.isDisplayedWhenStopped = false
        for view in [title, status, repairButton, rollbackButton, progress] as [NSView] { window.contentView!.addSubview(view) }
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    @objc func repair() { run("--repair") }
    @objc func rollback() { run("--rollback") }
    func run(_ action: String) {
        repairButton.isEnabled = false
        rollbackButton.isEnabled = false
        progress.startAnimation(nil)
        status.stringValue = "正在检查安装并同步内部配置…\n随后等待模型的真实回复，通常需要几秒至两分钟。请保持窗口打开。"
        let resource = Bundle.main.resourcePath!
        DispatchQueue.global(qos: .userInitiated).async {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: NSHomeDirectory() + "/.dsh/node/bin/node")
            process.arguments = [resource + "/deploy/onboarding-repair.mjs", action]
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            var message: String
            do {
                try process.run()
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                message = String(data: data, encoding: .utf8) ?? "无法读取修复结果，请联系维护者。"
                if message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { message = "修复未完成，请联系维护者。" }
            } catch { message = "找不到可用的工作台运行环境，未更换版本。请联系维护者检查安装。" }
            DispatchQueue.main.async {
                self.progress.stopAnimation(nil)
                self.status.stringValue = message
                self.repairButton.isEnabled = true
                self.rollbackButton.isEnabled = FileManager.default.fileExists(atPath: NSHomeDirectory() + "/.dsh/workbench-repair/onboarding-session/receipt.json")
            }
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
let app = NSApplication.shared
let delegate = RepairDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
