import NishiCore
import SwiftUI
import WebKit

struct PocketWebPageView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let title: String
    let url: String

    var body: some View {
        let session = env.pocketService.webSession()
        PocketWebRepresentable(
            url: pocketClassWebUrl(url, token: session.token, sid: session.sid),
            session: session,
            onClose: { dismiss() }
        )
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .background(NishiTheme.canvasBackground)
        .ignoresSafeArea(edges: .bottom)
    }
}

private struct PocketWebRepresentable: UIViewRepresentable {
    var url: String
    var session: PocketWebSession
    var onClose: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onClose: onClose)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        let script = WKUserScript(
            source: pocketAndroidBridge(session),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
        configuration.userContentController.addUserScript(script)
        configuration.userContentController.add(context.coordinator, name: "closeWeb")
        configuration.applicationNameForUserAgent = "puapp/7.1.39"
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.allowsBackForwardNavigationGestures = true
        context.coordinator.web = web
        if let target = URL(string: url) {
            web.load(URLRequest(url: target))
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "closeWeb")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        var onClose: () -> Void
        weak var web: WKWebView?

        init(onClose: @escaping () -> Void) {
            self.onClose = onClose
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "closeWeb" { onClose() }
        }
    }
}

private func pocketAndroidBridge(_ session: PocketWebSession) -> String {
    func js(_ value: String) -> String {
        let escaped = value
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "")
        return "\"\(escaped)\""
    }
    return """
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
    """
}
