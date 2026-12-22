import Observation
import SwiftUI
import UIKit
import WebKit

@MainActor
@Observable
final class PickupIdentityBrowser {
    nonisolated static let defaultTimeout: Duration = .seconds(35)
    nonisolated static let defaultIdleLimit: Duration = .seconds(60)
    nonisolated static let loadingProbeInterval: Duration = .milliseconds(100)
    nonisolated static let steadyProbeInterval: Duration = .seconds(1)

    private enum Stage: String {
        case page = "页面加载超时，请稍后重试"
        case card = "获取菜鸟驿站身份码超时，请稍后重试"
    }

    private var stage: Stage? = .page
    private(set) var error: String?
    private(set) var cardPhase: CainiaoCardPhase = .loading
    private(set) var isPaused = false
    private(set) var needsThemeSync = false
    private(set) var startCount = 0
    var blocked = false
    @ObservationIgnored private(set) weak var webView: WKWebView?

    let entry: IdentityEntry
    private let timeout: Duration
    private let idleLimit: Duration
    @ObservationIgnored private let now: @MainActor () -> ContinuousClock.Instant
    @ObservationIgnored private var loadToken: UInt64 = 0
    @ObservationIgnored private var hasLoaded = false
    @ObservationIgnored private var pausedAt: ContinuousClock.Instant?
    @ObservationIgnored private var lastDark = false
    @ObservationIgnored private var lastURL: URL?
    @ObservationIgnored private var timeoutTask: Task<Void, Never>?
    @ObservationIgnored private var probeTask: Task<Void, Never>?

    init(
        entry: IdentityEntry,
        timeout: Duration = PickupIdentityBrowser.defaultTimeout,
        idleLimit: Duration = PickupIdentityBrowser.defaultIdleLimit,
        now: (@MainActor () -> ContinuousClock.Instant)? = nil
    ) {
        self.entry = entry
        self.timeout = timeout
        self.idleLimit = idleLimit
        self.now = now ?? { .now }
    }

    var showsPlaceholder: Bool { stage != nil }

    var currentProbeInterval: Duration {
        cardPhase == .loading ? Self.loadingProbeInterval : Self.steadyProbeInterval
    }

    private var isOnCainiaoIdentityPage: Bool {
        guard entry == .cainiao else { return false }
        let raw = webView?.url?.absoluteString ?? lastURL?.absoluteString ?? ""
        return PickupIdentityWeb.isCainiaoIdentityPage(raw)
    }

    func attach(_ webView: WKWebView) {
        self.webView = webView
    }

    func start() {
        guard let url = entry.officialPage else { return }
        startCount += 1
        handleStarted()
        webView?.load(URLRequest(url: url))
    }

    func reload() {
        if let current = webView?.url, PickupIdentityWeb.allowsNavigation(current.absoluteString, for: entry) {
            handleStarted()
            webView?.reload()
        } else {
            start()
        }
    }

    func onPause() {
        guard !isPaused else { return }
        isPaused = true
        pausedAt = now()
        timeoutTask?.cancel()
        timeoutTask = nil
        probeTask?.cancel()
        probeTask = nil
        webView?.endEditing(true)
    }

    func onResume(dark: Bool) {
        let themeChanged = lastDark != dark
        lastDark = dark
        guard isPaused else {
            if themeChanged {
                syncThemeNow(dark: dark)
            }
            return
        }
        let away = pausedAt.map { $0.duration(to: now()) } ?? .zero
        isPaused = false
        pausedAt = nil

        if (!hasLoaded && webView != nil) || away >= idleLimit {
            needsThemeSync = false
            start()
            return
        }
        if let pendingStage = stage, error == nil {
            armTimeout(for: pendingStage, token: loadToken)
        }
        if error == nil, isOnCainiaoIdentityPage {
            if themeChanged || needsThemeSync {
                needsThemeSync = false
                injectCainiaoCard(dark: dark)
            }
            startProbing()
        }
    }

    func updateTheme(dark: Bool) {
        guard lastDark != dark else { return }
        lastDark = dark
        if isPaused {
            needsThemeSync = true
            return
        }
        syncThemeNow(dark: dark)
    }

