import AppKit
import CoreImage

/// 三屏:开场 → 装的过程 → 装好了。**一个窗口,换内容,不弹别的窗**。
///
/// 为什么只有一个窗口:安装器面对的是"第一次见到这个东西"的人,多一个窗就多一次
/// "我该看哪儿"。系统授权那几个框是 macOS 自己弹的,挡不住也不该挡 —— 结尾那一屏
/// 提前把它们说清楚(Ben 09-18:安装器不做向导步骤,只在结尾说清楚)。
final class InstallerWindow: NSObject, NSWindowDelegate {
    private let window: NSWindow
    private let content = NSView()
    private let kernel: Kernel
    private let support: InstallerSupport
    private let inspectionProvider: (() -> InstalledWorkbenchInspection?)?
    private let resources: String
    private let queryPermissions: (String, @escaping ([InstallerGrant: InstallerGrantState]?) -> Void) -> Void

    // 装的过程那一屏上的几件东西(要随事件改,所以留着引用)。
    private let progressHeader = InstallerWindow.label("", size: 12, color: .secondaryLabelColor)
    private var failureSummary = ""
    private var problemReport = ""
    private let stepLabel = InstallerWindow.label("", size: 15, weight: .semibold)
    private let noteLabel = InstallerWindow.label("", size: 12, color: .secondaryLabelColor)
    private let progress = NSProgressIndicator()
    private let logText = NSTextView()
    private let logScroll = NSScrollView()
    private let logToggle = NSButton()
    private let errorLabel = InstallerWindow.label("", size: 13, color: .systemRed)
    private let retryButton = PrimaryButton(title: "重试")
    /// 出错时提供可保存的问题摘要，正常界面不展示诊断日志。
    private let logFileLabel = InstallerWindow.label("", size: 11, color: .tertiaryLabelColor)
    private let revealLogButton = NSButton()
    private let supportButton = NSButton(title: "联系支持", target: nil, action: nil)
    /// 内核开头发上来的那条 `logfile` 事件里的路径。空 = 还没发过(老内核 / 起都没起来)。
    private var logFilePath = ""

    private var totalSteps = 10
    private var currentStep = 0
    private var currentStepPct: Double = 0
    private var shellApp = "/Applications/工作台.app"
    private var finished = false
    private var lifecycle = InstallerRunLifecycle()
    private var exitPromptVisible = false
    private var pendingDone: (String, String)?
    private var expectedShellVersion: String?
    private var launchAttempt: String?
    private var launchTimer: Timer?
    private var launchedApp: NSRunningApplication?
    private var launchStarted = Date()
    private var grantCheckID: UUID?
    private var grantCheckAgain = false
    private var grantsVisible = false
    private var requestedGrants: Set<InstallerGrant> = []
    private let recheckGrants = NSButton(title: "重新检查", target: nil, action: nil)
    /// 把事件回显到 stderr(`--auto-start` 验收时用,平时关着)。
    var traceEvents = false

