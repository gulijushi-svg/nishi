// CURSOR-OWNED: academic password login and WKWebView cookie import.
import NishiCore
import SwiftUI
import WebKit

struct AcademicCredentialForm: View {
    @Environment(AppEnvironment.self) private var env
    var onLoggedIn: () -> Void

    @State private var account = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var successMessage: String?
    @State private var showWeb = false

    var body: some View {
        VStack(spacing: 12) {
            TextField("学号", text: $account)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.numberPad)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
            SecureField("教务密码", text: $password)
                .textFieldStyle(.roundedBorder)
                .textContentType(.password)

            Text("需要验证码或密码登录失败时，改用网页登录，泥石会读取教务 Cookie 并验证后导入。")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)

            if let errorMessage {
                NishiBanner(text: errorMessage)
            }
            if let successMessage {
                NishiBanner(text: successMessage, tint: NishiTheme.signalGreen)
            }

            Button {
                Task { await submit() }
            } label: {
                if isLoading {
                    ProgressView().frame(maxWidth: .infinity)
                } else {
                    Text("登录教务并同步成绩").frame(maxWidth: .infinity)
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(isLoading || account.isEmpty || password.isEmpty)

            Button("网页登录并导入 Cookie") {
                showWeb = true
            }
            .buttonStyle(.bordered)
            .frame(maxWidth: .infinity)
        }
        .onAppear {
            if account.isEmpty {
                account = env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? ""
            }
        }
        .sheet(isPresented: $showWeb) {
            AcademicWebLoginView(account: account) {
                successMessage = "教务会话已导入，本学期成绩已更新"
                errorMessage = nil
                onLoggedIn()
            }
            .environment(env)
        }
    }

    private func submit() async {
        isLoading = true
        errorMessage = nil
        successMessage = nil
        defer { isLoading = false }
        do {
            _ = try await NishiSessionActions.loginAcademic(env: env, account: account, password: password)
            successMessage = "教务登录成功，本学期成绩已更新"
            onLoggedIn()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct AcademicWebLoginView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    var account: String = ""
    var onFinished: () -> Void

    @State private var probe = AcademicCookieProbe()
    @State private var gate = ImportGate()
    @State private var isImporting = false
    @State private var importTask: Task<Void, Never>?
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        NavigationStack {
            AcademicWebView(
                probe: probe,
                isDemoMode: env.isDemoMode,
                onFinish: considerAutoImport,
                onError: { text in
                    message = text
                    messageIsError = true
                }
            )
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle("教务网页登录")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") {
                        importTask?.cancel()
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isImporting ? "导入中" : "导入会话") {
                        gate.resetForManualRetry()
                        startImport()
                    }
                    .disabled(isImporting)
                }
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        probe.webView?.reload()
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .accessibilityLabel("重新加载")
                    .disabled(env.isDemoMode)
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(env.isDemoMode ? "离线演示不会打开真实教务站。点「导入会话」会写入演示 Cookie 并拉取演示成绩。" : "在页面中完成登录。进入教务首页后会自动校验并导入 Cookie。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    if let message {
                        Text(message)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(.ultraThinMaterial)
            }
        }
        .onDisappear {
            importTask?.cancel()
        }
    }

    private func considerAutoImport(_ url: URL?) {
        guard !env.isDemoMode, let url else { return }
        guard Self.isTargetAcademicHomeURL(url) else { return }
        let urlKey = url.absoluteString
        guard gate.shouldTriggerAutoImport(for: urlKey) else { return }
        startImport()
    }

    private func startImport() {
        guard !isImporting else { return }
        importTask?.cancel()
        importTask = Task {
            await importSession()
        }
    }

    private func importSession() async {
        guard !isImporting else { return }
        isImporting = true
        defer { isImporting = false }
        let header = env.isDemoMode ? "JSESSIONID=demo-session" : await probe.header()
        guard !Task.isCancelled else { return }
        do {
            _ = try await NishiSessionActions.importAcademicCookie(env: env, header: header, account: account)
            guard !Task.isCancelled else { return }
            message = "已导入教务会话，并更新了本学期成绩"
            messageIsError = false
            onFinished()
            dismiss()
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
            messageIsError = true
        }
    }

    static func isTargetAcademicHomeURL(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https",
              url.host?.lowercased() == "jwgl.zznu.edu.cn" else {
            return false
        }
        let path = url.path.lowercased()
        return path == "/jwglxt/xtgl/index_initmenu.html" || path == "/jwglxt/xtgl/index.html"
    }
}