    func handleStarted() {
        loadToken &+= 1
        hasLoaded = true
        probeTask?.cancel()
        probeTask = nil
        error = nil
        blocked = false
        cardPhase = .loading
        lastURL = nil
        setStage(.page)
    }

    func handleFinished(_ url: URL?, dark: Bool) {
        guard stage == .page else { return }
        lastURL = url
        lastDark = dark
        if entry == .cainiao, let url, PickupIdentityWeb.isCainiaoIdentityPage(url.absoluteString) {
            // didFinish only covers the document. The barcode can arrive much later.
            setStage(.card)
            if isPaused {
                needsThemeSync = true
            } else {
                needsThemeSync = false
                injectCainiaoCard(dark: dark)
                startProbing()
            }
        } else {
            cardPhase = .official
            setStage(nil)
        }
    }

    func handleCardPhase(_ phase: CainiaoCardPhase) {
        // Repeated loading samples must not restart the deadline. A later auto-refresh may.
        guard entry == .cainiao, error == nil, stage != .page, phase != cardPhase else { return }
        cardPhase = phase
        setStage(phase == .loading ? .card : nil)
    }

    func handleFailure(_ message: String) {
        setStage(nil)
        probeTask?.cancel()
        probeTask = nil
        cardPhase = .loading
        error = message
    }

    func handleBlockedNavigation(from webView: WKWebView) {
        guard self.webView === webView else { return }
        blocked = true
    }

    func injectCainiaoCard(dark: Bool) {
        webView?.evaluateJavaScript(CainiaoCardScript.bootstrap(dark: dark), completionHandler: nil)
    }

    func stop() {
        loadToken &+= 1
        hasLoaded = false
        isPaused = false
        pausedAt = nil
        needsThemeSync = false
        lastURL = nil
        setStage(nil)
        probeTask?.cancel()
        probeTask = nil
        webView?.navigationDelegate = nil
        webView?.uiDelegate = nil
        webView?.stopLoading()
        webView = nil
    }

    private func syncThemeNow(dark: Bool) {
        guard isOnCainiaoIdentityPage else { return }
        needsThemeSync = false
        injectCainiaoCard(dark: dark)
    }

    private func setStage(_ next: Stage?) {
        timeoutTask?.cancel()
        timeoutTask = nil
        stage = next
        guard let next, !isPaused else { return }
        armTimeout(for: next, token: loadToken)
    }

    private func armTimeout(for targetStage: Stage, token: UInt64) {
        timeoutTask?.cancel()
        timeoutTask = Task { [weak self, timeout] in
            do { try await Task.sleep(for: timeout) } catch { return }
            guard !Task.isCancelled, let self, self.loadToken == token, !self.isPaused, self.stage == targetStage else {
                return
            }
            self.handleFailure(targetStage.rawValue)
            self.webView?.stopLoading()
        }
    }

    private func startProbing() {
        probeTask?.cancel()
        let token = loadToken
        probeTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, self.loadToken == token, !self.isPaused, let webView = self.webView else { return }
                let raw = try? await webView.evaluateJavaScript(CainiaoCardScript.phaseProbe)
                guard !Task.isCancelled, self.loadToken == token, !self.isPaused, self.webView === webView else {
                    return
                }
                self.handleCardPhase(parseCainiaoCardPhase(raw))
                let interval = self.currentProbeInterval
                do {
                    try await Task.sleep(for: interval)
                } catch {
                    return
                }
            }
        }
    }
}

/// Retains visited embedded identity WebViews briefly while switching platforms under the same login/page.
/// Hidden WebViews are paused immediately and released after `idleLimit`, or immediately on page exit,
/// platform disable, demo toggle, or session clear/revision change.
@MainActor
@Observable
final class PickupIdentityBrowserPool {
    struct Slot: Identifiable {
        let entry: IdentityEntry
        let sessionRevision: Int
        let resetToken: Int
        let browser: PickupIdentityBrowser

        var id: String { "\(entry.rawValue)-\(sessionRevision)-\(resetToken)" }
    }

    private(set) var slots: [IdentityEntry: Slot] = [:]

    @ObservationIgnored private let idleLimit: Duration
    @ObservationIgnored private let browserFactory: @MainActor (IdentityEntry) -> PickupIdentityBrowser
    @ObservationIgnored private var idleTasks: [IdentityEntry: Task<Void, Never>] = [:]
    @ObservationIgnored private var resetTokens: [IdentityEntry: Int] = [:]
    @ObservationIgnored private var activeEntry: IdentityEntry?

