import SwiftUI
import WebKit

@Observable
final class PickupIdentityBrowser {
    var loading = true
    var error: String?
    var origin = ""
    var cardPhase: CainiaoCardPhase = .loading
    var blocked = false
    weak var webView: WKWebView?

    let entry: IdentityEntry
    private var timeoutTask: Task<Void, Never>?
    private var probeTask: Task<Void, Never>?

    init(entry: IdentityEntry) {
        self.entry = entry
    }

    var showsPlaceholder: Bool {
        if error != nil { return false }
        if loading { return true }
        if entry == .cainiao {
            let url = webView?.url?.absoluteString ?? ""
            if !url.isEmpty && !PickupIdentityWeb.isCainiaoIdentityPage(url) { return false }
            return cardPhase == .loading
        }
        return false
    }

    func attach(_ webView: WKWebView) {
        self.webView = webView
    }

    func start(dark: Bool) {
        guard let url = entry.officialPage else { return }
        load(url, dark: dark)
    }

    func reload(dark: Bool) {
        error = nil
        blocked = false
        if let current = webView?.url, PickupIdentityWeb.allowsNavigation(current.absoluteString, for: entry) {
            loading = true
            cardPhase = .loading
            webView?.reload()
            armTimeout()
        } else if let url = entry.officialPage {
            load(url, dark: dark)
        }
    }

    func load(_ url: URL, dark: Bool) {
        error = nil
        blocked = false
        loading = true
        cardPhase = .loading
        origin = PickupIdentityWeb.host(of: url.absoluteString) ?? ""
        webView?.load(URLRequest(url: url))
        armTimeout()
        _ = dark
    }

    func handleStarted(_ url: URL?) {
        if let raw = url?.absoluteString, let host = PickupIdentityWeb.host(of: raw) {
            origin = host
        }
        error = nil
        blocked = false
        loading = true
        cardPhase = .loading
        armTimeout()
    }

    func handleFinished(_ url: URL?, dark: Bool) {
        timeoutTask?.cancel()
        loading = false
        if let raw = url?.absoluteString {
            origin = PickupIdentityWeb.host(of: raw) ?? origin
            if entry == .cainiao, PickupIdentityWeb.isCainiaoIdentityPage(raw) {
                injectCainiaoCard(dark: dark)
                probeCainiaoPhase()
                startProbing()
                return
            }
        }
        cardPhase = .official
        probeTask?.cancel()
    }

    func handleFailure(_ message: String) {
        timeoutTask?.cancel()
        probeTask?.cancel()
        loading = false
        cardPhase = .loading
        error = message
    }

    func injectCainiaoCard(dark: Bool) {
        webView?.evaluateJavaScript(CainiaoCardScript.bootstrap(dark: dark), completionHandler: nil)
    }

    func probeCainiaoPhase() {
        webView?.evaluateJavaScript(CainiaoCardScript.phaseProbe) { [weak self] raw, _ in
            DispatchQueue.main.async {
                self?.cardPhase = parseCainiaoCardPhase(raw)
            }
        }
    }

    func stop() {
        timeoutTask?.cancel()
        probeTask?.cancel()
        webView?.stopLoading()
    }

    private func armTimeout() {
        timeoutTask?.cancel()
        timeoutTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 35_000_000_000)
            guard !Task.isCancelled, loading else { return }
            handleFailure("页面加载超时，请稍后重试")
        }
    }

    private func startProbing() {
        probeTask?.cancel()
        probeTask = Task { @MainActor in
            while !Task.isCancelled {
                probeCainiaoPhase()
                try? await Task.sleep(nanoseconds: 180_000_000)
            }
        }
    }
}

struct PickupIdentityWebView: UIViewRepresentable {
    let browser: PickupIdentityBrowser
    var dark: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(browser: browser, dark: dark)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        browser.attach(webView)
        browser.start(dark: dark)
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.browser = browser
        context.coordinator.dark = dark
        browser.attach(uiView)
        if browser.entry == .cainiao, let raw = uiView.url?.absoluteString, PickupIdentityWeb.isCainiaoIdentityPage(raw) {
            browser.injectCainiaoCard(dark: dark)
        }
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.browser.stop()
        uiView.stopLoading()
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var browser: PickupIdentityBrowser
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
            DispatchQueue.main.async { self.browser.handleStarted(webView.url) }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            DispatchQueue.main.async { self.browser.handleFinished(webView.url, dark: self.dark) }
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
            DispatchQueue.main.async {
                self.browser.handleFailure("网页加载失败，请检查网络后重试")
            }
        }
    }
}