    init(kernel: Kernel, resources: String, queryPermissions: @escaping (String, @escaping ([InstallerGrant: InstallerGrantState]?) -> Void) -> Void = InstallerGrantStatus.check, support: InstallerSupport = InstallerSupport(), inspectionProvider: (() -> InstalledWorkbenchInspection?)? = nil) {
        self.inspectionProvider = inspectionProvider
        self.support = support
        self.queryPermissions = queryPermissions
        self.kernel = kernel
        self.resources = resources
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 620, height: 560),
                          styleMask: [.titled, .closable, .miniaturizable],
                          backing: .buffered,
                          defer: false)
        super.init()
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(receiveHandoff(_:)),
            name: Notification.Name(InstallHandoff.response), object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(refreshGrantsOnReturn),
            name: NSApplication.didBecomeActiveNotification, object: nil)
        // 标题带版本号(2026-09-27):一眼看得出打开的是不是刚下的那一份。
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        window.title = version.isEmpty ? "安装工作台" : "安装工作台 \(version)"
        // 只做深色(维护者 2026-09-24「先不做浅色」):系统浅色时安装器也是深色,白底黑字按钮才站得住。
        window.appearance = NSAppearance(named: .darkAqua)
        window.center()
        window.contentView = content
        window.delegate = self
    }

    func show() {
        showIntro()
        window.makeKeyAndOrderFront(nil)
    }

    /// 截图用:把窗口摆出来但**不抢焦点、不上屏**。`cacheDisplay` 不需要它可见。
    func showOffscreen() {
        showIntro()
        // 摆到屏幕外并 orderFrontRegardless:不抢焦点,但窗口仍然"被显示过" ——
        // 没有这一下,AppKit 根本不给它布局,截出来就是一张白纸。
        window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
        window.orderFrontRegardless()
    }

    var nsWindow: NSWindow { window }

    // ───────────────────────── 第一屏:开场 ─────────────────────────

    func showIntro() {
        let inspection = inspectInstallation()
        let titleText: String
        switch inspection?.decision {
        case .openExisting: titleText = "工作台已安装"
        case .update: titleText = "更新工作台"
        case .refuseOlder: titleText = "这份安装包较旧"
        case .refuseUnknown: titleText = "需要检查安装信息"
        default: titleText = "安装工作台"
        }
        let title = InstallerWindow.label(titleText, size: 30, weight: .bold)
        let body = InstallerWindow.label(
            """
            这会把工作台装到这台电脑上:一个叫「工作台」的程序,加上它在后台要用的东西。\
            装好之后它会跟着开机自己启动。

            大约需要 3 到 10 分钟,取决于网速 —— 中间要从网上下两样东西,所以请保持联网。\
            中断后再次打开，会先检查安装状态，再从安全入口重新执行。
            """,
            size: 13, color: .secondaryLabelColor)
        body.preferredMaxLayoutWidth = 520

        if let inspection {
            switch inspection.decision {
            case .openExisting:
                body.stringValue = "检测到相同版本的工作台和所需文件。点击下方按钮打开；页面准备好后，安装器会退出。"
            case .refuseOlder:
                body.stringValue = "这个安装包比当前安装的版本更早，不会覆盖现有安装。你可以打开现有工作台；需要重新安装时，请使用最新安装包。"
            case .refuseUnknown:
                body.stringValue = "暂时无法确认安装版本，已停止覆盖已有文件。请使用完整的最新安装包；若仍出现此提示，请联系 Qzzz00@gmail.com。"
            case .update:
                body.stringValue = "将更新工作台。更新期间请保持联网；如需退出，会等待当前安装操作结束，避免中途留下不完整的文件。"
            case .install: break
            }
        }
        let opensExisting = inspection?.decision == .openExisting || (inspection?.decision == .refuseOlder && inspection?.appPath != nil)
        let start = InstallerWindow.button(opensExisting ? "打开工作台" : "开始安装", target: self, action: opensExisting ? #selector(openExistingWorkbench) : #selector(startInstall))
        if inspection?.decision == .refuseUnknown || (inspection?.decision == .refuseOlder && !opensExisting) {
            start.title = "联系支持"
            start.action = #selector(contactSupport)
        }
        start.keyEquivalent = "\r"

        let stack = NSStackView(views: [title, body])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 18

        let container = NSView()
        container.addSubview(stack)
        container.addSubview(start)
        if inspection?.decision == .openExisting {
            let recheck = NSButton(title: "重新检查并安装", target: self, action: #selector(startInstall))
            recheck.bezelStyle = .rounded
            recheck.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(recheck)
            NSLayoutConstraint.activate([
                recheck.trailingAnchor.constraint(equalTo: start.leadingAnchor, constant: -14),
                recheck.centerYAnchor.constraint(equalTo: start.centerYAnchor),
            ])
        }
        stack.translatesAutoresizingMaskIntoConstraints = false
        start.translatesAutoresizingMaskIntoConstraints = false
        // 顶上一条粒子黑洞横幅(2026-09-23 维护者拍板:主视觉用在安装器欢迎页)。
        // 图是 installer-app/scripts/render-welcome-hero.mjs 离线画的;缺了图就退回原来的排法,不空一块黑。
        let hero = InstallerWindow.welcomeHero(resources: resources)
        if let hero {
            container.addSubview(hero)
            hero.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                hero.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                hero.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                hero.topAnchor.constraint(equalTo: container.topAnchor),
                hero.heightAnchor.constraint(equalToConstant: InstallerWindow.heroHeight),
            ])
        }
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 40),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            hero.map { stack.topAnchor.constraint(equalTo: $0.bottomAnchor, constant: 28) }
                ?? stack.topAnchor.constraint(equalTo: container.topAnchor, constant: 48),
            start.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            start.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -32),
        ])
        swap(to: container)
    }

    /// 「装好了」那一屏上说桌面整理干了什么、去哪儿改回来的那段话。
    ///
    /// **与插件那侧 `DESKTOP_TIDY_SUMMARY` 是同一份话**(workbench-plugin/src/server/setup/installer.ts)。
    /// 两边各存一份是因为这两半不共享一行代码(Swift / TypeScript),插件那侧有用例钉着
    /// 「注销」「桌面与程序坞」「控制中心」这几个词一定在里面;改一边记得改另一边。
    static let desktopTidySummary = """
        顺手把顶部菜单栏和底下的程序坞都设成了「自动隐藏」—— 鼠标碰到屏幕边上它们就出来,\
        这样工作台能多用到那两条地方。菜单栏那一下要注销一次或者重启才看得到效果,程序坞已经生效了。\
        想改回来:系统设置 → 桌面与程序坞(程序坞),系统设置 → 控制中心 → 菜单栏(菜单栏)。
        """

    /// 横幅的点高(图是 @2x 的 1240×400,按 620×200 点摆)。
    static let heroHeight: CGFloat = 200

    /// 欢迎页横幅:Resources/welcome-hero.png。找不到就 nil(欢迎页照旧,只是没有横幅)。
    /// 用图层铺,不用 NSImageView:图层按 resizeAspectFill 贴满、底色是原型的 #08090b,窗口再宽也不露缝。
    static func welcomeHero(resources: String) -> NSView? {
        let candidates = [resources + "/welcome-hero.png", Bundle.main.path(forResource: "welcome-hero", ofType: "png")].compactMap { $0 }
        guard let path = candidates.first(where: { FileManager.default.fileExists(atPath: $0) }),
              let image = NSImage(contentsOfFile: path) else { return nil }
        let view = NSView()
        view.wantsLayer = true
        view.layer?.backgroundColor = NSColor(srgbRed: 8 / 255, green: 9 / 255, blue: 11 / 255, alpha: 1).cgColor
        view.layer?.contents = image
        view.layer?.contentsGravity = .resizeAspectFill
        view.setAccessibilityElement(true)
        view.setAccessibilityRole(.image)
        view.setAccessibilityLabel("粒子黑洞:一道亮白的光环,粒子向它汇聚")
        return view
    }

    // ───────────────────────── 第二屏:装的过程 ─────────────────────────

    private func showProgress() {
        progress.style = .bar
        progress.isIndeterminate = false
        progress.minValue = 0
        progress.maxValue = 1
        progress.doubleValue = 0
        // 全局去蓝:系统进度条画的是强调色(默认蓝)。整条去饱和成中性灰白,不自己另画一套控件。
        progress.wantsLayer = true
        if let gray = CIFilter(name: "CIColorControls", parameters: [kCIInputSaturationKey: 0]) {
            progress.contentFilters = [gray]
        }

        noteLabel.preferredMaxLayoutWidth = 520
        errorLabel.preferredMaxLayoutWidth = 520
        errorLabel.isHidden = true

        logToggle.title = "详细日志"
        logToggle.isHidden = true
        logToggle.setButtonType(.pushOnPushOff)
        logToggle.bezelStyle = .inline
        logToggle.target = self
        logToggle.action = #selector(toggleLog)

        logText.isEditable = false
        logText.font = NSFont.monospacedSystemFont(ofSize: 10, weight: .regular)
        logText.textColor = .secondaryLabelColor
        logScroll.documentView = logText
        logScroll.hasVerticalScroller = true
        logScroll.borderType = .bezelBorder
        logScroll.isHidden = true

        retryButton.title = "重试"
        retryButton.target = self
        retryButton.action = #selector(startInstall)
        retryButton.isHidden = true
        retryButton.keyEquivalent = "\r"

        // 「这一趟的日志在哪」+「在访达里显示」(2026-09-27,卡 PN):平时藏着,出错那一屏才露出来。
        // 为什么非有不可:界面里那块日志窗口一关就没了,而排障真正要的是她**把日志发过来**。
        logFileLabel.isHidden = true
        logFileLabel.preferredMaxLayoutWidth = 420
        revealLogButton.title = "查看问题信息"
        revealLogButton.bezelStyle = .inline
        revealLogButton.target = self
        revealLogButton.action = #selector(revealLogFile)
        revealLogButton.isHidden = true
        supportButton.target = self
        supportButton.action = #selector(contactSupport)
        supportButton.bezelStyle = .inline
        supportButton.isHidden = true
        let logFileRow = NSStackView(views: [logFileLabel, revealLogButton, supportButton])
        logFileRow.orientation = .horizontal
        logFileRow.alignment = .firstBaseline
        logFileRow.spacing = 8

        progressHeader.stringValue = "正在安装，请保持这个窗口打开"
        let header = progressHeader
        let stack = NSStackView(views: [header, stepLabel, progress, noteLabel, errorLabel, logFileRow, logToggle, logScroll])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.setCustomSpacing(6, after: stepLabel)
        stack.setCustomSpacing(6, after: progress)

        let container = NSView()
        container.addSubview(stack)
        container.addSubview(retryButton)
        stack.translatesAutoresizingMaskIntoConstraints = false
        retryButton.translatesAutoresizingMaskIntoConstraints = false
        progress.translatesAutoresizingMaskIntoConstraints = false
        logScroll.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 40),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            stack.topAnchor.constraint(equalTo: container.topAnchor, constant: 40),
            progress.widthAnchor.constraint(equalTo: stack.widthAnchor),
            logScroll.widthAnchor.constraint(equalTo: stack.widthAnchor),
            logScroll.heightAnchor.constraint(equalToConstant: 150),
            retryButton.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            retryButton.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -32),
        ])
        swap(to: container)
    }

    // ───────────────────────── 第三屏:授权(2026-09-27,卡 IN) ─────────────────────────

    /// 授权那一屏上每一行的那几件东西(要随轮询改,所以留着引用)。
    private struct GrantRowViews {
        let grant: InstallerGrant
        let state: NSTextField
        let button: PrimaryButton
        let settings: NSButton
    }
    private var grantRows: [GrantRowViews] = []
    private var grantTimer: Timer?
    private var grantWorkRepo = ""

    /// 「装好了」之前多的这一屏:每一样授权一行,点了就由**壳自己**去发起那一问。
    ///
    /// 为什么不在这儿弹框:授权按 App 记 —— 安装器弹的那一下记在「安装工作台」名下,
    /// 而那个 App 装完就再也不会被打开。整段道理在 `Grants.swift` 顶上。
    /// 可以「先跳过」:她这会儿可能急着用,而工作台里引导那一步会再问一次(已经给过的不再问)。
    func showGrants(workRepo: String) {
        grantWorkRepo = workRepo
        grantRows = []
        grantsVisible = true
        requestedGrants = []

        let title = InstallerWindow.label("让工作台更好地配合你", size: 28, weight: .bold)
        let body = InstallerWindow.label(
            """
            这两项可以稍后开启，不影响打开工作台。未开启时，操作其他应用和系统通知功能会受限。
            """,
            size: 13, color: .secondaryLabelColor)
        body.preferredMaxLayoutWidth = 520

        let stack = NSStackView(views: [title, body])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 14

        for grant in InstallerGrant.allCases {
            let name = InstallerWindow.label(grant.label, size: 14, weight: .semibold)
            let state = InstallerWindow.label("还没允许", size: 12, color: .tertiaryLabelColor)
            let why = InstallerWindow.label(grant.why, size: 12, color: .secondaryLabelColor)
            why.preferredMaxLayoutWidth = 280
            state.preferredMaxLayoutWidth = 280
            let button = PrimaryButton(title: "去允许")
            button.target = self
            button.action = #selector(askGrant(_:))
            button.tag = InstallerGrant.allCases.firstIndex(of: grant) ?? 0
            // 「打开系统设置」是第二条路:系统那个框有时候只弹一次,她错过了就只能自己去那张表。
            let settings = NSButton(title: "打开系统设置", target: self, action: #selector(openGrantSettings(_:)))
            settings.bezelStyle = .inline
            settings.tag = button.tag

            let head = NSStackView(views: [name, state])
            head.orientation = .vertical
            head.alignment = .leading
            head.spacing = 10
            let text = NSStackView(views: [head, why])
            text.orientation = .vertical
            text.alignment = .leading
            text.spacing = 2
            let buttons = NSStackView(views: [settings, button])
            buttons.orientation = .horizontal
            buttons.spacing = 8
            let row = NSStackView(views: [text, buttons])
            row.orientation = .horizontal
            row.alignment = .centerY
            row.spacing = 16
            text.setContentHuggingPriority(.defaultLow, for: .horizontal)

            stack.addView(row, in: .top)
            row.widthAnchor.constraint(equalTo: stack.widthAnchor).isActive = true
            buttons.widthAnchor.constraint(equalToConstant: 220).isActive = true
            grantRows.append(GrantRowViews(grant: grant, state: state, button: button, settings: settings))
        }

        let later = InstallerWindow.label("之后使用文件、日历或连接设备时，系统可能再次询问权限。按当时提示选择即可。", size: 12, color: .secondaryLabelColor)
        later.preferredMaxLayoutWidth = 520
        stack.addView(later, in: .top)

        recheckGrants.target = self
        recheckGrants.action = #selector(refreshGrantsOnReturn)
        stack.addView(recheckGrants, in: .top)
        let skip = NSButton(title: "先跳过", target: self, action: #selector(finishGrants))
        skip.bezelStyle = .inline
        let next = InstallerWindow.button("下一步", target: self, action: #selector(finishGrants))
        next.keyEquivalent = "\r"

        let container = NSView()
        container.addSubview(stack)
        container.addSubview(skip)
        container.addSubview(next)
        stack.translatesAutoresizingMaskIntoConstraints = false
        skip.translatesAutoresizingMaskIntoConstraints = false
        next.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 40),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            stack.topAnchor.constraint(equalTo: container.topAnchor, constant: 36),
            next.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            next.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -32),
            skip.centerYAnchor.constraint(equalTo: next.centerYAnchor),
            skip.trailingAnchor.constraint(equalTo: next.leadingAnchor, constant: -14),
        ])
        swap(to: container)

        refreshGrantsOnReturn()
    }

    @objc private func refreshGrantsOnReturn() {
        guard grantsVisible else { return }
        guard grantCheckID == nil else { grantCheckAgain = true; return }
        let id = UUID()
        grantCheckID = id
        recheckGrants.isEnabled = false
        for row in grantRows { row.state.stringValue = "正在检查…" }
        queryPermissions(shellApp) { [weak self] states in
            guard let self, self.grantsVisible, self.grantCheckID == id else { return }
            self.grantCheckID = nil
            self.recheckGrants.isEnabled = true
            defer {
                if self.grantCheckAgain {
                    self.grantCheckAgain = false
                    self.refreshGrantsOnReturn()
                }
            }
            for row in self.grantRows {
                let state = states?[row.grant] ?? .unknown
                row.button.isHidden = state == .granted
                row.settings.isHidden = state == .granted
                row.button.isEnabled = !self.requestedGrants.contains(row.grant)
                row.state.textColor = .secondaryLabelColor
                switch state {
                case .granted: row.state.stringValue = "已开启"
                case .missing: row.state.stringValue = "未开启，可以稍后设置"
                case .unknown: row.state.stringValue = "暂时无法确认，可以重新检查或跳过"
                }
            }
        }
    }

    @objc private func askGrant(_ sender: NSButton) {
        let all = InstallerGrant.allCases
        guard sender.tag >= 0, sender.tag < all.count else { return }
        let grant = all[sender.tag]
        guard sender.isEnabled, !requestedGrants.contains(grant) else { return }
        sender.isEnabled = false
        guard InstallerGrantStatus.ask(grant, shellApp: shellApp) else {
            sender.isEnabled = true
            if let row = grantRows.first(where: { $0.grant == grant }) {
                row.state.stringValue = "没能打开授权提示，请打开系统设置，或先跳过。"
            }
            return
        }
        requestedGrants.insert(grant)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, self.grantsVisible else { return }
            self.refreshGrantsOnReturn()
        }
        // 提示那句只在点过之后出现 —— 没点过就摆一句「系统会弹框」是提前替她担心。
        if let row = grantRows.first(where: { $0.grant == grant }) {
            row.state.stringValue = grant.hint
            row.state.textColor = .secondaryLabelColor
        }
    }

    @objc private func openGrantSettings(_ sender: NSButton) {
        let all = InstallerGrant.allCases
        guard sender.tag >= 0, sender.tag < all.count else { return }
        InstallerGrantStatus.openSettings(all[sender.tag])
    }

    /// 把一行画成「已完成」。**两颗键一起收走** —— 留一颗灰着的键只会让人想再点一次。
    private func markGranted(_ row: GrantRowViews) {
        row.state.stringValue = "已完成"
        row.state.textColor = .systemGreen
        row.button.isHidden = true
        row.settings.isHidden = true
    }

    /// 截图用:把某一行画成「已完成」(不碰状态文件)。
    func markGrantGranted(_ grant: InstallerGrant) {
        guard let row = grantRows.first(where: { $0.grant == grant }) else { return }
        markGranted(row)
    }

    @objc private func finishGrants() {
        grantTimer?.invalidate()
        grantTimer = nil
        grantRows = []
        grantsVisible = false
        grantCheckID = nil
        grantCheckAgain = false
        openWorkbench()
    }

    // ───────────────────────── 第四屏:装好了 ─────────────────────────

    // ───────────────── 装完之后自检三件(2026-10-21,卡「引导三件事」) ─────────────────
    //
    // 内核装完之后接着把早报、交代一件事、打个电话各试一遍,一件一条 `check` 事件发上来。
    // 这一块只管摆:一件一行(成 / 没成 + 缺哪道门),能一颗键修的(登录 Claude / Codex)给键。不说「都好了」。

    private var checks: [(key: String, ok: Bool, line: String, logins: [(family: String, label: String)])] = []
    private let checkStack = NSStackView()

    private func refreshChecks() {
        checkStack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        checkStack.orientation = .vertical
        checkStack.alignment = .leading
        checkStack.spacing = 6
        if checks.isEmpty {
            checkStack.addArrangedSubview(InstallerWindow.label(
                "正在把三件事各试一遍:早报、交代一件事、打个电话……", size: 12, color: .secondaryLabelColor))
            return
        }
        let order = ["morning", "delegate", "call"]
        for one in checks.sorted(by: { (order.firstIndex(of: $0.key) ?? 9) < (order.firstIndex(of: $1.key) ?? 9) }) {
            let text = InstallerWindow.label((one.ok ? "✓ " : "· ") + one.line, size: 12,
                                             color: one.ok ? .labelColor : .secondaryLabelColor)
            text.preferredMaxLayoutWidth = 520
            checkStack.addArrangedSubview(text)
            for login in one.logins {
                let button = InstallerWindow.button(login.label, target: self, action: #selector(loginAgent(_:)))
                button.identifier = NSUserInterfaceItemIdentifier(login.family)
                checkStack.addArrangedSubview(button)
            }
        }
    }

    /// 「登录 Claude / Codex」:让工作台在这台电脑上开它自己的登录窗口(账号密码工作台不经手)。
    @objc private func loginAgent(_ sender: NSButton) {
        guard let family = sender.identifier?.rawValue,
              let url = URL(string: "http://127.0.0.1:8791/agents/login") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["family": family])
        sender.isEnabled = false
        URLSession.shared.dataTask(with: request) { _, response, _ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async {
                sender.title = ok ? "登录窗口开了,登完回来就行" : "没开成:打开工作台后在设置里登录"
            }
        }.resume()
    }

    private func showDone(workRepo: String) {
        let title = InstallerWindow.label("装好了。", size: 30, weight: .bold)
        let body = InstallerWindow.label(
            """
            刚才那几个授权,点过的以后就不用再管了 —— 工作台更新也不会掉。\
            上一屏跳过的话,进了工作台,引导走到授权那一步还会再问你一次。

            「文稿」文件夹和「日历」这两样,系统会在工作台第一次用到的时候弹框问你,点「允许」。

            \(InstallerWindow.desktopTidySummary)

            你的东西会放在 \(workRepo.replacingOccurrences(of: NSHomeDirectory(), with: "~"))。
            """,
            size: 13, color: .secondaryLabelColor)
        body.preferredMaxLayoutWidth = 520

        let open = InstallerWindow.button("打开工作台", target: self, action: #selector(openWorkbench))
        open.keyEquivalent = "\r"

        refreshChecks()
        let stack = NSStackView(views: [title, body, checkStack])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 18

        let container = NSView()
        container.addSubview(stack)
        container.addSubview(open)
        stack.translatesAutoresizingMaskIntoConstraints = false
        open.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 40),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            stack.topAnchor.constraint(equalTo: container.topAnchor, constant: 48),
            open.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -40),
            open.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -32),
        ])
        swap(to: container)
    }

    /// 截图用:直接跳到「装好了」那一屏(平时它只由授权屏的「下一步」进)。
    func showDoneForScreenshot(workRepo: String) {
        grantTimer?.invalidate()
        grantTimer = nil
        grantRows = []
        showDone(workRepo: workRepo)
    }

    // ───────────────────────── 动作 ─────────────────────────

    private func inspectInstallation() -> InstalledWorkbenchInspection? {
        if let inspectionProvider { return inspectionProvider() }
        guard kernel is ProcessKernel else { return nil }
        let target = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        return InstalledWorkbenchInspection.inspect(home: NSHomeDirectory(), target: target)
    }

    @objc private func openExistingWorkbench() {
        guard let inspection = inspectInstallation(), let path = inspection.appPath else { showIntro(); return }
        shellApp = path
        expectedShellVersion = inspection.appVersion
        openWorkbench()
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool { requestExit() }
    func requestExit() -> Bool {
        guard !lifecycle.canClose else { return true }
        guard !exitPromptVisible, !lifecycle.exitRequested else { return false }
        exitPromptVisible = true
        let alert = NSAlert()
        alert.messageText = "安装正在进行"
        alert.informativeText = "为避免留下不完整的文件，需要等待本次安装结束后退出。也可以继续留在这里。"
        alert.addButton(withTitle: "继续安装")
        alert.addButton(withTitle: "安装结束后退出")
        alert.beginSheetModal(for: window) { [weak self] response in
            guard let self else { return }
            self.exitPromptVisible = false
            if response == .alertSecondButtonReturn {
                if self.lifecycle.canClose { NSApp.terminate(nil); return }
                self.lifecycle.requestExit()
                self.noteLabel.stringValue = "正在完成本次安装，结束后会自动退出。"
            }
        }
        return false
    }

    func finishKernelForScreenshot(_ code: Int32) {
        guard kernel is SilentKernel else { return }
        handleExit(code)
    }

    /// 截图那一趟要从外面调它(内部可见,不是 private)。
    @objc func startInstall() {
        guard lifecycle.canClose else { return }
        if let decision = inspectInstallation()?.decision, decision == .refuseOlder || decision == .refuseUnknown {
            showIntro()
            return
        }
        guard lifecycle.begin() else { return }
        pendingDone = nil
        expectedShellVersion = nil
        showProgress()
        errorLabel.isHidden = true
        retryButton.isHidden = true
        stepLabel.stringValue = "正在开始…"
        noteLabel.stringValue = ""
        currentStep = 0
        currentStepPct = 0
        finished = false
        kernel.run(onEvent: { [weak self] event in self?.handle(event) },
                   onExit: { [weak self] code in self?.handleExit(code) })
    }

    @objc private func toggleLog() {
        logScroll.isHidden = logToggle.state != .on
    }

    private func recordProblem(step: String) {
        problemReport = InstallerProblemSummary.make(id: UUID().uuidString, date: Date(),
            version: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "未知",
            system: ProcessInfo.processInfo.operatingSystemVersionString, step: step, message: failureSummary)
    }

    /// Preview exactly the whitelist text that can be copied or saved, without raw diagnostics.
    @objc private func revealLogFile() {
        let alert = NSAlert()
        alert.messageText = "问题信息"
        alert.informativeText = problemReport
        alert.addButton(withTitle: "保存问题信息")
        alert.addButton(withTitle: "复制问题信息")
        alert.addButton(withTitle: "返回")
        alert.beginSheetModal(for: window) { [weak self] response in
            guard let self else { return }
            if response == .alertFirstButtonReturn { self.saveProblemReport() }
            else if response == .alertSecondButtonReturn {
                self.logFileLabel.stringValue = self.support.copy(self.problemReport) ? "问题信息已复制，可发送至 Qzzz00@gmail.com。" : "未能复制，请保存问题信息后发送。"
            }
        }
    }

    private func saveProblemReport() {
        support.chooseSave(window) { [weak self] url in
            guard let self, let url else { return }
            do {
                try self.support.save(self.problemReport, to: url)
                self.logFileLabel.stringValue = "已保存，请发给 Qzzz00@gmail.com。"
            } catch {
                self.logFileLabel.stringValue = "未能保存，请打开问题信息并选择复制。"
            }
        }
    }

    @objc private func contactSupport() {
        let alert = NSAlert()
        alert.messageText = "联系支持"
        alert.informativeText = "请将保存的问题信息发到 Qzzz00@gmail.com，并描述你遇到的情况。点击下方按钮可以打开邮件应用，或复制邮箱自行发送。"
        alert.addButton(withTitle: "打开邮件")
        alert.addButton(withTitle: "复制邮箱")
        alert.addButton(withTitle: "返回")
        alert.beginSheetModal(for: window) { [weak self] response in
            if response == .alertFirstButtonReturn {
                if let url = URL(string: "mailto:Qzzz00@gmail.com"), self?.support.openMail(url) != true {
                    self?.logFileLabel.stringValue = "没能打开邮件应用，请发送至 Qzzz00@gmail.com。"
                }
            } else if response == .alertSecondButtonReturn {
                let copied = self?.support.copy("Qzzz00@gmail.com") == true
                self?.logFileLabel.stringValue = copied ? "邮箱已复制，请附上保存的问题信息。" : "未能复制，请手动记录 Qzzz00@gmail.com。"
            }
        }
    }

    /// 截图用:把「详细日志」摊开或收起。
    func setLogVisible(_ visible: Bool) {
        logToggle.state = visible ? .on : .off
        logScroll.isHidden = !visible
    }

    /// 起服务 → 等 3080 应答 → 打开壳。
    ///
    /// **为什么要等**:冷机第一次 launchd 把 DSH 拉起来要 20 秒以上,壳一打开就去连 3080,
    /// 连不上就是一屏错误。让人看着一句「正在启动工作台…」等一会儿,比看一屏错误好。
    @objc private func openWorkbench() {
        guard launchAttempt == nil else { return }
        let attempt = UUID().uuidString
        launchAttempt = attempt
        showProgress()
        progress.isIndeterminate = true
        progress.startAnimation(nil)
        stepLabel.stringValue = "正在准备工作台"
        noteLabel.stringValue = "准备好后会自动打开，请稍候。"
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
            guard let self, self.launchAttempt == attempt, self.launchedApp == nil else { return }
            self.noteLabel.stringValue = "首次启动可能需要多一点时间，准备好后会自动打开。"
        }
        let uid = getuid()
        DispatchQueue.global().async { [weak self] in
            if !InstallerWindow.waitForPort(url: "http://127.0.0.1:3080/", seconds: 1) {
                _ = InstallerWindow.shell(["/bin/launchctl", "kickstart", "gui/\(uid)/ai.deepseek.dsh"])
            }
            let up = InstallerWindow.waitForPort(url: "http://127.0.0.1:3080/", seconds: 150)
            DispatchQueue.main.async {
                guard let self, self.launchAttempt == attempt else { return }
                guard up else { self.failLaunch("工作台暂时没能启动。安装已完成，可以重试打开，或保存问题信息。"); return }
                self.stepLabel.stringValue = "正在打开工作台"
                let configuration = NSWorkspace.OpenConfiguration()
                configuration.activates = true
                configuration.createsNewApplicationInstance = false
                NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: self.shellApp), configuration: configuration) { app, error in
                    DispatchQueue.main.async {
                        guard self.launchAttempt == attempt else { return }
                        guard error == nil, let app else {
                            self.failLaunch("工作台未能打开。安装已完成，请重试打开；若仍失败，可以保存问题信息。")
                            return
                        }
                        self.launchedApp = app
                        self.launchStarted = Date()
                        self.launchTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.requestHandoff() }
                        self.requestHandoff()
                    }
                }
            }
        }
    }

    private func requestHandoff() {
        guard let attempt = launchAttempt, let app = launchedApp else { return }
        if app.isTerminated { failLaunch("工作台启动时退出了。安装已保留，请重试打开。"); return }
        if Date().timeIntervalSince(launchStarted) > 10 {
            noteLabel.stringValue = "工作台已启动，正在等待页面准备好。"
        }
        if Date().timeIntervalSince(launchStarted) > 30 {
            failLaunch("工作台页面还没准备好。可以重试打开，或保存问题信息。")
            return
        }
        let version = expectedShellVersion ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
        DistributedNotificationCenter.default().postNotificationName(Notification.Name(InstallHandoff.request), object: nil,
            userInfo: ["attempt": attempt, "version": version, "pid": NSNumber(value: app.processIdentifier)], deliverImmediately: true)
    }

    @objc private func receiveHandoff(_ notification: Notification) {
        guard let attempt = launchAttempt, let app = launchedApp, !app.isTerminated else { return }
        let version = expectedShellVersion ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
        guard InstallHandoff.accepts(notification.userInfo, attempt: attempt, version: version, pid: app.processIdentifier) else { return }
        launchAttempt = nil
        launchTimer?.invalidate()
        launchTimer = nil
        NSApp.terminate(nil)
    }

    private func failLaunch(_ message: String) {
        launchAttempt = nil
        launchTimer?.invalidate()
        launchTimer = nil
        launchedApp = nil
        progress.stopAnimation(nil)
        progressHeader.stringValue = "安装已完成"
        stepLabel.stringValue = "暂时无法打开工作台"
        errorLabel.stringValue = message
        errorLabel.isHidden = false
        failureSummary = message
        recordProblem(step: "opening")
        retryButton.title = "重试打开"
        retryButton.target = self
        retryButton.action = #selector(openWorkbench)
        retryButton.isHidden = false
        showLogFileRow()
    }

    // ───────────────────────── 事件 → 界面 ─────────────────────────

    /// 截图那一趟直接喂事件走这条路 —— 截出来的就是真机上会看到的那一屏。
    func handle(_ event: KernelEvent) {
        if traceEvents, case .log = event {} else if traceEvents {
            FileHandle.standardError.write(Data("事件 \(event)\n".utf8))
        }
        switch event {
        case .begin(let total):
            totalSteps = max(total, 1)
        case .step(let index, let total, let key, let title):
            currentStep = index
            totalSteps = max(total, 1)
            currentStepPct = 0
            stepLabel.stringValue = InstallerProgressPresentation.title(key)
            append(log: title)
            noteLabel.stringValue = "第 \(index) 步,共 \(total) 步"
            progress.isIndeterminate = false
            updateProgress()
        case .note(let text):
            append(log: text)
        case .log(let text):
            append(log: text)
        case .logfile(let path):
            // 只记下来,不上屏 —— 一切顺利的时候没人关心日志在哪。出错那一屏才说。
            logFilePath = path
        case .progress(let pct):
            currentStepPct = min(max(pct, 0), 1)
            updateProgress()
        case .skip(_, let why):
            // 可选步骤没装成不是失败,但也不能假装没发生过 —— 说一句,留在日志里。
            noteLabel.stringValue = "这一步跳过了(不影响使用)"
            append(log: "跳过:" + why)
        case .fail(let key, _, let error, let tail, let code):
            finished = true
            progressHeader.stringValue = "安装已暂停"
            stepLabel.stringValue = "安装没能完成"
            failureSummary = InstallerFailurePresentation.message(error: error, tail: tail, code: code)
            recordProblem(step: key)
            errorLabel.stringValue = failureSummary
            errorLabel.textColor = .labelColor
            errorLabel.isHidden = false
            retryButton.title = "继续安装"
            retryButton.target = self
            retryButton.action = #selector(startInstall)
            retryButton.isHidden = !InstallerFailurePresentation.canRetry(code: code)
            retryButton.isEnabled = lifecycle.canClose
            noteLabel.stringValue = "再次尝试时会先检查安装状态。"
            append(log: error)
            for line in tail { append(log: line) }
            showLogFileRow()
        case .check(let key, let ok, let line, let logins):
            // 装完之后那三行(2026-10-21):先记下,「装好了」那一屏在就当场重画那一块。
            checks.removeAll { $0.key == key }
            checks.append((key: key, ok: ok, line: line, logins: logins))
            append(log: line)
            refreshChecks()
        case .done(let shell, let workRepo):
            finished = true
            shellApp = shell.isEmpty ? shellApp : shell
            progress.doubleValue = 1
            // 先「授权」那一屏,再「装好了」(2026-09-27,卡 IN):趁她还在这儿,把只有她能点的那几下点完。
            if lifecycle.isRunning { pendingDone = (shellApp, workRepo) }
            else { showGrants(workRepo: workRepo) }
        }
    }

    private func handleExit(_ code: Int32) {
        if lifecycle.finish() { NSApp.terminate(nil); return }
        if let done = pendingDone {
            pendingDone = nil
            if code == 0 { shellApp = done.0; showGrants(workRepo: done.1); return }
            finished = false
        }
        retryButton.isEnabled = true
        guard !finished else { return }
        finished = true
        progressHeader.stringValue = "安装已暂停"
        stepLabel.stringValue = "安装没能完成"
        failureSummary = InstallerFailurePresentation.message(error: "", tail: [])
        recordProblem(step: "unknown")
        errorLabel.stringValue = failureSummary
        errorLabel.textColor = .labelColor
        errorLabel.isHidden = false
        retryButton.title = "继续安装"
        retryButton.target = self
        retryButton.action = #selector(startInstall)
        retryButton.isHidden = false
        noteLabel.stringValue = "再次尝试时会先检查安装状态。"
        append(log: "Installer exited: \(code)")
        showLogFileRow()
    }

    private func showLogFileRow() {
        logFileLabel.stringValue = "需要协助时，可以保存本次问题信息。"
        logFileLabel.isHidden = false
        revealLogButton.isHidden = false
        supportButton.isHidden = false
    }

    private func updateProgress() {
        let base = Double(max(currentStep - 1, 0))
        progress.doubleValue = (base + currentStepPct) / Double(totalSteps)
    }

    private func append(log line: String) {
        guard !line.isEmpty else { return }
        logText.textStorage?.append(NSAttributedString(
            string: line + "\n",
            attributes: [.font: NSFont.monospacedSystemFont(ofSize: 10, weight: .regular),
                         .foregroundColor: NSColor.secondaryLabelColor]))
        logText.scrollToEndOfDocument(nil)
    }

    // ───────────────────────── 小工具 ─────────────────────────

    private func swap(to view: NSView) {
        content.subviews.forEach { $0.removeFromSuperview() }
        view.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(view)
        NSLayoutConstraint.activate([
            view.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            view.topAnchor.constraint(equalTo: content.topAnchor),
            view.bottomAnchor.constraint(equalTo: content.bottomAnchor),
        ])
        content.layoutSubtreeIfNeeded()
    }

    private static func label(_ text: String, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor = .labelColor) -> NSTextField {
        let field = NSTextField(wrappingLabelWithString: text)
        field.font = .systemFont(ofSize: size, weight: weight)
        field.textColor = color
        field.isSelectable = false
        return field
    }

    private static func button(_ title: String, target: AnyObject, action: Selector) -> NSButton {
        let button = PrimaryButton(title: title)
        button.target = target
        button.action = action
        return button
    }

    @discardableResult
    private static func shell(_ argv: [String]) -> Int32 {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: argv[0])
        task.arguments = Array(argv.dropFirst())
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        do { try task.run() } catch { return -1 }
        task.waitUntilExit()
        return task.terminationStatus
    }

    /// 轮询一个地址,直到它**回了任何东西**(不管几号状态码)。回不了 = 服务还没起来。
    private static func waitForPort(url: String, seconds: Int) -> Bool {
        guard let target = URL(string: url) else { return false }
        let deadline = Date().addingTimeInterval(TimeInterval(seconds))
        while Date() < deadline {
            let semaphore = DispatchSemaphore(value: 0)
            var alive = false
            var request = URLRequest(url: target)
            request.timeoutInterval = 3
            URLSession.shared.dataTask(with: request) { _, response, _ in
                alive = response != nil
                semaphore.signal()
            }.resume()
            _ = semaphore.wait(timeout: .now() + 5)
            if alive { return true }
            Thread.sleep(forTimeInterval: 2)
        }
        return false
    }
}

