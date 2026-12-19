// CURSOR-OWNED: welcome, Xuexitong login, and academic login entry.
import NishiCore
import SwiftUI

public struct AuthEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @AppStorage("nishi.welcome.completed") private var welcomeCompleted = false
    @State private var welcomePage = 0
    @State private var mode: LoginMode = .xuexitong
    @State private var account = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var academicBanner: String?

    public init() {}

    public var body: some View {
        NavigationStack {
            Group {
                if welcomeCompleted {
                    loginScreen
                } else {
                    welcomeScreen
                }
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle(welcomeCompleted ? "登录泥石" : "欢迎")
            .navigationBarTitleDisplayMode(welcomeCompleted ? .inline : .large)
        }
        .onAppear(perform: prefillAccount)
    }

    private var welcomeScreen: some View {
        VStack(spacing: 0) {
            TabView(selection: $welcomePage) {
                welcomePageView(
                    symbol: "calendar.badge.clock",
                    tint: NishiTheme.accentBlue,
                    title: "课表与上课进度",
                    message: "周课表、今日进度和桌面小组件放在一起。打开泥石就能看到下一节课在哪一间教室。"
                )
                .tag(0)

                welcomePageView(
                    symbol: "graduationcap.fill",
                    tint: NishiTheme.signalIndigo,
                    title: "成绩、考试与待办",
                    message: "按学期查看绩点、加权均分和成绩单，并收纳学习通作业、考试和课表异动。"
                )
                .tag(1)

                welcomePageView(
                    symbol: "bolt.fill",
                    tint: NishiTheme.signalOrange,
                    title: "水电、洗衣与取件",
                    message: "绑定宿舍电费，用图形验证码登录饮水机，查看洗衣机套餐和订单，并打开快递取件码。"
                )
                .tag(2)
            }
            .tabViewStyle(.page(indexDisplayMode: .always))

            VStack(spacing: 10) {
                Button {
                    if welcomePage < 2 {
                        withAnimation { welcomePage += 1 }
                    } else {
                        welcomeCompleted = true
                    }
                } label: {
                    Text(welcomePage < 2 ? "继续" : "开始使用")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)

                Button("跳过引导") {
                    welcomeCompleted = true
                }
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 28)
        }
    }

    private func welcomePageView(symbol: String, tint: Color, title: String, message: String) -> some View {
        VStack(spacing: 22) {
            Spacer()
            NishiIconBadge(systemName: symbol, tint: tint, size: 84)
            VStack(spacing: 8) {
                Text(title)
                    .font(.title2.weight(.bold))
                    .multilineTextAlignment(.center)
                Text(message)
                    .font(.body)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
            }
            Spacer()
            Spacer()
        }
        .padding(.horizontal, 28)
    }

    private var loginScreen: some View {
        ScrollView {
            VStack(spacing: 22) {
                VStack(spacing: 8) {
                    NishiIconBadge(systemName: "calendar.badge.clock", tint: NishiTheme.accentBlue, size: 64)
                    Text("泥石")
                        .font(.largeTitle.weight(.bold))
                    Text("郑州师范学院课程表与校园生活助手")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 12)

                Picker("登录方式", selection: $mode) {
                    ForEach(LoginMode.allCases) { item in
                        Text(item.title).tag(item)
                    }
                }
                .pickerStyle(.segmented)

                if mode == .xuexitong {
                    xuexitongForm
                } else {
                    AcademicCredentialForm(onLoggedIn: {
                        academicBanner = "教务登录成功，课表、学籍与成绩已同步。"
                        if env.schedule?.courses.isEmpty == false {
                            env.selectedTab = .home
                        } else {
                            env.selectedTab = .learning
                        }
                    })
                }

                if let academicBanner, mode == .xuexitong {
                    NishiBanner(text: academicBanner, tint: NishiTheme.signalGreen)
                }

                Button {
                    env.enableDemoMode()
                } label: {
                    Text("免登录体验离线演示模式")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)

                Button("再看一遍引导") {
                    welcomePage = 0
                    welcomeCompleted = false
                }
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 32)
        }
    }

    private var xuexitongForm: some View {
        VStack(spacing: 12) {
            TextField("学习通手机号 / 账号", text: $account)
                .textFieldStyle(.roundedBorder)
                .textInputAutocapitalization(.never)
                .textContentType(.username)
                .autocorrectionDisabled()
            SecureField("密码", text: $password)
                .textFieldStyle(.roundedBorder)
                .textContentType(.password)
                .onSubmit {
                    Task { await loginXuexitong() }
                }

            if let errorMessage {
                NishiBanner(text: errorMessage)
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
        }
    }

    private func prefillAccount() {
        guard account.isEmpty else { return }
        account = env.keychain.loadString(forKey: KeychainKey.xuexitongPhone) ?? ""
    }

    private func loginXuexitong() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            let schedule = try await NishiSessionActions.syncXuexitong(
                env: env,
                account: account,
                password: password
            )
            if schedule.courses.isEmpty {
                errorMessage = "已登录，但没有解析到课程。可以先进入离线演示，或稍后再同步。"
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private enum LoginMode: String, CaseIterable, Identifiable, Hashable {
    case xuexitong
    case academic

    var id: String { rawValue }

    var title: String {
        switch self {
        case .xuexitong: return "学习通"
        case .academic: return "教务系统"
        }
    }
}
