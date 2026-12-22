import NishiCore
import SwiftUI
import WebKit

/// Modal GeeTest v4 captcha sheet for SF SMS verification (1:1 port of Android `CaptchaActivity.kt`).
/// Loads bundled `sf_geetest.html` verbatim and bridges `window.AndroidCaptcha.postMessage` via `WKScriptMessageHandler`.
struct PickupCaptchaSheet: View {
    let onResult: @MainActor (String) -> Void
    let onCancel: @MainActor () -> Void

    @State private var loadError: String?
    @State private var delivered = false

    nonisolated static let originURL = URL(string: "https://appassets.androidplatform.net/assets/sf_geetest.html")!
    nonisolated static let bridgeName = "AndroidCaptcha"
    nonisolated static let bridgeShimScript = """
    (function(){
      window.AndroidCaptcha = {
        postMessage: function(data) {
          if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.AndroidCaptcha) {
            window.webkit.messageHandlers.AndroidCaptcha.postMessage(String(data));
          }
        }
      };
    })();
    """

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                VStack(spacing: 4) {
                    Text("完成验证后将自动向该手机号发送短信验证码")
                        .font(.footnote)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 10)

                if let loadError {
                    VStack(spacing: 12) {
                        Text(loadError)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.signalRed)
                            .multilineTextAlignment(.center)
                        Button("关闭") {
                            finishCancel()
                        }
                        .buttonStyle(.borderedProminent)
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    PickupCaptchaWebView(
                        onMessage: { payload in
                            guard !delivered else { return }
                            delivered = true
                            onResult(payload)
                        },
                        onLoadFailure: { message in
                            loadError = message
                        }
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(Color(uiColor: .systemBackground))
            .navigationTitle("安全验证")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        finishCancel()
                    }
                }
            }
        }
        .interactiveDismissDisabled(false)
        .onDisappear {
            if !delivered {
                onCancel()
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.sf.captcha")
    }

    private func finishCancel() {
        guard !delivered else { return }
        delivered = true
        onCancel()
    }
}

private struct PickupCaptchaWebView: UIViewRepresentable {
    let onMessage: @MainActor (String) -> Void
    let onLoadFailure: @MainActor (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onMessage: onMessage, onLoadFailure: onLoadFailure)
    }

    func makeUIView(context: Context) -> WKWebView {
        let controller = WKUserContentController()
        controller.addUserScript(WKUserScript(
            source: PickupCaptchaSheet.bridgeShimScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        controller.add(context.coordinator, name: PickupCaptchaSheet.bridgeName)

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController = controller
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .white
        webView.scrollView.backgroundColor = .white
        context.coordinator.webView = webView

        do {
            let html = try PickupBundleResources.readText(named: "sf_geetest", withExtension: "html")
            webView.loadHTMLString(html, baseURL: PickupCaptchaSheet.originURL)
        } catch {
            Task { @MainActor in
                onLoadFailure("无法加载安全验证资源，请稍后重试")
            }
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.closed = true
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: PickupCaptchaSheet.bridgeName)
        uiView.navigationDelegate = nil
        uiView.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        let onMessage: @MainActor (String) -> Void
        let onLoadFailure: @MainActor (String) -> Void
        weak var webView: WKWebView?
        var closed = false

        init(onMessage: @escaping @MainActor (String) -> Void, onLoadFailure: @escaping @MainActor (String) -> Void) {
            self.onMessage = onMessage
            self.onLoadFailure = onLoadFailure
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard !closed,
                  message.name == PickupCaptchaSheet.bridgeName,
                  message.frameInfo.isMainFrame else {
                return
            }
            let currentURL = webView?.url?.absoluteString ?? PickupCaptchaSheet.originURL.absoluteString
            guard PickupPlatform.sf.acceptsLoginUrl(currentURL) else { return }
            guard let payload = message.body as? String,
                  (1...16_384).contains(payload.count) else {
                return
            }
            onMessage(payload)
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
                decisionHandler(PickupPlatform.sf.acceptsLoginUrl(raw) ? .allow : .cancel)
                return
            }
            let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
            decisionHandler((scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob") ? .allow : .cancel)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            let ns = error as NSError
            if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
            onLoadFailure("安全验证页面加载失败，请检查网络后重试")
        }
    }
}