    init(
        idleLimit: Duration = PickupIdentityBrowser.defaultIdleLimit,
        browserFactory: (@MainActor (IdentityEntry) -> PickupIdentityBrowser)? = nil
    ) {
        self.idleLimit = idleLimit
        self.browserFactory = browserFactory ?? { PickupIdentityBrowser(entry: $0) }
    }

    var orderedSlots: [Slot] {
        IdentityEntry.allCases.compactMap { slots[$0] }
    }

    func browser(for entry: IdentityEntry) -> PickupIdentityBrowser? {
        slots[entry]?.browser
    }

    func hasRetainedSlot(for entry: IdentityEntry) -> Bool {
        slots[entry] != nil
    }

    func sync(
        selected: IdentityEntry,
        enabled: Set<IdentityEntry>,
        usesDemo: Bool,
        hostActive: Bool,
        dark: Bool,
        sessionFor: @MainActor (IdentityEntry) -> PickupWebSession?
    ) {
        if usesDemo {
            releaseAll()
            return
        }

        // Release slots immediately if the platform is disabled or its login session changed/cleared.
        for (entry, slot) in Array(slots) {
            guard enabled.contains(entry),
                  let session = sessionFor(entry),
                  !session.isClearing,
                  session.revision == slot.sessionRevision else {
                release(entry)
                continue
            }
        }

        // Lazily create a slot only for the selected web-backed entry.
        if selected.officialPage != nil,
           enabled.contains(selected),
           let session = sessionFor(selected),
           !session.isClearing,
           slots[selected] == nil {
            let token = resetTokens[selected] ?? 0
            slots[selected] = Slot(
                entry: selected,
                sessionRevision: session.revision,
                resetToken: token,
                browser: browserFactory(selected)
            )
        }

        activeEntry = selected

        for (entry, slot) in slots {
            if hostActive && entry == selected {
                cancelIdleRelease(for: entry)
                slot.browser.onResume(dark: dark)
            } else {
                slot.browser.onPause()
                if entry != selected {
                    scheduleIdleRelease(for: entry, slotID: slot.id)
                }
            }
        }
    }

    func retry(_ entry: IdentityEntry, session: PickupWebSession?, dark: Bool) {
        guard entry.officialPage != nil, let session, !session.isClearing else {
            release(entry)
            return
        }
        cancelIdleRelease(for: entry)
        slots[entry]?.browser.stop()
        let nextToken = (resetTokens[entry] ?? 0) + 1
        resetTokens[entry] = nextToken
        let nextBrowser = browserFactory(entry)
        nextBrowser.updateTheme(dark: dark)
        slots[entry] = Slot(
            entry: entry,
            sessionRevision: session.revision,
            resetToken: nextToken,
            browser: nextBrowser
        )
    }

    func release(_ entry: IdentityEntry) {
        cancelIdleRelease(for: entry)
        if let removed = slots.removeValue(forKey: entry) {
            removed.browser.stop()
        }
    }

    func releaseAll() {
        for task in idleTasks.values { task.cancel() }
        idleTasks.removeAll()
        for slot in slots.values { slot.browser.stop() }
        slots.removeAll()
        activeEntry = nil
    }

    private func scheduleIdleRelease(for entry: IdentityEntry, slotID: String) {
        guard idleTasks[entry] == nil else { return }
        idleTasks[entry] = Task { [weak self, idleLimit] in
            do { try await Task.sleep(for: idleLimit) } catch { return }
            guard !Task.isCancelled, let self else { return }
            self.idleTasks.removeValue(forKey: entry)
            guard self.activeEntry != entry, self.slots[entry]?.id == slotID else { return }
            self.release(entry)
        }
    }

    private func cancelIdleRelease(for entry: IdentityEntry) {
        idleTasks.removeValue(forKey: entry)?.cancel()
    }
}

/// Manages temporary screen brightness boost for scanning identity codes and always restores
/// the previous brightness on switch away, backgrounding, or view dismissal.
@MainActor
@Observable
final class PickupScreenBrightness {
    private(set) var isBoosted = false

