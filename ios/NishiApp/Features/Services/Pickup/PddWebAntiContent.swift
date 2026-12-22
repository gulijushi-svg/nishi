import Foundation
import NishiCore
import WebKit

/// PDD anti-content generator backed by a hidden `WKWebView` executing bundled `module_8oxB.js` and `module_fbeZ.js`.
/// Mirrors Android `PddAntiContent.kt` 1:1 with safe cancellation and serialized evaluations.
final class PddWebAntiContent: PddAntiContentProviding, @unchecked Sendable {
    nonisolated static let baseURLString = "https://mdkd.pinduoduo.com/weixin/package"
    nonisolated static let serverTimeURLString = "https://api.pinduoduo.com/api/server/_stm"

    private let session: URLSession
    private let hostBox: PddAntiContentHostBox

    init(bundle: Bundle = .main, session: URLSession = .shared) {
        self.session = session
        self.hostBox = PddAntiContentHostBox(bundlePath: bundle.bundlePath)
    }

    /// Assembles the mini webpack HTML container identical to Android `PddAntiContent.kt`.
    nonisolated static func buildHTML(shimJS: String, fbeZJS: String) throws -> String {
        let trimmedFbeZ = trimFbeZPrefix(fbeZJS)
        let quotedShim = try jsonQuote(shimJS)
        let quotedFbeZ = try jsonQuote(trimmedFbeZ)
        return """
        <html><body><script>
        var registry={};
        function req(key){
          if(registry[key]) return registry[key].exports;
          var mod=registry[key]={i:key,l:false,exports:{}};
          if(key==='8oxB'){ new Function('e','t',\(quotedShim))(mod.exports,mod); }
          else { var make=new Function('return ('+\(quotedFbeZ)+');'); make()(mod,mod.exports,req); }
          mod.l=true; return mod.exports;
        }
        window.__ac=null; window.__acErr=null;
        window.startAnti = function(serverTime){
          window.__ac=null; window.__acErr=null;
          try{ var C=req('fbeZ'); new C({serverTime:String(serverTime)}).messagePackSync()
            .then(function(v){window.__ac=String(v)},
                  function(e){window.__acErr=String(e)}); }catch(e){window.__acErr=String(e)}
        };
        </script></body></html>
        """
    }

    nonisolated static func trimFbeZPrefix(_ raw: String) -> String {
        let trimmed = raw.drop { $0.isWhitespace || $0.isNewline }
        if trimmed.hasPrefix("fbeZ:") {
            return String(trimmed.dropFirst("fbeZ:".count))
        }
        return String(trimmed)
    }

    nonisolated static func jsonQuote(_ value: String) throws -> String {
        let data = try JSONEncoder().encode(value)
        guard let quoted = String(data: data, encoding: .utf8) else {
            throw PlatformError.signFailed(platform: .pdd, detail: "anti-content 脚本编码失败")
        }
        return quoted
    }

    nonisolated static func parsePollResult(_ raw: Any?) -> (value: String?, error: String?) {
        let text = (raw as? String) ?? ""
        guard !text.isEmpty else { return (nil, nil) }
        let parts = text.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)
        let acCandidate = parts.first.map(String.init) ?? ""
        let errCandidate = parts.count > 1 ? String(parts[1]).trimmingCharacters(in: .whitespacesAndNewlines) : ""
        let validAc = (!acCandidate.isEmpty && acCandidate != "null" && acCandidate.count > 50) ? acCandidate : nil
        let validErr = errCandidate.isEmpty ? nil : errCandidate
        return (validAc, validErr)
    }

    func generate() async throws -> String {
        try Task.checkCancellation()
        let serverTime = await fetchServerTime()
        try Task.checkCancellation()
        let host = await hostBox.getHost()
        return try await host.generate(serverTime: serverTime)
    }

    private func fetchServerTime() async -> String {
        guard let url = URL(string: Self.serverTimeURLString) else {
            return String(PickupClock.nowMs())
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 5
        do {
            let (data, _) = try await session.data(for: request)
            if let text = String(data: data, encoding: .utf8),
               let obj = try? PickupJSON.parseObject(text),
               let serverTime = obj.optStr("server_time"),
               !serverTime.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return serverTime
            }
        } catch {
            // Fall back to local timestamp when _stm is unreachable.
        }
        return String(PickupClock.nowMs())
    }
}

