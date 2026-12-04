import Foundation

/// Shared wire contract; both native copies are checked by the plugin contract test.
enum InstallHandoff {
    static let pageScript = """
        (() => {
          const root = document.querySelector('main[data-install-ready="true"]');
          if (!root || root.closest('[inert], [aria-busy="true"]')) return false;
          return [...root.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]')]
            .some(el => !el.closest('[hidden], [inert], [aria-hidden="true"]') &&
              el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
        })()
        """

    static let request = "ai.ben.workbench.install.check"
    static let response = "ai.ben.workbench.install.ready"
    static func accepts(_ info: [AnyHashable: Any]?, attempt: String, version: String, pid: Int32) -> Bool {
        guard !version.isEmpty, let info else { return false }
        return info["attempt"] as? String == attempt && info["version"] as? String == version
            && (info["pid"] as? NSNumber)?.int32Value == pid
            && info["visible"] as? Bool == true && info["interactive"] as? Bool == true
    }
}
