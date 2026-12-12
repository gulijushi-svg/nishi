import NishiCore
import SwiftUI
import WebKit

/// 仅承载 `https://*.pocketuni.net` 可信 H5 页面的内置浏览器。
/// 任何第三方域名或非主文档 iframe 均无法读取 PU 口袋会话桥接；外链自动转交系统浏览器。
struct PocketWebPageView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let title: String
    let url: String

    var body: some View {
        let trusted = PocketLinks.isTrustedWebUrl(url)
        Group {
            if trusted {
                let session = env.pocketService.webSession()
                PocketWebRepresentable(
                    url: env.isDemoMode ? nil : pocketClassWebUrl(url, token: session.token, sid: session.sid),
                    session: session,
                    onClose: { dismiss() },
                    onOpenExternal: { target in openURL(target) }
                )
            } else {
                VStack(spacing: 16) {
                    NishiEmptyState(
                        systemName: "safari",
                        title: "外部网页链接",
                        message: "为了保护 PU 口袋登录态，仅在应用内打开 pocketuni.net 官方页面。"
                    )
                    if let target = URL(string: url),
                       let scheme = target.scheme?.lowercased(),
                       scheme == "http" || scheme == "https" {
                        Button("在 Safari 中打开") { openURL(target) }
                            .buttonStyle(.borderedProminent)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .background(NishiTheme.canvasBackground)
    }
}

private struct PocketWebRepresentable: UIViewRepresentable {
    var url: String?
    var session: PocketWebSession
    var onClose: () -> Void
    var onOpenExternal: (URL) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onClose: onClose, onOpenExternal: onOpenExternal)
    }

    func makeUIView(context: Context) -> WKWebView {
        guard let url else {
            let web = WKWebView(frame: .zero)
            web.loadHTMLString("""
                <!doctype html>
                <html lang="zh-CN">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <meta name="color-scheme" content="light dark">
                <body style="font: -apple-system-body; padding: 16px">
                <h2>PU 口袋 · 离线演示</h2>
                <p>演示模式不会连接 PU 网站。请退出演示模式并登录后查看此页面。</p>
                </body></html>
                """, baseURL: nil)
            return web
        }

        let configuration = WKWebViewConfiguration()
        // 仅向主文档注入，并在 JS 内再做一次 https + *.pocketuni.net 域名校验。
        let script = WKUserScript(
            source: pocketAndroidBridge(session),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        configuration.userContentController.addUserScript(script)
        configuration.userContentController.add(context.coordinator, name: "closeWeb")
        configuration.applicationNameForUserAgent = "puapp/7.1.39"
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        context.coordinator.web = web
        if PocketLinks.isTrustedWebUrl(url), let target = URL(string: url) {
            web.load(URLRequest(url: target))
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.onClose = onClose
        context.coordinator.onOpenExternal = onOpenExternal
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.navigationDelegate = nil
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "closeWeb")
        uiView.configuration.userContentController.removeAllUserScripts()
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var onClose: () -> Void
        var onOpenExternal: (URL) -> Void
        weak var web: WKWebView?

        init(onClose: @escaping () -> Void, onOpenExternal: @escaping (URL) -> Void) {
            self.onClose = onClose
            self.onOpenExternal = onOpenExternal
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "closeWeb" { onClose() }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let target = navigationAction.request.url else {
                decisionHandler(.cancel)
                return
            }
            if PocketLinks.isTrustedWebUrl(target.absoluteString) {
                decisionHandler(.allow)
                return
            }
            let scheme = target.scheme?.lowercased() ?? ""
            if (scheme == "http" || scheme == "https"), navigationAction.targetFrame?.isMainFrame != false {
                onOpenExternal(target)
            }
            decisionHandler(.cancel)
        }
    }
}

private func pocketAndroidBridge(_ session: PocketWebSession) -> String {
    func js(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [value]),
              let raw = String(data: data, encoding: .utf8),
              raw.count >= 2 else {
            return "\"\""
        }
        // JSONSerialization 输出合法 JSON 数组 ["..."]，剥掉外层方括号并转义行分隔符确保 JS 安全。
        let inner = String(raw.dropFirst().dropLast())
        return inner
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
    return """
    (function() {
      var host = (window.location && window.location.hostname || "").toLowerCase();
      var proto = (window.location && window.location.protocol || "").toLowerCase();
      if (proto !== "https:" || (host !== "pocketuni.net" && !host.endsWith(".pocketuni.net"))) {
        return;
      }
      window.Android = {
        getNewToken: function() { return \(js(session.token)); },
        getSid: function() { return \(js(session.sid)); },
        getNewUid: function() { return \(js(session.uid)); },
        getUid: function() { return \(js(session.uid)); },
        getToken: function() { return \(js(session.oauthToken)); },
        getSecretToken: function() { return \(js(session.oauthSecret)); },
        getPuVersion: function() { return "7.1.39"; },
        getPuVersionCode: function() { return "7139"; },
        getOSVersion: function() { return "iOS"; },
        closeWeb: function() { window.webkit.messageHandlers.closeWeb.postMessage(""); }
      };
    })();
    """
}
