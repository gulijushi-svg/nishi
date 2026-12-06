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

            Text("需要验证码或密码登录失败时，改用网页登录，泥石会在页面内直接同步教务课表、学籍与历年成绩。")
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
                    Text("登录教务并同步课表与成绩").frame(maxWidth: .infinity)
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(isLoading || account.isEmpty || password.isEmpty)

            Button("网页登录并导入课表与成绩") {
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
                successMessage = "教务课表、学籍与成绩已导入"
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
            successMessage = "教务登录成功，课表、学籍与成绩已更新"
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
                    Button(isImporting ? "导入中" : "导入数据") {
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
                    Text(env.isDemoMode ? "离线演示不会打开真实教务站。点「导入数据」会写入演示课表与成绩。" : "在页面中完成登录。进入教务首页后会自动同步课表、学籍与历年成绩；也可随时点右上角「导入数据」。")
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
        let webBundle = env.isDemoMode ? nil : await probe.fetchInPageBundle(preferredTerm: env.settings.currentTerm)
        guard !Task.isCancelled else { return }
        do {
            _ = try await NishiSessionActions.importAcademicSession(
                env: env,
                header: header,
                webBundle: webBundle,
                account: account
            )
            guard !Task.isCancelled else { return }
            message = "已导入教务课表、学籍与成绩"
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
        let rawPath = url.path.split(separator: ";", maxSplits: 1).first.map(String.init) ?? url.path
        let path = rawPath.lowercased()
        return path == "/jwglxt/xtgl/index_initmenu.html"
            || path == "/jwglxt/xtgl/index.html"
            || path == "/jwglxt/xtgl/dl_loginforward.html"
    }
}

struct AcademicWebInPageBundle: Decodable, Sendable {
    var xnm: String = ""
    var xqm: String = ""
    var scheduleBody: String = ""
    var studentBody: String = ""
    var allGradesBody: String = ""
    var termGradesBody: String = ""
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
        let valid: [(index: Int, pathLen: Int, name: String, value: String)] = cookies.enumerated().compactMap { idx, cookie in
            if let exp = cookie.expiresDate, exp <= now { return nil }
            let domain = cookie.domain.lowercased()
            let matchesHost = (domain == "jwgl.zznu.edu.cn")
                || (domain == ".jwgl.zznu.edu.cn")
                || (domain == ".zznu.edu.cn")
            guard matchesHost else { return nil }
            let path = cookie.path
            let matchesPath = (path == "/") || (path == "/jwglxt") || path.hasPrefix("/jwglxt/")
            guard matchesPath else { return nil }
            let name = cookie.name.trimmingCharacters(in: .whitespacesAndNewlines)
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty, !value.isEmpty, value.caseInsensitiveCompare("deleteMe") != .orderedSame else {
                return nil
            }
            return (idx, path.count, name, value)
        }
        let prioritized = valid.sorted { lhs, rhs in
            if lhs.pathLen != rhs.pathLen { return lhs.pathLen > rhs.pathLen }
            return lhs.index < rhs.index
        }
        var seen = Set<String>()
        return prioritized.compactMap { item in
            guard seen.insert(item.name).inserted else { return nil }
            return "\(item.name)=\(item.value)"
        }
        .joined(separator: "; ")
    }
}

@MainActor
final class AcademicCookieProbe {
    weak var webView: WKWebView?

    func header() async -> String {
        guard let store = webView?.configuration.websiteDataStore.httpCookieStore else { return "" }
        let cookies: [HTTPCookie] = await withCheckedContinuation { continuation in
            store.getAllCookies { continuation.resume(returning: $0) }
        }
        return AcademicCookieFilter.header(from: cookies)
    }

    func fetchInPageBundle(preferredTerm: TermSpec) async -> AcademicWebInPageBundle? {
        guard let webView,
              let url = webView.url,
              url.scheme?.lowercased() == "https",
              url.host?.lowercased() == "jwgl.zznu.edu.cn" else {
            return nil
        }
        let cleanPath = (url.path.split(separator: ";", maxSplits: 1).first.map(String.init) ?? url.path).lowercased()
        guard cleanPath.hasPrefix("/jwglxt/"), !cleanPath.contains("login_slogin") else {
            return nil
        }
        let defaultXqm: String
        switch preferredTerm.term {
        case 2: defaultXqm = "12"
        case 3: defaultXqm = "16"
        default: defaultXqm = "3"
        }
        guard let result = try? await webView.callAsyncJavaScript(
            Self.inPageImportJS,
            arguments: ["defaultXnm": String(preferredTerm.xnm), "defaultXqm": defaultXqm],
            in: nil,
            contentWorld: .page
        ) as? String,
              let data = result.data(using: .utf8),
              let bundle = try? JSONDecoder().decode(AcademicWebInPageBundle.self, from: data) else {
            return nil
        }
        return bundle
    }