    @ObservationIgnored private var savedBrightness: CGFloat?
    @ObservationIgnored private let readBrightness: @MainActor () -> CGFloat?
    @ObservationIgnored private let writeBrightness: @MainActor (CGFloat) -> Void

    init(
        read: (@MainActor () -> CGFloat?)? = nil,
        write: (@MainActor (CGFloat) -> Void)? = nil
    ) {
        self.readBrightness = read ?? { PickupScreenBrightness.readActiveScreenBrightness() }
        self.writeBrightness = write ?? { PickupScreenBrightness.writeActiveScreenBrightness($0) }
    }

    func setBoosted(_ enabled: Bool) {
        if enabled {
            guard !isBoosted else { return }
            savedBrightness = readBrightness()
            writeBrightness(1.0)
            isBoosted = true
        } else {
            restore()
        }
    }

    func restore() {
        guard isBoosted else { return }
        if let saved = savedBrightness {
            writeBrightness(saved)
        }
        savedBrightness = nil
        isBoosted = false
    }

    private static func activeScreen() -> UIScreen? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?.screen
            ?? UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first?.screen
    }

    private static func readActiveScreenBrightness() -> CGFloat? {
        activeScreen()?.brightness
    }

    private static func writeActiveScreenBrightness(_ value: CGFloat) {
        activeScreen()?.brightness = min(max(value, 0), 1)
    }
}

struct PickupIdentityWebView: UIViewRepresentable {
    let browser: PickupIdentityBrowser
    let session: PickupWebSession
    var dark: Bool
    var visible: Bool = true
    var showsContent: Bool = true

    func makeCoordinator() -> Coordinator {
        Coordinator(browser: browser, session: session, dark: dark)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = session.dataStore
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        session.register(browser)
        browser.attach(webView)
        applyVisibility(to: webView)
        if !browser.isPaused {
            browser.start()
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        if context.coordinator.dark != dark {
            context.coordinator.dark = dark
            browser.updateTheme(dark: dark)
        }
        applyVisibility(to: uiView)
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.session.unregister(coordinator.browser)
        if coordinator.browser.webView === uiView {
            coordinator.browser.stop()
        }
        uiView.endEditing(true)
        uiView.stopLoading()
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
    }

    private func applyVisibility(to webView: WKWebView) {
        let shown = visible && showsContent && !browser.showsPlaceholder && browser.error == nil
        webView.isHidden = !visible
        webView.alpha = shown ? 1 : 0
        webView.isUserInteractionEnabled = shown
        webView.accessibilityElementsHidden = !shown
        if !visible {
            webView.endEditing(true)
        }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let browser: PickupIdentityBrowser
        let session: PickupWebSession
        var dark: Bool

        init(browser: PickupIdentityBrowser, session: PickupWebSession, dark: Bool) {
            self.browser = browser
            self.session = session
            self.dark = dark
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard browser.webView === webView else {
                decisionHandler(.cancel)
                return
            }
            let raw = navigationAction.request.url?.absoluteString ?? ""
            let mainFrame = navigationAction.targetFrame?.isMainFrame ?? true
            if raw.isEmpty || raw == "about:blank" {
                decisionHandler(.allow)
                return
            }
            if mainFrame {
                if PickupIdentityWeb.allowsNavigation(raw, for: browser.entry) {
                    decisionHandler(.allow)
                } else {
                    Task { @MainActor [weak browser, weak webView] in
                        guard let browser, let webView else { return }
                        browser.handleBlockedNavigation(from: webView)
                    }
                    decisionHandler(.cancel)
                }
                return
            }
            if let scheme = navigationAction.request.url?.scheme?.lowercased(),
               scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            guard browser.webView === webView else { return }
            browser.handleStarted()
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard browser.webView === webView else { return }
            browser.handleFinished(webView.url, dark: dark)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            guard browser.webView === webView else { return }
            report(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            guard browser.webView === webView else { return }
            report(error)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            guard browser.webView === webView else { return nil }
            if let url = navigationAction.request.url,
               PickupIdentityWeb.allowsNavigation(url.absoluteString, for: browser.entry) {
                webView.load(navigationAction.request)
            }
            return nil
        }

        private func report(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain, nsError.code == NSURLErrorCancelled { return }
            browser.handleFailure("网页加载失败，请检查网络后重试")
        }
    }
}
