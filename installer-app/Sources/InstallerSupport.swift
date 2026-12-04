import AppKit

/// The UI previews the same text supplied to copy/save. Sending remains a user action.
final class InstallerSupport {
    let pasteboard: NSPasteboard
    let openMail: (URL) -> Bool
    let chooseSave: (NSWindow, @escaping (URL?) -> Void) -> Void
    init(pasteboard: NSPasteboard = .general,
         openMail: @escaping (URL) -> Bool = { NSWorkspace.shared.open($0) },
         chooseSave: @escaping (NSWindow, @escaping (URL?) -> Void) -> Void = { window, completion in
            let panel = NSSavePanel()
            panel.nameFieldStringValue = "工作台安装问题.txt"
            panel.beginSheetModal(for: window) { response in completion(response == .OK ? panel.url : nil) }
         }) {
        self.pasteboard = pasteboard
        self.openMail = openMail
        self.chooseSave = chooseSave
    }
    func copy(_ text: String) -> Bool {
        pasteboard.clearContents()
        return pasteboard.setString(text, forType: .string)
    }
    func save(_ text: String, to url: URL) throws { try text.write(to: url, atomically: true, encoding: .utf8) }
}