    private static let inPageImportJS = """
    const looksLikeLogin = (txt) => {
      if (!txt) return false;
      return (txt.indexOf('login_slogin') >= 0 && txt.indexOf('csrftoken') >= 0)
        || txt.indexOf('<h5>用户登录</h5>') >= 0
        || txt.indexOf('统一身份认证平台') >= 0;
    };
    const xhrGet = async (url) => {
      try {
        const r = await fetch(url, { credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
        if (!r.ok) return '';
        const t = await r.text();
        return looksLikeLogin(t) ? '' : t;
      } catch (_) { return ''; }
    };
    const xhrPost = async (url, body) => {
      try {
        const r = await fetch(url, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
          },
          body
        });
        if (!r.ok) return '';
        const t = await r.text();
        return looksLikeLogin(t) ? '' : t;
      } catch (_) { return ''; }
    };

    let xnm = String(defaultXnm || '');
    let xqm = String(defaultXqm || '3');
    try {
      const idxHtml = await xhrGet('/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default');
      if (idxHtml) {
        const doc = new DOMParser().parseFromString(idxHtml, 'text/html');
        const pick = (id) => {
          const sel = doc.getElementById(id);
          if (!sel) return '';
          const opts = Array.from(sel.options).filter((o) => String(o.value || '').trim() !== '');
          const chosen = opts.filter((o) => o.hasAttribute('selected'));
          if (chosen.length >= 1) return String(chosen[0].value).trim();
          if (opts.length === 1) return String(opts[0].value).trim();
          return '';
        };
        const dxnm = pick('xnm');
        const dxqm = pick('xqm');
        if (dxnm) xnm = dxnm;
        if (dxqm) xqm = dxqm;
      }
    } catch (_) {}

    let scheduleBody = await xhrPost(
      '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151',
      'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm) + '&kzlx=ck&xsdm=&kclbdm=&kclxdm='
    );
    if (!scheduleBody || (scheduleBody.indexOf('kbList') < 0 && scheduleBody.indexOf('xsxx') < 0)) {
      const alt = await xhrPost(
        '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151',
        'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm)
      );
      if (alt) scheduleBody = alt;
    }

    let studentBody = await xhrGet('/jwglxt/xsxxxggl/xsxxwh_cxCkDgxsxx.html?doType=query&gnmkdm=N100801');
    if (!studentBody) {
      studentBody = await xhrGet('/jwglxt/xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801');
    }

    const gradeUrls = [
      '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005',
      '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005'
    ];
    const allForm = 'xnm=&xqm=&_search=false&nd=' + Date.now()
      + '&queryModel.showCount=500&queryModel.currentPage=1&queryModel.sortName=&queryModel.sortOrder=asc&time=0';
    let allGradesBody = '';
    for (const u of gradeUrls) {
      const txt = await xhrPost(u, allForm);
      if (txt && txt.indexOf('items') >= 0) { allGradesBody = txt; break; }
    }

    let termGradesBody = '';
    if (!allGradesBody) {
      const termForm = 'xnm=' + encodeURIComponent(xnm) + '&xqm=' + encodeURIComponent(xqm)
        + '&_search=false&nd=' + Date.now()
        + '&queryModel.showCount=100&queryModel.currentPage=1&queryModel.sortName=&queryModel.sortOrder=asc&time=0';
      for (const u of gradeUrls) {
        const txt = await xhrPost(u, termForm);
        if (txt && (txt.indexOf('items') >= 0 || txt.indexOf('<table') >= 0)) { termGradesBody = txt; break; }
      }
    }

    return JSON.stringify({ xnm, xqm, scheduleBody, studentBody, allGradesBody, termGradesBody });
    """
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
