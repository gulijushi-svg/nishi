import NishiCore
import SwiftUI

public struct ProfileEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showSync = false
    @State private var showAcademic = false
    @State private var confirmClear = false
    @State private var banner: String?
    @State private var bannerIsError = false
    @State private var isCheckingUpdate = false
    @State private var release: AppReleaseInfo?
    @State private var updateSummary: String?
    @State private var pocketAccount = PocketAccountSnapshot()
    @State private var path = NavigationPath()

    public init() {}

    public var body: some View {
        NavigationStack(path: $path) {
            List {
                if let banner {
                    Section {
                        NishiBanner(text: banner, tint: bannerIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                }

                // Apple-Account-style Profile Hero Card
                Section {
                    NavigationLink {
                        ProfileAccountDetailView(
                            onOpenAcademicLogin: { showAcademic = true },
                            onOpenXuexitongSync: { showSync = true },
                            onBanner: { msg, isErr in
                                banner = msg
                                bannerIsError = isErr
                            }
                        )
                    } label: {
                        HStack(spacing: 14) {
                            NishiMonogramAvatar(name: displayName, isSignedIn: isSignedIn, size: 58)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(displayName)
                                    .font(.title3.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                    .lineLimit(1)
                                Text(profileSubtitle)
                                    .font(.subheadline)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }

                // Schedule & Period settings
                Section("课表与作息") {
                    NavigationLink {
                        TermSettingsView()
                    } label: {
                        NishiSettingRow(
                            icon: "calendar",
                            tint: NishiTheme.accentBlue,
                            title: "学期与周次",
                            subtitle: env.settings.currentTerm.label
                        ) {
                            Text("第 \(currentWeek)/\(env.settings.termWeeks) 周")
                                .font(.subheadline)
                                .monospacedDigit()
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }

                    NavigationLink {
                        PeriodSettingsView()
                    } label: {
                        NishiSettingRow(
                            icon: "clock",
                            tint: NishiTheme.signalIndigo,
                            title: "作息时间表",
                            subtitle: "ZZNU 1–13 节上课时段"
                        ) {
                            Text("\(max(13, env.settings.periodTimes.count)) 节")
                                .font(.subheadline)
                                .monospacedDigit()
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }

                    Toggle(isOn: Binding(
                        get: { env.showWeekend },
                        set: { newValue in
                            env.showWeekend = newValue
                            NishiHaptics.selection()
                        }
                    )) {
                        NishiSettingRow(
                            icon: "calendar.day.timeline.left",
                            tint: NishiTheme.signalTeal,
                            title: "周表显示周末"
                        )
                    }

                    NavigationLink {
                        CourseManageView()
                    } label: {
                        NishiSettingRow(
                            icon: "square.grid.2x2",
                            tint: NishiTheme.signalOrange,
                            title: "课程管理",
                            subtitle: courseManageSubtitle
                        )
                    }
                }

                // Connected accounts & campus cards
                Section("账号与服务") {
                    NavigationLink {
                        AcademicAccountManageView(
                            onOpenLogin: { showAcademic = true },
                            onBanner: { msg, isErr in
                                banner = msg
                                bannerIsError = isErr
                            }
                        )
                    } label: {
                        NishiSettingRow(
                            icon: "building.columns.fill",
                            tint: NishiTheme.accentBlue,
                            title: "教务系统",
                            subtitle: academicRowSubtitle
                        ) {
                            NishiStatusPill(
                                text: env.isDemoMode ? "演示" : (hasAcademicState ? "已连接" : "未登录"),
                                tint: (env.isDemoMode || hasAcademicState) ? NishiTheme.signalGreen : NishiTheme.inkTertiary
                            )
                        }
                    }

                    NavigationLink {
                        XuexitongAccountManageView(
                            onOpenSync: { showSync = true },
                            onBanner: { msg, isErr in
                                banner = msg
                                bannerIsError = isErr
                            }
                        )
                    } label: {
                        NishiSettingRow(
                            icon: "book.closed.fill",
                            tint: NishiTheme.signalTeal,
                            title: "学习通",
                            subtitle: xuexitongRowSubtitle
                        ) {
                            NishiStatusPill(
                                text: env.isDemoMode ? "演示" : (hasXuexitongState ? "已连接" : "未登录"),
                                tint: (env.isDemoMode || hasXuexitongState) ? NishiTheme.signalGreen : NishiTheme.inkTertiary
                            )
                        }
                    }

                    NavigationLink(value: PocketRoute.home(handlesLinks: false)) {
                        NishiSettingRow(
                            icon: "text.book.closed.fill",
                            tint: NishiTheme.signalGreen,
                            title: "PU 口袋",
                            subtitle: pocketRowSubtitle
                        ) {
                            NishiStatusPill(
                                text: env.isDemoMode ? "演示" : (pocketLoggedIn ? "已登录" : "未登录"),
                                tint: (env.isDemoMode || pocketLoggedIn) ? NishiTheme.signalGreen : NishiTheme.inkTertiary
                            )
                        }
                    }

                    NavigationLink {
                        CampusAccountsManageView()
                    } label: {
                        NishiSettingRow(
                            icon: "bolt.circle.fill",
                            tint: NishiTheme.signalOrange,
                            title: "宿舍与校园服务",
                            subtitle: campusRowSubtitle
                        )
                    }
                }

                // Appearance, demo toggle & cache
                Section("外观与数据") {
                    HStack {
                        NishiSettingRow(
                            icon: "circle.lefthalf.filled",
                            tint: NishiTheme.signalIndigo,
                            title: "外观模式"
                        )
                        Picker("外观模式", selection: Binding(
                            get: { env.settings.colorScheme },
                            set: {
                                NishiHaptics.selection()
                                env.updateColorScheme($0)
                            }
                        )) {
                            ForEach(AppColorSchemePreference.allCases, id: \.self) { preference in
                                Text(preference.label).tag(preference)
                            }
                        }
                        .labelsHidden()
                        .pickerStyle(.menu)
                    }

                    Toggle(isOn: Binding(
                        get: { env.isDemoMode },
                        set: { enabled in
                            NishiHaptics.impact(.light)
                            if enabled {
                                env.enableDemoMode()
                            } else {
                                env.exitDemoMode()
                            }
                        }
                    )) {
                        NishiSettingRow(
                            icon: "sparkles",
                            tint: NishiTheme.signalIndigo,
                            title: "离线演示模式",
                            subtitle: env.isDemoMode ? "正在使用示例课表、成绩与电费数据" : "免登录预览完整界面"
                        )
                    }

                    Button(role: .destructive) {
                        confirmClear = true
                    } label: {
                        NishiSettingRow(
                            icon: "trash",
                            tint: NishiTheme.signalRed,
                            title: "清除本地缓存",
                            subtitle: env.isDemoMode ? "仅清空本次演示缓存" : "保留课表、学期设置与登录状态"
                        )
                    }
                }

                // About & release check
                Section("关于泥石") {
                    NishiSettingRow(
                        icon: "info.circle.fill",
                        tint: NishiTheme.inkSecondary,
                        title: "版本"
                    ) {
                        Text("\(NishiAppVersion.short) (\(NishiAppVersion.build))")
                            .font(.subheadline)
                            .monospacedDigit()
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }

                    Button {
                        Task { await checkUpdate() }
                    } label: {
                        NishiSettingRow(
                            icon: "arrow.triangle.2.circlepath",
                            tint: NishiTheme.accentBlue,
                            title: isCheckingUpdate ? "正在检查更新..." : "检查 GitHub 更新",
                            subtitle: updateSummary
                        ) {
                            if isCheckingUpdate {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(isCheckingUpdate)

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
            .listStyle(.insetGrouped)
            .navigationTitle("我的")
            .pocketNavigationDestinations(path: $path)
            .toolbar(path.isEmpty ? .visible : .hidden, for: .tabBar)
            .onAppear { pocketAccount = env.pocketService.snapshot() }
            .onChange(of: env.sessionEpoch) { _, _ in pocketAccount = env.pocketService.snapshot() }
            .onChange(of: path.count) { _, count in
                if count == 0 { pocketAccount = env.pocketService.snapshot() }
            }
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
                            NishiHaptics.notify(.success)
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
                    NishiHaptics.notify(.success)
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("课表和学期设置会保留。")
            }
        }
    }

    private var isSignedIn: Bool {
        env.isDemoMode
            || hasAcademicState
            || hasXuexitongState
            || !(env.schedule?.student.name.isEmpty ?? true)
    }

    private var displayName: String {
        let name = env.schedule?.student.name.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !name.isEmpty { return name }
        if env.isDemoMode { return "演示同学" }
        if let savedAccount = env.keychain.loadString(forKey: KeychainKey.academicAccount), !savedAccount.isEmpty {
            return "同学 \(savedAccount.suffix(4))"
        }
        return "点击登录账号"
    }

    private var profileSubtitle: String {
        if env.isDemoMode { return "离线演示模式 · 点击查看学籍详情" }
        let student = env.schedule?.student
        let resolvedId = !(student?.studentId.isEmpty ?? true)
            ? (student?.studentId ?? "")
            : (env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? "")
        let className = student?.className.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let parts = [className, resolvedId].filter { !$0.isEmpty }
        if !parts.isEmpty {
            return parts.joined(separator: " · ")
        }
        if hasXuexitongState || hasAcademicState {
            return "已登录 · 查看学籍与绑定信息"
        }
        return "登录教务系统或学习通同步课表"
    }

    private var academicRowSubtitle: String {
        if env.isDemoMode { return "演示学籍与成绩快照" }
        if let acct = env.keychain.loadString(forKey: KeychainKey.academicAccount), !acct.isEmpty {
            return "学号 \(acct)"
        }
        return hasAcademicState ? "已保留会话" : "未登录正方教务"
    }

    private var pocketLoggedIn: Bool { pocketAccount.loggedIn }

    private var pocketRowSubtitle: String {
        if env.isDemoMode { return "演示模式不连接 PU 口袋" }
        if pocketAccount.loggedIn {
            let who = pocketAccount.realname.isEmpty ? pocketAccount.userName : pocketAccount.realname
            return who.isEmpty ? (pocketAccount.studentId.isEmpty ? "已登录" : pocketAccount.studentId) : who
        }
        return "郑州师范学院 · 账号可改，再填密码"
    }

    private var xuexitongRowSubtitle: String {
        if env.isDemoMode { return "演示课表与待办通知" }
        if let phone = env.keychain.loadString(forKey: KeychainKey.xuexitongPhone), !phone.isEmpty {
            return "账号 \(phone)"
        }
        return hasXuexitongState ? "已登录学习通" : "未绑定学习通"
    }

    private var campusRowSubtitle: String {
        if let room = env.electricitySnapshot?.rooms.first {
            let clean = NishiDisplayUtils.cleanDormRoomName(room.roomName)
            return "\(clean.isEmpty ? room.roomName : clean) · \(String(format: "%.1f", room.remainingKwh)) 度"
        }
        return "电费、饮水与洗衣凭证"
    }

    private var courseManageSubtitle: String {
        let customCount = env.customCourses.count
        let hiddenCount = env.settings.hiddenCourseKeys.count
        if customCount == 0 && hiddenCount == 0 {
            return "添加自建课程或恢复隐藏课程"
        }
        return "自建 \(customCount) 门 · 已隐藏 \(hiddenCount) 门"
    }

    private var hasAcademicState: Bool {
        env.hasAcademicSession
            || !env.gradeSnapshots.isEmpty
            || !(env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? "").isEmpty
    }

    private var hasXuexitongState: Bool {
        !(env.keychain.loadString(forKey: KeychainKey.xuexitongCookies) ?? "").isEmpty
            || !(env.keychain.loadString(forKey: KeychainKey.xuexitongPhone) ?? "").isEmpty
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
                updateSummary = "发现新版本 \(latest.tagName)（当前 \(NishiAppVersion.short)）"
            } else {
                updateSummary = "已是最新版本（\(latest.tagName)）"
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

private struct ProfileAccountDetailView: View {
    @Environment(AppEnvironment.self) private var env
    let onOpenAcademicLogin: () -> Void
    let onOpenXuexitongSync: () -> Void
    let onBanner: (String, Bool) -> Void

    var body: some View {
        let student = env.schedule?.student
        let resolvedName = !(student?.name.isEmpty ?? true)
            ? (student?.name ?? "")
            : (env.isDemoMode ? "演示同学" : "未登录")
        let resolvedId = !(student?.studentId.isEmpty ?? true)
            ? (student?.studentId ?? "")
            : (env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? "")

        List {
            Section {
                HStack(spacing: 14) {
                    NishiMonogramAvatar(name: resolvedName, isSignedIn: env.isDemoMode || !(student?.name.isEmpty ?? true), size: 60)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(resolvedName)
                            .font(.title3.weight(.bold))
                        Text(student?.className.isEmpty == false ? (student?.className ?? "") : (env.isDemoMode ? "离线演示账号" : "尚未同步班级信息"))
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
                .padding(.vertical, 6)
            }

            Section("学籍信息") {
                if !resolvedId.isEmpty { LabeledContent("学号", value: resolvedId) }
                if let department = student?.department, !department.isEmpty { LabeledContent("学院", value: department) }
                if let major = student?.major, !major.isEmpty { LabeledContent("专业", value: major) }
                if let grade = student?.grade, !grade.isEmpty { LabeledContent("年级", value: grade) }
                if let className = student?.className, !className.isEmpty { LabeledContent("班级", value: className) }
                if resolvedId.isEmpty && (student?.department.isEmpty ?? true) {
                    Text("登录教务系统后会自动导入学籍与专业班级信息。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }

            Section("快捷同步") {
                Button("登录或同步教务系统") {
                    onOpenAcademicLogin()
                }
                if !env.isDemoMode {
                    Button("同步学习通课表与待办") {
                        onOpenXuexitongSync()
                    }
                } else {
                    Button("退出演示模式") {
                        env.exitDemoMode()
                        onBanner("已退出演示模式", false)
                    }
                }
            }
        }
        .navigationTitle("学籍与账号")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct AcademicAccountManageView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let onOpenLogin: () -> Void
    let onBanner: (String, Bool) -> Void
    @State private var confirmSignOut = false

    private var savedAccount: String {
        env.keychain.loadString(forKey: KeychainKey.academicAccount) ?? ""
    }

    private var hasSession: Bool {
        env.hasAcademicSession || !env.gradeSnapshots.isEmpty || !savedAccount.isEmpty
    }

    var body: some View {
        List {
            Section("连接状态") {
                LabeledContent("状态", value: env.isDemoMode ? "演示模式" : (hasSession ? "已登录" : "未登录"))
                if !savedAccount.isEmpty {
                    LabeledContent("教务学号", value: savedAccount)
                }
                LabeledContent("课表课程数", value: "\(env.schedule?.courses.count ?? 0) 门")
                LabeledContent("成绩学期数", value: "\(env.gradeSnapshots.count) 个学期")
            }

            Section {
                Button("登录或重新同步教务") {
                    onOpenLogin()
                }

                if !env.isDemoMode && hasSession {
                    Button("退出教务系统", role: .destructive) {
                        confirmSignOut = true
                    }
                }
            } footer: {
                Text("支持正方教务系统密码登录或快速重连，会自动同步课表、学籍与多学期成绩。")
            }
        }
        .navigationTitle("教务系统")
        .navigationBarTitleDisplayMode(.inline)
        .alert("退出教务系统", isPresented: $confirmSignOut) {
            Button("退出", role: .destructive) {
                env.signOutAcademic()
                onBanner("已退出教务系统并清除教务成绩与会话", false)
                dismiss()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("将清除此设备上的教务登录、成绩、课表、自建课程、课程笔记、异动记录和电费查询数据，并更新桌面组件。")
        }
    }
}

private struct XuexitongAccountManageView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let onOpenSync: () -> Void
    let onBanner: (String, Bool) -> Void
    @State private var confirmSignOut = false

    private var savedPhone: String {
        env.keychain.loadString(forKey: KeychainKey.xuexitongPhone) ?? ""
    }

    private var hasSession: Bool {
        !(env.keychain.loadString(forKey: KeychainKey.xuexitongCookies) ?? "").isEmpty || !savedPhone.isEmpty
    }

    var body: some View {
        List {
            Section("连接状态") {
                LabeledContent("状态", value: env.isDemoMode ? "演示模式" : (hasSession ? "已连接" : "未登录"))
                if !savedPhone.isEmpty {
                    LabeledContent("绑定手机号", value: savedPhone)
                }
                LabeledContent("通知与待办数", value: "\(env.notices.count) 条")
            }

            Section {
                if !env.isDemoMode {
                    Button("同步学习通课表与通知") {
                        onOpenSync()
                    }
                    if hasSession {
                        Button("退出学习通", role: .destructive) {
                            confirmSignOut = true
                        }
                    }
                } else {
                    Text("当前处于离线演示模式，退出后可绑定个人学习通账号。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
        }
        .navigationTitle("学习通")
        .navigationBarTitleDisplayMode(.inline)
        .alert("退出学习通", isPresented: $confirmSignOut) {
            Button("退出", role: .destructive) {
                NishiFeatureStore.signOutXuexitong(env)
                onBanner("已退出学习通账号", false)
                dismiss()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("将清除学习通通知和从学习通导入的课表。教务课表和自定义课程保留。")
        }
    }
}

private struct CampusAccountsManageView: View {
    @Environment(AppEnvironment.self) private var env

    var body: some View {
        let room = env.electricitySnapshot?.rooms.first
        let cleanRoom = NishiDisplayUtils.cleanDormRoomName(room?.roomName)
        let waterPhone = env.keychain.loadString(forKey: KeychainKey.waterPhone) ?? ""
        let washPhone = env.keychain.loadString(forKey: KeychainKey.washPhone) ?? ""

        List {
            Section("服务绑定与详情") {
                NavigationLink {
                    ElectricityBindView()
                } label: {
                    NishiSettingRow(
                        icon: "bolt.fill",
                        tint: NishiTheme.signalOrange,
                        title: "宿舍电费",
                        subtitle: room == nil ? "点击搜索楼栋并绑定寝室" : "\(cleanRoom.isEmpty ? room!.roomName : cleanRoom) · 剩 \(String(format: "%.1f", room!.remainingKwh)) 度"
                    )
                }

                NavigationLink {
                    WaterControlView()
                } label: {
                    NishiSettingRow(
                        icon: "drop.fill",
                        tint: NishiTheme.signalTeal,
                        title: "校园饮水",
                        subtitle: waterPhone.isEmpty ? "未绑定饮水手机号" : "已绑定 \(waterPhone)"
                    )
                }

                NavigationLink {
                    WashServiceView()
                } label: {
                    NishiSettingRow(
                        icon: "washer.fill",
                        tint: NishiTheme.accentBlue,
                        title: "校园洗衣",
                        subtitle: washPhone.isEmpty ? "未绑定海狸洗衣手机号" : "已绑定 \(washPhone)"
                    )
                }
            }

            Section("快递") {
                NavigationLink {
                    PickupServiceView()
                } label: {
                    NishiSettingRow(
                        icon: "shippingbox.fill",
                        tint: NishiTheme.signalIndigo,
                        title: "快递取件",
                        subtitle: "顺丰、淘宝/菜鸟、拼多多的包裹与身份码"
                    )
                }

                NavigationLink {
                    PickupAccountView()
                } label: {
                    NishiSettingRow(
                        icon: "person.badge.key.fill",
                        tint: NishiTheme.accentBlue,
                        title: "快递账号管理",
                        subtitle: "登录或切换顺丰、淘宝与拼多多账号"
                    )
                }
            }
        }
        .navigationTitle("宿舍与校园服务")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct CourseManageView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showAdd = false
    @State private var editingCourse: CustomCourse?

    var body: some View {
        let hiddenKeys = Set(env.settings.hiddenCourseKeys)
        let hiddenBlocks = env.hiddenCourses

        List {
            Section {
                if env.customCourses.isEmpty {
                    Text("暂无自定义课程，点击右上角 + 可添加。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(env.customCourses) { course in
                        Button {
                            editingCourse = course
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(course.name)
                                    .font(.body.weight(.medium))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text("周\(course.dayOfWeek) 第 \(course.startPeriod)–\(course.endPeriod) 节 · \(course.startWeek)–\(course.endWeek)周\(course.place.isEmpty ? "" : " · \(course.place)")")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                        }
                        .swipeActions {
                            Button(role: .destructive) {
                                env.deleteCustomCourse(id: course.id)
                                NishiHaptics.notify(.warning)
                            } label: {
                                Label("删除", systemImage: "trash")
                            }
                        }
                    }
                }
            } header: {
                Text("自定义课程（\(env.customCourses.count)）")
            }

            Section {
                if hiddenKeys.isEmpty {
                    Text("当前没有隐藏任何课表课程。")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(hiddenBlocks, id: \.id) { block in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(block.name)
                                    .font(.body.weight(.medium))
                                Text("\(block.customCourseID == nil ? "" : "自建 · ")周\(block.dayOfWeek) 第 \(block.startPeriod)–\(block.endPeriod) 节")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            Button("恢复") {
                                env.setCourseHidden(block, hidden: false)
                                NishiHaptics.impact(.light)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    if hiddenKeys.count > hiddenBlocks.count {
                        Text("另有 \(hiddenKeys.count - hiddenBlocks.count) 条已归档的隐藏记录。")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Button("全部恢复显示") {
                        env.restoreAllHiddenCourses()
                        NishiHaptics.notify(.success)
                    }
                }
            } header: {
                Text("已隐藏课程（\(hiddenKeys.count)）")
            }
        }
        .navigationTitle("课程管理")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showAdd = true
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel("添加自定义课程")
            }
        }
        .sheet(isPresented: $showAdd) {
            CourseEditorSheet()
        }
        .sheet(item: $editingCourse) { course in
            CourseEditorSheet(existing: course)
        }
    }
}

enum NishiAppVersion {
    static var short: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.3.3"
    }

    static var build: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "56"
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
                NishiHaptics.notify(.success)
                dismiss()
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}