/// 主按钮:**白底黑字,不用系统强调色**(2026-09-24 维护者真机反馈,全局去蓝规矩)。
///
/// 为什么自绘:带 bezel 的 NSButton 一旦设了 `keyEquivalent = "\r"` 就成了窗口的默认按钮,
/// 系统会拿「强调色」(默认蓝)把它整个涂满 —— 改不了颜色,只能不要 bezel、自己画底。
/// 回车照样能按:`keyEquivalent` 走的是 `performKeyEquivalent`,和画不画边框无关。
///
/// 描边一像素中性灰:安装器跟随系统深浅色,浅色窗口上一块纯白底会看不见边。
final class PrimaryButton: NSButton {
    private static let fill = NSColor.white
    private static let pressedFill = NSColor(srgbRed: 0xD9 / 255, green: 0xD9 / 255, blue: 0xD9 / 255, alpha: 1)
    private static let border = NSColor(srgbRed: 0xC8 / 255, green: 0xC8 / 255, blue: 0xC8 / 255, alpha: 1)
    private static let ink = NSColor.black
    private static let disabledInk = NSColor(srgbRed: 0x8A / 255, green: 0x8A / 255, blue: 0x8A / 255, alpha: 1)

    private var restyling = false

    convenience init(title: String) {
        self.init(frame: .zero)
        self.title = title
    }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        setButtonType(.momentaryPushIn)
        isBordered = false
        wantsLayer = true
        focusRingType = .none  // 焦点环也是强调色(蓝),一并不要
        layer?.cornerRadius = 8
        layer?.borderWidth = 1
        restyle()
    }

    required init?(coder: NSCoder) { fatalError("不从 nib 建") }

    // 外面会改 title(「重试」↔「再等一次」):改完要把黑字重新套上,否则退回系统默认字色。
    override var title: String { didSet { restyle() } }
    override var isEnabled: Bool { didSet { restyle() } }

    /// 按下态:NSButton 的跟踪循环在 `super.mouseDown` 里同步跑完,不一定回头设控件的
    /// `isHighlighted`,所以自己在进出跟踪时把底色切灰/切回,最稳。
    private var pressed = false { didSet { restyle() } }
    override func mouseDown(with event: NSEvent) {
        guard isEnabled else { return }
        pressed = true
        super.mouseDown(with: event)
        pressed = false
    }

    override var intrinsicContentSize: NSSize {
        let text = attributedTitle.size()
        return NSSize(width: ceil(text.width) + 40, height: 36)
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        restyle()  // CGColor 不跟深浅色走,切换外观时重设一次
    }

    private func restyle() {
        guard !restyling else { return }
        restyling = true
        defer { restyling = false }
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        attributedTitle = NSAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: 14, weight: .semibold),
            .foregroundColor: isEnabled ? PrimaryButton.ink : PrimaryButton.disabledInk,
            .paragraphStyle: paragraph,
        ])
        layer?.backgroundColor = (pressed ? PrimaryButton.pressedFill : PrimaryButton.fill).cgColor
        layer?.borderColor = PrimaryButton.border.cgColor
        alphaValue = isEnabled ? 1 : 0.5
        invalidateIntrinsicContentSize()
        needsDisplay = true
    }
}
