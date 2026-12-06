// CURSOR-OWNED: student profile, appearance, cache, and release check.
import NishiCore
import SwiftUI

public struct ProfileEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showSync = false
    @State private var showAcademic = false
    @State private var confirmClear = false
    @State private var confirmSignOut = false
    @State private var confirmAcademicSignOut = false
    @State private var banner: String?
    @State private var bannerIsError = false
    @State private var isCheckingUpdate = false
    @State private var release: AppReleaseInfo?
    @State private var updateSummary: String?

    public init() {}

    public var body: some View {
        NavigationStack {
            List {
                if let banner {
                    Section {
                        NishiBanner(text: banner, tint: bannerIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                }

                Section("学生信息") {
                    HStack(spacing: 12) {
                        NishiIconBadge(systemName: "person.crop.circle.fill", tint: NishiTheme.accentBlue, size: 46)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(displayName)
                                .font(.headline)
                            Text(statusLine)
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                    if let student = env.schedule?.student {
                        let resolvedId = !student.studentId.isEmpty
                            ? student.studentId
                            : (env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? "")
                        if !resolvedId.isEmpty { LabeledContent("学号", value: resolvedId) }
                        if !student.className.isEmpty { LabeledContent("班级", value: student.className) }
                        if !student.department.isEmpty { LabeledContent("学院", value: student.department) }
                        if !student.major.isEmpty { LabeledContent("专业", value: student.major) }
                        if !student.grade.isEmpty { LabeledContent("年级", value: student.grade) }
                    } else if let savedId = env.keychain.loadString(forKey: KeychainKey.academicAccount), !savedId.isEmpty {
                        LabeledContent("学号", value: savedId)
                    }
                    if env.isDemoMode {
                        Button("退出演示模式", role: .destructive) {
                            env.exitDemoMode()
                        }
                    } else {
                        Button("进入离线演示模式") {
                            env.enableDemoMode()
                        }
                        Button("同步学习通课表") { showSync = true }
                        Button("退出学习通", role: .destructive) { confirmSignOut = true }
                    }
                    Button("登录或同步教务") { showAcademic = true }
                    if !env.isDemoMode && hasAcademicState {
                        Button("退出教务系统", role: .destructive) {
                            confirmAcademicSignOut = true
                        }
                    }
                }

                Section("学期") {
                    LabeledContent("当前学期", value: env.settings.currentTerm.label)
                    LabeledContent("开学日期", value: NishiFormat.day(env.settings.termStartDate))
                    LabeledContent("教学周", value: "第 \(currentWeek) / \(env.settings.termWeeks) 周")
                    NavigationLink("开学日期与周数") {
                        TermSettingsView()
                    }
                    NavigationLink("13 节作息时间") {
                        PeriodSettingsView()
                    }
                }

                Section("外观") {
                    Picker("主题模式", selection: Binding(
                        get: { env.settings.colorScheme },
                        set: { env.updateColorScheme($0) }
                    )) {
                        ForEach(AppColorSchemePreference.allCases, id: \.self) { preference in
                            Text(preference.label).tag(preference)
                        }
                    }
                    Text("浅色、深色或跟随系统会立即作用到课表和校园服务。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }

                Section("缓存") {
                    Button("清除成绩、通知与电费缓存", role: .destructive) {
                        confirmClear = true
                    }
                    Text(env.isDemoMode ? "演示模式下只清空这一次会话里的缓存，退出演示后会回到本机数据。" : "课表、学期设置和登录状态会保留。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }

                Section("关于") {
                    LabeledContent("版本", value: "\(NishiAppVersion.short) (\(NishiAppVersion.build))")
                    Button(isCheckingUpdate ? "正在检查" : "检查 GitHub 更新") {
                        Task { await checkUpdate() }
                    }
                    .disabled(isCheckingUpdate)
                    if let updateSummary {
                        Text(updateSummary)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    if let release, isNewer(release.tagName, than: NishiAppVersion.short) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(release.title.isEmpty ? release.tagName : release.title)
                                .font(.subheadline.weight(.semibold))
                            if !release.body.isEmpty {
                                Text(release.body)
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                    .lineLimit(6)
                            }
                            if let url = URL(string: release.pageUrl), !release.pageUrl.isEmpty {
                                Link("查看更新说明", destination: url)
                            }
                        }
                    }
                }
            }
            .navigationTitle("我的")
            .sheet(isPresented: $showSync) {
                XuexitongSyncSheet()
                    .environment(env)
            }
            .sheet(isPresented: $showAcademic) {
                NavigationStack {
                    ScrollView {
                        AcademicCredentialForm {
                            banner = "教务课表、学籍与成绩已更新"
                            bannerIsError = false
                            showAcademic = false
                        }
                        .padding(20)
                    }
                    .background(NishiTheme.canvasBackground)
                    .navigationTitle("教务登录")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("关闭") { showAcademic = false }
                        }
                    }
                }
                .environment(env)
            }
            .alert("清除本地缓存", isPresented: $confirmClear) {
                Button("清除", role: .destructive) {
                    NishiFeatureStore.clearCaches(env)
                    banner = "已清除成绩、通知、异动和电费缓存"
                    bannerIsError = false
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("课表和学期设置会保留。")
            }
            .alert("退出学习通", isPresented: $confirmSignOut) {
                Button("退出", role: .destructive) {
                    NishiFeatureStore.signOutXuexitong(env)
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("会清除本机课表和学习通通知。自定义课程仍会保留。")
            }
            .alert("退出教务系统", isPresented: $confirmAcademicSignOut) {
                Button("退出", role: .destructive) {
                    env.signOutAcademic()
                    banner = "已退出教务系统并清除教务成绩与会话"
                    bannerIsError = false
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("会清除本机保存的教务 Cookie 与成绩缓存。")
            }
        }
    }

    private var displayName: String {
        let name = env.schedule?.student.name ?? ""
        if !name.isEmpty { return name }
        return env.isDemoMode ? "演示同学" : "未登录"
    }

    private var statusLine: String {
        if env.isDemoMode { return "离线演示模式" }
        let className = env.schedule?.student.className ?? ""
        if !className.isEmpty { return className }
        return "登录教务或学习通后同步班级与学籍"
    }

    private var hasAcademicState: Bool {
        env.hasAcademicSession
            || !env.gradeSnapshots.isEmpty
            || env.keychain.loadString(forKey: KeychainKey.academicAccount) != nil
    }

    private var currentWeek: Int {
        TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: env.settings.termStartDate),
            termWeeks: env.settings.termWeeks
        )
    }

    private func checkUpdate() async {
        let epoch = env.sessionEpoch
        let demo = env.isDemoMode
        isCheckingUpdate = true
        defer { isCheckingUpdate = false }
        do {
            let latest = try await env.updateChecker.fetchLatestRelease()
            guard env.isValidSession(epoch: epoch, demo: demo) else { return }
            release = latest
            guard let latest, !latest.tagName.isEmpty else {
                updateSummary = "没有读到最新发布。"
                return
            }
            if isNewer(latest.tagName, than: NishiAppVersion.short) {
                updateSummary = "发现新版本 \(latest.tagName)。当前是 \(NishiAppVersion.short)。"
            } else {
                updateSummary = "已是最新版本（\(latest.tagName)）。"
            }
        } catch {
            updateSummary = error.localizedDescription
            bannerIsError = true
        }
    }

    private func isNewer(_ tag: String, than current: String) -> Bool {
        func parts(_ raw: String) -> [Int] {
            raw.trimmingCharacters(in: .whitespacesAndNewlines)
                .trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
                .split(separator: ".")
                .map { piece in
                    let digits = piece.prefix { $0.isNumber }
                    return Int(digits) ?? 0
                }
        }
        let left = parts(tag)
        let right = parts(current)
        for index in 0..<max(left.count, right.count) {
            let newer = index < left.count ? left[index] : 0
            let installed = index < right.count ? right[index] : 0
            if newer != installed { return newer > installed }
        }
        return false
    }
}

enum NishiAppVersion {
    static var short: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.2.1"
    }

    static var build: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "51"
    }
}

private struct XuexitongSyncSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @State private var account = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("学习通") {
                    TextField("手机号 / 账号", text: $account)
                        .textInputAutocapitalization(.never)
                        .textContentType(.username)
                        .autocorrectionDisabled()
                    SecureField("密码", text: $password)
                        .textContentType(.password)
                }
                if let errorMessage {
                    Section { NishiBanner(text: errorMessage) }
                }
                Section {
                    Button(isLoading ? "正在同步" : "同步课表和通知") {
                        Task { await sync() }
                    }
                    .disabled(isLoading || account.isEmpty || password.isEmpty)
                }
            }
            .navigationTitle("同步学习通")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
            .onAppear {
                if account.isEmpty {
                    account = env.keychain.loadString(forKey: KeychainKey.xuexitongPhone) ?? ""
                }
            }
        }
    }

    private func sync() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            let schedule = try await NishiSessionActions.syncXuexitong(env: env, account: account, password: password)
            if schedule.courses.isEmpty {
                errorMessage = "已登录，但没有解析到课程。"
            } else {
                dismiss()
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
