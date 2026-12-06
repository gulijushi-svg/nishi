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

            Text("需要验证码或密码登录失败时，改用网页登录，泥石会读取教务 Cookie 并调用 seedSessionCookie。")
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
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        NavigationStack {
            AcademicWebView(probe: probe, onFinish: considerAutoImport, onError: { text in
                message = text
                messageIsError = true
            })
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle("教务网页登录")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isImporting ? "导入中" : "导入会话") {
                        Task { await importSession() }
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
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(env.isDemoMode ? "离线演示不会打开真实教务站。点「导入会话」会写入演示 Cookie 并拉取演示成绩。" : "在页面中完成登录。进入教务首页后会自动提取 Cookie。")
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
    }

    private func considerAutoImport(_ url: URL?) {
        guard let url else { return }
        let absolute = url.absoluteString
        guard absolute.contains("index_initMenu") || absolute.contains("xtgl/index") else { return }
        guard !gate.started else { return }
        gate.started = true
        Task { await importSession() }
    }

    private func importSession() async {
        guard !isImporting else { return }
        isImporting = true
        defer { isImporting = false }
        let header = await probe.header()
        do {
            _ = try await NishiSessionActions.importAcademicCookie(env: env, header: header, account: account)
            message = "已导入教务会话，并更新了本学期成绩"
            messageIsError = false
            onFinished()
            dismiss()
        } catch {
            gate.started = false
            message = error.localizedDescription
            messageIsError = true
        }
    }
}

private final class ImportGate {
    var started = false
}

final class AcademicCookieProbe {
    weak var webView: WKWebView?

    func header() async -> String {
        guard let store = webView?.configuration.websiteDataStore.httpCookieStore else { return "" }
        let cookies: [HTTPCookie] = await withCheckedContinuation { continuation in
            store.getAllCookies { continuation.resume(returning: $0) }
        }
        return cookies.compactMap { cookie in
            let domain = cookie.domain.lowercased()
            guard domain == "jwgl.zznu.edu.cn" || domain == "zznu.edu.cn" || domain.hasSuffix(".zznu.edu.cn") else { return nil }
            let name = cookie.name.trimmingCharacters(in: .whitespacesAndNewlines)
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty, !value.isEmpty else { return nil }
            return "\(name)=\(value)"
        }
        .joined(separator: "; ")
    }
}

private struct AcademicWebView: UIViewRepresentable {
    let probe: AcademicCookieProbe
    var onFinish: (URL?) -> Void
    var onError: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        probe.webView = webView
        if let url = URL(string: AcademicClient.defaultBaseUrl + "xtgl/login_slogin.html") {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        probe.webView = uiView
        context.coordinator.onFinish = onFinish
        context.coordinator.onError = onError
    }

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
