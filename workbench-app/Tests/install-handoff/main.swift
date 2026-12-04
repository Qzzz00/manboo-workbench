import AppKit
import WebKit

// Isolated WebKit: no AppDelegate, helper, login items or personal profile.
final class Probe: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 600, height: 500))
    var index = 0
    let cases: [(String, Bool)] = [
        ("<main><button>继续</button></main>", false),
        ("<main data-install-ready='true'></main>", false),
        ("<main data-install-ready='true'><button disabled>等待</button></main>", false),
        ("<main data-install-ready='true' hidden><button>继续</button></main>", false),
        ("<main data-install-ready='true' inert><button>继续</button></main>", false),
        ("<main data-install-ready='true' aria-busy='true'><button>继续</button></main>", false),
        ("<main data-install-ready='true'><button style='visibility:hidden'>继续</button></main>", false),
        ("<main data-install-ready='true'><button>继续</button></main>", true),
        ("<main data-install-ready='true'><input placeholder='说点什么'></main>", true),
    ]
    func next() {
        if index == cases.count { print("PASS: \(cases.count) real WebKit handoff cases"); exit(0) }
        web.loadHTMLString(cases[index].0, baseURL: nil)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        web.evaluateJavaScript(InstallHandoff.pageScript) { result, error in
            guard error == nil, result as? Bool == self.cases[self.index].1 else {
                print("FAIL: WebKit handoff case \(self.index)"); exit(1)
            }
            self.index += 1
            self.next()
        }
    }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let probe = Probe()
probe.web.navigationDelegate = probe
let window = NSWindow(contentRect: probe.web.frame, styleMask: [], backing: .buffered, defer: false)
window.contentView = probe.web
window.setFrameOrigin(NSPoint(x: -10000, y: -10000))
window.orderFrontRegardless()
DispatchQueue.main.async { probe.next() }
DispatchQueue.main.asyncAfter(deadline: .now() + 30) { print("FAIL: WebKit test timeout"); exit(2) }
app.run()