private final class ImportGate {
    private var attemptedURLs = Set<String>()

    func shouldTriggerAutoImport(for urlString: String) -> Bool {
        attemptedURLs.insert(urlString).inserted
    }

    func resetForManualRetry() {
        attemptedURLs.removeAll()
    }
}

public enum AcademicCookieFilter {
    public static func header(from cookies: [HTTPCookie], now: Date = Date()) -> String {
        cookies.compactMap { cookie in
            if let exp = cookie.expiresDate, exp <= now { return nil }
            let domain = cookie.domain.lowercased()
            let matchesHost = (domain == "jwgl.zznu.edu.cn") || (domain == ".zznu.edu.cn")
            guard matchesHost else { return nil }
            let path = cookie.path
            let matchesPath = (path == "/") || (path == "/jwglxt") || path.hasPrefix("/jwglxt/")
            guard matchesPath else { return nil }
            let name = cookie.name.trimmingCharacters(in: .whitespacesAndNewlines)
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty, !value.isEmpty, value.caseInsensitiveCompare("deleteMe") != .orderedSame else {
                return nil
            }
            return "\(name)=\(value)"
        }
        .joined(separator: "; ")
    }
}

final class AcademicCookieProbe {
    weak var webView: WKWebView?

    func header() async -> String {
        guard let store = webView?.configuration.websiteDataStore.httpCookieStore else { return "" }
        let cookies: [HTTPCookie] = await withCheckedContinuation { continuation in
            store.getAllCookies { continuation.resume(returning: $0) }
        }
        return AcademicCookieFilter.header(from: cookies)
    }
}

private struct AcademicWebView: UIViewRepresentable {
    let probe: AcademicCookieProbe
    let isDemoMode: Bool
    var onFinish: (URL?) -> Void
    var onError: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        probe.webView = webView
        if isDemoMode {
            webView.loadHTMLString(Self.demoHTML, baseURL: nil)
        } else if let url = URL(string: AcademicClient.defaultBaseUrl + "xtgl/login_slogin.html") {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        probe.webView = uiView
        context.coordinator.onFinish = onFinish
        context.coordinator.onError = onError
    }

    private static let demoHTML = """
    <!doctype html>
    <html lang="zh-CN">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body { font-family: -apple-system, sans-serif; background: #f2f2f7; color: #1c1c1e; margin: 0; padding: 32px 20px; }
        .card { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 2px 12px rgba(0,0,0,0.06); }
        h2 { margin: 0 0 8px; font-size: 20px; }
        p { margin: 0; font-size: 14px; color: #6c6c70; line-height: 1.5; }
      </style>
    </head>
    <body>
      <div class="card">
        <h2>离线演示 · 教务网页入口</h2>
        <p>当前处于离线演示模式，不会向真实教务系统发起网络请求。点击右上角「导入会话」即可体验本地成绩导入流程。</p>
      </div>
    </body>
    </html>
    """

    final class Coordinator: NSObject, WKNavigationDelegate {
        var onFinish: (URL?) -> Void = { _ in }
        var onError: (String) -> Void = { _ in }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            let url = webView.url
            DispatchQueue.main.async { self.onFinish(url) }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        private func report(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain, nsError.code == NSURLErrorCancelled { return }
            let text = error.localizedDescription
            DispatchQueue.main.async { self.onError(text) }
        }
    }
}