private actor PddAntiContentHostBox {
    private let bundlePath: String
    private var host: PddAntiContentHost?

    init(bundlePath: String) {
        self.bundlePath = bundlePath
    }

    func getHost() async -> PddAntiContentHost {
        if let host { return host }
        let path = bundlePath
        let created = await MainActor.run {
            PddAntiContentHost(bundle: Bundle(path: path) ?? .main)
        }
        host = created
        return created
    }
}

@MainActor
private final class PddAntiContentHost: NSObject, WKNavigationDelegate {
    private let bundle: Bundle
    private var webView: WKWebView?
    private var isPageLoaded = false
    private var readyWaiters: [CheckedContinuation<Void, Never>] = []
    private var isGenerating = false
    private var queueWaiters: [CheckedContinuation<Void, Error>] = []

    init(bundle: Bundle) {
        self.bundle = bundle
        super.init()
    }

    func generate(serverTime: String) async throws -> String {
        try await acquireTurn()
        defer { releaseTurn() }

        let deadline = ContinuousClock.now + .seconds(20)
        try ensureWebView()
        await waitForPageReady(timeout: .seconds(5))
        try Task.checkCancellation()

        guard let webView else {
            throw PlatformError.signFailed(platform: .pdd, detail: "WebView 未初始化")
        }

        let quotedServerTime = try PddWebAntiContent.jsonQuote(serverTime)
        _ = try? await webView.evaluateJavaScript("window.startAnti(\(quotedServerTime)); true;")

        let pollDeadline = min(deadline, ContinuousClock.now + .seconds(15))
        while ContinuousClock.now < pollDeadline {
            try Task.checkCancellation()
            let raw = try? await webView.evaluateJavaScript("String(window.__ac)+'|'+(window.__acErr||'')")
            let parsed = PddWebAntiContent.parsePollResult(raw)
            if let value = parsed.value {
                return value
            }
            if let error = parsed.error {
                throw PlatformError.signFailed(platform: .pdd, detail: "anti-content 生成失败: \(error)")
            }
            try await Task.sleep(for: .milliseconds(150))
        }
        throw PlatformError.signFailed(platform: .pdd, detail: "anti-content 生成超时")
    }

    private func ensureWebView() throws {
        if webView != nil { return }
        let shim = try PickupBundleResources.readText(named: "module_8oxB", withExtension: "js", bundle: bundle)
        let fbeZ = try PickupBundleResources.readText(named: "module_fbeZ", withExtension: "js", bundle: bundle)
        let html = try PddWebAntiContent.buildHTML(shimJS: shim, fbeZJS: fbeZ)

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
        wv.navigationDelegate = self
        wv.customUserAgent =
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " +
            "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        isPageLoaded = false
        webView = wv
        wv.loadHTMLString(html, baseURL: URL(string: PddWebAntiContent.baseURLString))
    }

    private func waitForPageReady(timeout: Duration) async {
        if isPageLoaded { return }
        let timeoutTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: timeout)
            self?.finishPageReady()
        }
        await withCheckedContinuation { continuation in
            if isPageLoaded {
                continuation.resume()
            } else {
                readyWaiters.append(continuation)
            }
        }
        timeoutTask.cancel()
    }

    private func finishPageReady() {
        isPageLoaded = true
        let waiters = readyWaiters
        readyWaiters.removeAll()
        for waiter in waiters {
            waiter.resume()
        }
    }

    private func acquireTurn() async throws {
        if !isGenerating {
            isGenerating = true
            return
        }
        try await withCheckedThrowingContinuation { continuation in
            queueWaiters.append(continuation)
        }
    }

    private func releaseTurn() {
        while !queueWaiters.isEmpty {
            let next = queueWaiters.removeFirst()
            next.resume()
            return
        }
        isGenerating = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === self.webView else { return }
        finishPageReady()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard webView === self.webView else { return }
        finishPageReady()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard webView === self.webView else { return }
        finishPageReady()
    }
}
