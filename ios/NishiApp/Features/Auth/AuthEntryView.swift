// CURSOR-OWNED: Cursor replaces/expands this folder (Features/Auth/) with full Welcome, Xuexitong/Academic login & WKWebView import.
import NishiCore
import SwiftUI

public struct AuthEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var account = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var errorMessage: String?

    public init() {}

    public var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                Spacer()
                NishiIconBadge(systemName: "calendar.badge.clock", tint: NishiTheme.accentBlue, size: 68)
                VStack(spacing: 6) {
                    Text("泥石")
                        .font(.largeTitle.weight(.bold))
                    Text("郑州师范学院课程表与校园生活助手")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }

                VStack(spacing: 12) {
                    TextField("学习通手机号 / 账号", text: $account)
                        .textFieldStyle(.roundedBorder)
                        .textInputAutocapitalization(.never)
                    SecureField("密码", text: $password)
                        .textFieldStyle(.roundedBorder)

                    if let errorMessage {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.signalRed)
                    }

                    Button {
                        Task { await loginXuexitong() }
                    } label: {
                        if isLoading {
                            ProgressView().frame(maxWidth: .infinity)
                        } else {
                            Text("登录学习通并同步课表").frame(maxWidth: .infinity)
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(isLoading || account.isEmpty || password.isEmpty)

                    Button {
                        env.enableDemoMode()
                    } label: {
                        Text("免登录体验离线演示模式")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.horizontal, 24)

                Spacer()
            }
            .background(NishiTheme.canvasBackground)
        }
    }

    private func loginXuexitong() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            try await env.xuexitongService.login(account: account, password: password)
            let schedule = try await env.xuexitongService.fetchFullSchedule()
            let notices = try await env.xuexitongService.fetchNotices(maxPages: 2)
            env.schedule = schedule
            env.notices = notices
            env.localStore.saveSchedule(schedule)
            env.localStore.saveNotices(notices)
            try? env.keychain.saveString(account, forKey: KeychainKey.xuexitongPhone)
            env.syncWidgetSnapshot()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
