import NishiCore
import SwiftUI
import UIKit
import WebKit

/// 仅承载 `https://*.pocketuni.net` 可信 H5 页面的内置浏览器。
/// 任何第三方域名或非主文档 iframe 均无法读取 PU 口袋会话桥接；外链自动转交系统浏览器。
struct PocketWebPageView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var browser = PocketWebControls()
    @State private var downloadedFile: PocketDownloadedFile?
    @State private var showDownloadError = false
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
                    controls: browser,
                    onClose: { dismiss() },
                    onLogout: {
                        if !session.token.isEmpty, env.pocketService.webSession().token == session.token {
                            env.pocketService.logout()
                            PocketSiteData.removeLegacy()
                        }
                        dismiss()
                    },
                    onOpenExternal: { target in openURL(target) },
                    onDownload: { downloadedFile = $0 },
                    onDownloadError: { showDownloadError = true }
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
        .navigationBarBackButtonHidden()
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    if let web = browser.webView, web.canGoBack {
                        web.goBack()
                    } else {
                        dismiss()
                    }
                } label: {
                    Label("返回", systemImage: "chevron.backward")
                }
            }
            if trusted {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { browser.webView?.reload() } label: {
                        Label("刷新", systemImage: "arrow.clockwise")
                    }
                    Button { dismiss() } label: {
                        Label("关闭", systemImage: "xmark")
                    }
                }
            }
        }
        .sheet(item: $downloadedFile) { PocketFileShare(file: $0) }
        .alert("文件下载失败", isPresented: $showDownloadError) {
            Button("好", role: .cancel) {}
        }
        .background(NishiTheme.canvasBackground)
    }
}

private final class PocketWebControls {
    weak var webView: WKWebView?
}

private final class PocketDownloadedFile: Identifiable {
    let url: URL

