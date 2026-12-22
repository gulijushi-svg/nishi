import NishiCore
import SwiftUI
import UIKit
import WebKit

/// Modal WebView login / risk-verification sheet for Taobao and PDD (1:1 port of Android `WebViewLoginDialog.kt`).
/// Enforces `PickupPlatform.acceptsLoginUrl(_:)` on every main-frame navigation and captures cookies via
/// `WKWebsiteDataStore.httpCookieStore`.
struct PickupWebLoginSheet: View {
    let platform: PickupPlatform
    let loginUrl: String
    let isFullLogin: Bool
    let presetCookies: [PickupWebCookiePreset]
    let busy: Bool
    let detectPddLogin: @MainActor ([String: String]) -> PickupCredential?
    let onTaobaoPassed: @MainActor (String, StationLease?) -> Void
    let onPddCredential: @MainActor (PickupCredential) -> Void
    let onSwitchToFullTaobao: @MainActor () -> Void
    let onPddManualFinish: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var controller: PickupWebLoginController
    @State private var delivered = false
    @State private var openBrowserError: String?

    init(
        platform: PickupPlatform,
        loginUrl: String,
        isFullLogin: Bool,
        presetCookies: [PickupWebCookiePreset] = [],
        busy: Bool = false,
        stationLease: StationLease? = nil,
        detectPddLogin: @escaping @MainActor ([String: String]) -> PickupCredential?,
        onTaobaoPassed: @escaping @MainActor (String, StationLease?) -> Void,
        onPddCredential: @escaping @MainActor (PickupCredential) -> Void,
        onSwitchToFullTaobao: @escaping @MainActor () -> Void,
        onPddManualFinish: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.platform = platform
        self.loginUrl = loginUrl
        self.isFullLogin = isFullLogin
        self.presetCookies = presetCookies
        self.busy = busy
        self.detectPddLogin = detectPddLogin
        self.onTaobaoPassed = onTaobaoPassed
        self.onPddCredential = onPddCredential
        self.onSwitchToFullTaobao = onSwitchToFullTaobao
        self.onPddManualFinish = onPddManualFinish
        self.onDismiss = onDismiss
        _controller = State(initialValue: PickupWebLoginController(
            platform: platform,
            loginUrl: loginUrl,
            presetCookies: presetCookies,
            stationLease: stationLease
        ))
    }

    private var isURLValid: Bool {
        platform.acceptsLoginUrl(loginUrl)
    }

    private var sheetTitle: String {
        if platform == .taobao && isFullLogin { return "淘宝网页登录" }
        if platform == .pdd && isFullLogin { return "拼多多网页登录" }
        return "\(platform.label)安全验证"
    }

