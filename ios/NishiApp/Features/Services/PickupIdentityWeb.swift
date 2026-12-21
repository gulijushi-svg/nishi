import SwiftUI
import WebKit

@MainActor
@Observable
final class PickupIdentityBrowser {
    private enum Stage: String {
        case page = "页面加载超时，请稍后重试"
        case card = "获取菜鸟驿站身份码超时，请稍后重试"
    }

    private var stage: Stage? = .page
    private(set) var error: String?
    private(set) var cardPhase: CainiaoCardPhase = .loading
    var blocked = false
    @ObservationIgnored private(set) weak var webView: WKWebView?

    let entry: IdentityEntry
    private let timeout: Duration
    @ObservationIgnored private var timeoutTask: Task<Void, Never>?
    @ObservationIgnored private var probeTask: Task<Void, Never>?

    init(entry: IdentityEntry, timeout: Duration = .seconds(35)) {
        self.entry = entry
        self.timeout = timeout
    }

    var showsPlaceholder: Bool { stage != nil }

    func attach(_ webView: WKWebView) {
        self.webView = webView
    }

    func start() {
        guard let url = entry.officialPage else { return }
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

    func handleStarted() {
        probeTask?.cancel()
        error = nil
        blocked = false
        cardPhase = .loading
        setStage(.page)
    }

    func handleFinished(_ url: URL?, dark: Bool) {
        guard stage == .page else { return }
        if entry == .cainiao, let url, PickupIdentityWeb.isCainiaoIdentityPage(url.absoluteString) {
            // didFinish only covers the document. The barcode can arrive much later.
            setStage(.card)
            injectCainiaoCard(dark: dark)
            startProbing()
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
        cardPhase = .loading
        error = message
    }

    func injectCainiaoCard(dark: Bool) {
        webView?.evaluateJavaScript(CainiaoCardScript.bootstrap(dark: dark), completionHandler: nil)
    }

    func stop() {
        setStage(nil)
        probeTask?.cancel()
        webView?.navigationDelegate = nil
        webView?.uiDelegate = nil
        webView?.stopLoading()
        webView = nil
    }

    private func setStage(_ next: Stage?) {
        timeoutTask?.cancel()
        stage = next
        guard let next else { return }
        timeoutTask = Task { [weak self, timeout] in
            do { try await Task.sleep(for: timeout) } catch { return }
            guard !Task.isCancelled, let self, self.stage == next else { return }
            self.handleFailure(next.rawValue)
            self.webView?.stopLoading()
        }
    }

    private func startProbing() {
        probeTask?.cancel()
        probeTask = Task { [weak self] in
            while !Task.isCancelled, let webView = self?.webView {
                let raw = try? await webView.evaluateJavaScript(CainiaoCardScript.phaseProbe)
                guard !Task.isCancelled, self?.webView === webView else { return }
                self?.handleCardPhase(parseCainiaoCardPhase(raw))
                try? await Task.sleep(for: .milliseconds(180))
            }
        }
    }
}

struct PickupIdentityWebView: UIViewRepresentable {
    let browser: PickupIdentityBrowser
    let session: PickupWebSession
    var dark: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(browser: browser, dark: dark)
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
        browser.start()
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        guard context.coordinator.dark != dark else { return }
        context.coordinator.dark = dark
        if browser.entry == .cainiao, let raw = uiView.url?.absoluteString, PickupIdentityWeb.isCainiaoIdentityPage(raw) {
            browser.injectCainiaoCard(dark: dark)
        }
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        if coordinator.browser.webView === uiView { coordinator.browser.stop() }
        uiView.stopLoading()
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let browser: PickupIdentityBrowser
        var dark: Bool

        init(browser: PickupIdentityBrowser, dark: Bool) {
            self.browser = browser
            self.dark = dark
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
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
                    DispatchQueue.main.async { self.browser.blocked = true }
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
            browser.handleStarted()
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            browser.handleFinished(webView.url, dark: dark)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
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