    init(filename: String) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let name = filename.replacingOccurrences(of: "\\", with: "/").components(separatedBy: "/").last ?? ""
        let safeName = name.isEmpty || name == "." || name == ".." ? "PU-附件" : name
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        url = directory.appendingPathComponent(safeName, isDirectory: false)
    }

    deinit { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

private struct PocketFileShare: UIViewControllerRepresentable {
    let file: PocketDownloadedFile

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [file.url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

private struct PocketWebRepresentable: UIViewRepresentable {
    var url: String?
    var session: PocketWebSession
    var controls: PocketWebControls
    var onClose: () -> Void
    var onLogout: () -> Void
    var onOpenExternal: (URL) -> Void
    var onDownload: (PocketDownloadedFile) -> Void
    var onDownloadError: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(page: self)
    }

    func makeUIView(context: Context) -> WKWebView {
        guard let url else {
            let web = WKWebView(frame: .zero)
            web.clipsToBounds = true
            web.scrollView.clipsToBounds = true
            controls.webView = web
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
        configuration.websiteDataStore = .nonPersistent()
        // The bridge and native navigation share the same small host list.
        let script = WKUserScript(
            source: pocketAndroidBridge(session),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        configuration.userContentController.addUserScript(script)
        configuration.userContentController.add(context.coordinator, name: "pocketNative")
        configuration.applicationNameForUserAgent = "puapp/7.1.39"
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.clipsToBounds = true
        web.scrollView.clipsToBounds = true
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        controls.webView = web
        if PocketLinks.isTrustedWebUrl(url), let target = URL(string: url) {
            web.load(URLRequest(url: target))
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        context.coordinator.page = self
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "pocketNative")
        uiView.configuration.userContentController.removeAllUserScripts()
        coordinator.cancelDownloads()
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        private struct Download {
            let task: WKDownload
            let filename: String?
            var file: PocketDownloadedFile?
        }

        var page: PocketWebRepresentable
        private var downloads: [ObjectIdentifier: Download] = [:]
        private var active = true

        init(page: PocketWebRepresentable) {
            self.page = page
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard active, message.name == "pocketNative", isTrusted(message.frameInfo),
                  let body = message.body as? [String: Any] else { return }
            switch body["action"] as? String {
            case "closeWeb":
                page.onClose()
            case "jsLogout":
                page.onLogout()
            case "downloadFile":
                guard let raw = (body["url"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                      !raw.isEmpty,
                      let base = message.frameInfo.request.url,
                      let url = URL(string: raw, relativeTo: base)?.absoluteURL,
                      isDownloadURL(url),
                      let web = message.webView else {
                    page.onDownloadError()
                    return
                }
                let filename = body["filename"] as? String
                web.startDownload(using: URLRequest(url: url)) { [weak self] download in
                    guard let self, self.active else {
                        download.cancel { _ in }
                        return
                    }
                    self.track(download, filename: filename)
                }
            default:
                break
            }
        }

        private func isTrusted(_ frame: WKFrameInfo) -> Bool {
            frame.isMainFrame && frame.securityOrigin.protocol == "https"
                && [0, 443].contains(frame.securityOrigin.port)
                && PocketLinks.isTrustedWebUrl("https://\(frame.securityOrigin.host)")
        }

        private func isDownloadURL(_ url: URL) -> Bool {
            if url.scheme == "blob" {
                return PocketLinks.isTrustedWebUrl(String(url.absoluteString.dropFirst("blob:".count)))
            }
            return url.scheme?.lowercased() == "https" && url.host != nil && url.user == nil && url.password == nil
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
            if navigationAction.shouldPerformDownload, navigationAction.targetFrame?.isMainFrame != false,
               isTrusted(navigationAction.sourceFrame), isDownloadURL(target) {
                decisionHandler(.download)
                return
            }
            if PocketLinks.isTrustedWebUrl(target.absoluteString) {
                decisionHandler(.allow)
                return
            }
            let scheme = target.scheme?.lowercased() ?? ""
            if (scheme == "http" || scheme == "https"), navigationAction.targetFrame?.isMainFrame != false,
               navigationAction.sourceFrame.isMainFrame {
                page.onOpenExternal(target)
            }
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            guard navigationResponse.isForMainFrame else {
                decisionHandler(.allow)
                return
            }
            guard let target = navigationResponse.response.url,
                  PocketLinks.isTrustedWebUrl(target.absoluteString) else {
                decisionHandler(.cancel)
                if let target = navigationResponse.response.url, ["http", "https"].contains(target.scheme?.lowercased() ?? "") {
                    page.onOpenExternal(target)
                }
                return
            }
            let contentDisposition = (navigationResponse.response as? HTTPURLResponse)?
                .value(forHTTPHeaderField: "Content-Disposition")
            let disposition = contentDisposition?.split(separator: ";").first?
                .trimmingCharacters(in: .whitespaces).lowercased()
            if disposition == "attachment" || !navigationResponse.canShowMIMEType {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
        }

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            track(download)
        }

        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
            track(download)
        }

        func webView(
            _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if navigationAction.targetFrame == nil, isTrusted(navigationAction.sourceFrame),
               PocketLinks.isTrustedWebUrl(navigationAction.request.url?.absoluteString) {
                webView.load(navigationAction.request)
            }
            return nil
        }

        private func track(_ task: WKDownload, filename: String? = nil) {
            downloads[ObjectIdentifier(task)] = Download(task: task, filename: filename)
            task.delegate = self
        }

        func cancelDownloads() {
            active = false
            for download in downloads.values {
                download.task.delegate = nil
                download.task.cancel { _ in }
            }
            downloads.removeAll()
        }

        func download(
            _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
            completionHandler: @escaping (URL?) -> Void
        ) {
            let id = ObjectIdentifier(download)
            guard var pending = downloads[id] else {
                completionHandler(nil)
                return
            }
            if let response = response as? HTTPURLResponse, !(200..<300).contains(response.statusCode) {
                downloads.removeValue(forKey: id)
                completionHandler(nil)
                page.onDownloadError()
                return
            }
            do {
                let name = pending.filename.flatMap { $0.isEmpty ? nil : $0 } ?? suggestedFilename
                let file = try PocketDownloadedFile(filename: name)
                pending.file = file
                downloads[id] = pending
                completionHandler(file.url)
            } catch {
                downloads.removeValue(forKey: id)
                completionHandler(nil)
                page.onDownloadError()
            }
        }

        func download(
            _ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest, decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void
        ) {
            decisionHandler(request.url.map(isDownloadURL) == true ? .allow : .cancel)
        }

        func downloadDidFinish(_ download: WKDownload) {
            if let file = downloads.removeValue(forKey: ObjectIdentifier(download))?.file {
                page.onDownload(file)
            }
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            if downloads.removeValue(forKey: ObjectIdentifier(download)) != nil { page.onDownloadError() }
        }

        func webView(
            _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
        ) {
            guard let presenter = dialogPresenter(webView, frame: frame) else { completionHandler(); return }
            let alert = UIAlertController(title: "网页提示", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
            presenter.present(alert, animated: true)
        }

        func webView(
            _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
        ) {
            guard let presenter = dialogPresenter(webView, frame: frame) else { completionHandler(false); return }
            let alert = UIAlertController(title: "网页提示", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in completionHandler(true) })
            presenter.present(alert, animated: true)
        }

        func webView(
            _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
            initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void
        ) {
            guard let presenter = dialogPresenter(webView, frame: frame) else { completionHandler(nil); return }
            let alert = UIAlertController(title: "网页输入", message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
            alert.addAction(UIAlertAction(title: "确定", style: .default) { [weak alert] _ in
                completionHandler(alert?.textFields?.first?.text)
            })
            presenter.present(alert, animated: true)
        }

        private func dialogPresenter(_ webView: WKWebView, frame: WKFrameInfo) -> UIViewController? {
            guard isTrusted(frame), var presenter = webView.window?.rootViewController else { return nil }
            while let presented = presenter.presentedViewController, !presented.isBeingDismissed {
                presenter = presented
            }
            return presenter is UIAlertController ? nil : presenter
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
      host = host.replace(/\\.+$/, "");
      if (proto !== "https:" || window.location.port || ![\(PocketLinks.webHosts.map(js).joined(separator: ","))].includes(host)) {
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
        closeWeb: function() { window.webkit.messageHandlers.pocketNative.postMessage({ action: "closeWeb" }); },
        jsLogout: function() { window.webkit.messageHandlers.pocketNative.postMessage({ action: "jsLogout" }); },
        downloadFile: function(url, filename) {
          window.webkit.messageHandlers.pocketNative.postMessage({
            action: "downloadFile", url: String(url || ""), filename: String(filename || "")
          });
        }
      };
    })();
    """
}

@MainActor
enum PocketSiteData {
    static func removeLegacy() {
        let store = WKWebsiteDataStore.default()
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        store.fetchDataRecords(ofTypes: types) { records in
            let owned = records.filter {
                let host = $0.displayName.lowercased()
                return host == "pocketuni.net" || host.hasSuffix(".pocketuni.net")
            }
            if !owned.isEmpty { store.removeData(ofTypes: types, for: owned) {} }
        }
    }
}