    var body: some View {
        NavigationStack {
            Group {
                if !isURLValid {
                    VStack(spacing: 16) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.largeTitle)
                            .foregroundStyle(NishiTheme.signalOrange)
                        Text("无法打开登录页")
                            .font(.headline)
                        Text("登录地址无效，请关闭后重新登录。")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                        Button("关闭", action: onDismiss)
                            .buttonStyle(.borderedProminent)
                    }
                    .padding(24)
                } else {
                    VStack(spacing: 0) {
                        helperStrip
                        if let err = openBrowserError ?? controller.error {
                            NishiBanner(text: err, tint: NishiTheme.signalRed)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                        }
                        PickupWebLoginRepresentable(controller: controller)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
            }
            .navigationTitle(sheetTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭", action: onDismiss)
                }
                if isURLValid {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button {
                            controller.reload()
                        } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                        .accessibilityLabel("刷新登录页")
                    }
                }
            }
        }
        .task(id: loginUrl) {
            guard isURLValid else { return }
            while !Task.isCancelled && !delivered {
                try? await Task.sleep(for: .milliseconds(1200))
                guard !Task.isCancelled, !delivered, controller.ready else { continue }
                let (header, values) = await controller.readCookies()
                if platform == .pdd {
                    if let cred = detectPddLogin(values) {
                        delivered = true
                        onPddCredential(cred)
                        return
                    }
                } else if platform == .taobao {
                    let unb = values["unb"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    let cookie2 = values["cookie2"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    if !unb.isEmpty && !cookie2.isEmpty &&
                        (isFullLogin || unb != controller.initialUser || controller.leftVerification) {
                        delivered = true
                        onTaobaoPassed(header, controller.stationLease)
                        return
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.webLogin.\(platform.rawValue.lowercased())")
    }

    @ViewBuilder
    private var helperStrip: some View {
        VStack(alignment: .leading, spacing: 6) {
            if platform == .taobao && isFullLogin {
                Text("请核对收件账号。登录完成后会自动返回泥石。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            } else if platform == .taobao && !isFullLogin {
                HStack {
                    Text("完成验证后将自动返回泥石。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    Spacer()
                    Button("改用淘宝网页登录", action: onSwitchToFullTaobao)
                        .font(.caption.weight(.semibold))
                }
            } else if platform == .pdd && !isFullLogin {
                HStack(spacing: 12) {
                    Button("浏览器打开") {
                        if let url = URL(string: loginUrl) {
                            UIApplication.shared.open(url) { ok in
                                if !ok { openBrowserError = "无法打开系统浏览器" }
                            }
                        }
                    }
                    .font(.caption.weight(.semibold))
                    Spacer()
                    Button("已完成验证，继续登录", action: onPddManualFinish)
                        .font(.caption.weight(.semibold))
                        .disabled(busy)
                }
            } else if platform == .pdd && isFullLogin {
                Text("登录拼多多账号后会自动识别凭据并返回泥石。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(NishiTheme.secondarySurface)
    }
}

@MainActor
@Observable
final class PickupWebLoginController {
    let platform: PickupPlatform
    let loginUrl: String
    let presetCookies: [PickupWebCookiePreset]
    let stationLease: StationLease?
    let dataStore: WKWebsiteDataStore

    private(set) var ready = false
    private(set) var leftVerification = false
    private(set) var initialUser: String?
    private(set) var error: String?
    @ObservationIgnored weak var webView: WKWebView?

    init(
        platform: PickupPlatform,
        loginUrl: String,
        presetCookies: [PickupWebCookiePreset],
        stationLease: StationLease?
    ) {
        self.platform = platform
        self.loginUrl = loginUrl
        self.presetCookies = presetCookies
        self.stationLease = stationLease
        self.dataStore = .nonPersistent()
    }

    func startLoading(in webView: WKWebView) {
        self.webView = webView
        guard let url = URL(string: loginUrl), platform.acceptsLoginUrl(url) else {
            error = "登录地址无效"
            return
        }
        Task { @MainActor [weak self, weak webView] in
            guard let self, let webView else { return }
            await self.seedPresetCookies()
            let (_, values) = await self.readCookies()
            self.initialUser = values["unb"]
            webView.load(URLRequest(url: url))
        }
    }

    func reload() {
        error = nil
        if let current = webView?.url, platform.acceptsLoginUrl(current) {
            webView?.reload()
        } else if let url = URL(string: loginUrl), platform.acceptsLoginUrl(url) {
            webView?.load(URLRequest(url: url))
        }
    }

    func handleStarted(url: URL?) {
        ready = false
        error = nil
        if let raw = url?.absoluteString, !raw.isEmpty, raw != "about:blank", !platform.acceptsLoginUrl(raw) {
            webView?.stopLoading()
            error = "已阻止跳转到非平台登录页"
        }
    }

    func handleFinished(url: URL?) {
        guard error == nil, let url, platform.acceptsLoginUrl(url) else { return }
        let host = url.host?.lowercased() ?? ""
        leftVerification = host != "login.m.taobao.com" && !url.path.contains("/iv/")
        ready = true
    }

    func handleError(_ message: String) {
        ready = false
        error = message
    }

    func readCookies() async -> (header: String, values: [String: String]) {
        let all = await dataStore.httpCookieStore.allCookies()
        let matching = all.filter { cookie in
            let domain = cookie.domain.lowercased()
            switch platform {
            case .taobao:
                return domain.hasSuffix("taobao.com")
            case .pdd:
                return domain.hasSuffix("yangkeduo.com") || domain.hasSuffix("pinduoduo.com") || domain.hasSuffix("pinduoduo.net")
            case .sf:
                return false
            }
        }
        var map: [String: String] = [:]
        for cookie in matching {
            map[cookie.name] = cookie.value
        }
        let header = map.keys.sorted().compactMap { k in map[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
        return (header, map)
    }

    private func seedPresetCookies() async {
        for preset in presetCookies {
            guard platform.acceptsLoginUrl(preset.origin),
                  let originURL = URL(string: preset.origin) else { continue }
            let cookies = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": preset.cookie], for: originURL)
            for cookie in cookies {
                await dataStore.httpCookieStore.setCookie(cookie)
            }
        }
    }
}

private struct PickupWebLoginRepresentable: UIViewRepresentable {
    let controller: PickupWebLoginController

    func makeCoordinator() -> Coordinator {
        Coordinator(controller: controller)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = controller.dataStore
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent =
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " +
            "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        controller.startLoading(in: webView)
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.stopLoading()
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let controller: PickupWebLoginController

        init(controller: PickupWebLoginController) {
            self.controller = controller
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            let raw = navigationAction.request.url?.absoluteString ?? ""
            let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
            if raw.isEmpty || raw == "about:blank" {
                decisionHandler(.allow)
                return
            }
            if isMainFrame {
                decisionHandler(controller.platform.acceptsLoginUrl(raw) ? .allow : .cancel)
                return
            }
            let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
            decisionHandler((scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob") ? .allow : .cancel)
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            controller.handleStarted(url: webView.url)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            controller.handleFinished(url: webView.url)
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
            if let url = navigationAction.request.url, controller.platform.acceptsLoginUrl(url) {
                webView.load(navigationAction.request)
            }
            return nil
        }

        private func report(_ error: Error) {
            let ns = error as NSError
            if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
            controller.handleError("页面加载失败，请检查网络后刷新")
        }
    }
}
