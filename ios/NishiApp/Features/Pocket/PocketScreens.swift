import CoreLocation
import NishiCore
import Observation
import SwiftUI
import UIKit

enum PocketRoute: Hashable {
    case home(handlesLinks: Bool)
    case detail(Int64)
    case tribes
    case tribe(Int64)
    case messages
    case mine(Int)
    case todo(String)
    case collects
    case notices(Int64)
    case members(Int64)
    case signLog(Int64)
    case calendar
    case scan
    case credit
    case web(String, String)
}

private enum PocketModalTarget: Identifiable {
    case credit
    case web(title: String, url: String)

    var id: String {
        switch self {
        case .credit: return "credit"
        case .web(let title, let url): return "web:\(title):\(url)"
        }
    }
}

extension View {
    /// 挂在外层 `HomeView` / `ProfileEntryView` 的 `NavigationStack(path:)` 上，
    /// 全部走值路由，避免混用 `isPresented:`/`item:` 与 `NavigationLink(value:)` 导致导航栈错位。
    func pocketNavigationDestinations(path: Binding<NavigationPath>) -> some View {
        navigationDestination(for: PocketRoute.self) { route in
            pocketDestination(route, path: path)
                .toolbar(.hidden, for: .tabBar)
        }
    }

    @ViewBuilder
    private func pocketDestination(_ route: PocketRoute, path: Binding<NavigationPath>) -> some View {
        switch route {
        case .home(let handlesLinks):
            PocketHomeView(handlesLinks: handlesLinks) { next in
                path.wrappedValue.append(next)
            }
        case .detail(let id):
            PocketDetailView(id: id)
        case .tribes:
            PocketTribeListView()
        case .tribe(let id):
            PocketTribeDetailView(id: id)
        case .messages:
            PocketMessageListView()
        case .mine(let type):
            PocketActivityPage(title: PocketMine(rawValue: type)?.title ?? "我的活动", kind: .mine(type))
        case .todo(let name):
            PocketActivityPage(title: pocketTodoTitle(name), kind: .todo(name))
        case .collects:
            PocketActivityPage(title: "我的收藏", kind: .collects)
        case .notices(let id):
            PocketNoticeListView(id: id)
        case .members(let id):
            PocketMemberListView(id: id)
        case .signLog(let id):
            PocketSignRecordView(id: id)
        case .calendar:
            PocketCalendarView()
        case .scan:
            PocketStaffScanView()
        case .credit:
            PocketCreditEmbeddedHostView()
        case .web(let name, let url):
            if PocketLinks.isCreditApplyWebUrl(url) {
                PocketCreditEmbeddedHostView()
            } else {
                PocketWebPageView(title: name, url: url)
            }
        }
    }
}

private func pocketStatusTint(_ status: String) -> Color {
    if status.contains("进行") || status.contains("签到") { return NishiTheme.signalGreen }
    if status.contains("未开始") || status.contains("报名") { return NishiTheme.accentBlue }
    if status.contains("审核") || status.contains("待") { return NishiTheme.signalOrange }
    if status.contains("结束") || status.contains("完结") || status.contains("取消") { return NishiTheme.inkTertiary }
    return NishiTheme.signalIndigo
}

private func pocketShortTime(_ raw: String) -> String {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.count == 19, text.hasSuffix(":00") {
        return String(text.dropLast(3))
    }
    return text
}

private func pocketTimeRange(_ start: String, _ end: String) -> String {
    let s = pocketShortTime(start)
    let e = pocketShortTime(end)
    if s.isEmpty { return e }
    if e.isEmpty { return s }
    if s.count >= 16, e.count >= 16, s.prefix(10) == e.prefix(10) {
        return "\(s) – \(e.dropFirst(11))"
    }
    if s.count >= 5, e.count >= 5, s.prefix(5) == e.prefix(5) {
        return "\(s) – \(e.dropFirst(5))"
    }
    return "\(s) – \(e)"
}

private func pocketH5Meta(_ code: String) -> (icon: String, tint: Color) {
    switch code {
    case "apply": ("rosette", NishiTheme.signalIndigo)
    case "nationwide_activity": ("sparkles", NishiTheme.signalOrange)
    case "youthnews": ("newspaper.fill", NishiTheme.accentBlue)
    case "survey": ("checklist", NishiTheme.signalTeal)
    default: ("safari", NishiTheme.accentBlue)
    }
}

private func pocketNonZero(_ value: String) -> Bool {
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    return !trimmed.isEmpty && trimmed != "0" && trimmed != "0.0" && trimmed != "0.00"
}

private enum PocketMine: Int, CaseIterable, Identifiable {
    case upcoming = 1, running = 2, review = 5, finished = 3, done = 4
    var id: Int { rawValue }
    var title: String {
        switch self {
        case .review: "待审核"
        case .upcoming: "未开始"
        case .running: "进行中"
        case .finished: "已结束"
        case .done: "已完结"
        }
    }
}

@MainActor
@Observable
final class PocketModel {
    private let service: any PocketServicing
    let demo: Bool
    var account = PocketAccountSnapshot()
    var busy = false
    var message: String?
    var isError = false
    var needsSms = false
    var smsPhone = ""
    var activities: [PocketActivity] = []
    var activitiesMore = false
    var query = ""

    private var smsUsername = ""
    private var smsSid = ""
    private var pendingPassword = ""
    private var activityPage = 0

    init(service: any PocketServicing, demo: Bool) {
        self.service = service
        self.demo = demo
        account = service.snapshot()
    }

    func bind(_ studentId: String) {
        service.bindStudent(studentId)
        syncAccount()
    }

    func syncAccount() {
        let next = service.snapshot()
        account = next
        if !next.loggedIn {
            activities = []
            activitiesMore = false
        }
    }

    func login(account studentId: String, password: String) async {
        pendingPassword = password
        await run {
            let challenge = try await service.login(account: studentId, password: password)
            account = service.snapshot()
            if let challenge {
                needsSms = true
                smsPhone = challenge.phone
                smsUsername = challenge.username
                smsSid = challenge.sid
                message = "该账号需要短信验证"
                isError = false
            } else {
                needsSms = false
                pendingPassword = ""
                message = nil
                isError = false
            }
        }
        if account.loggedIn { await loadActivities(reset: true) }
    }

    func cancelSms() {
        needsSms = false
        smsPhone = ""
        smsUsername = ""
        smsSid = ""
        pendingPassword = ""
        message = nil
        isError = false
    }

    func sendCode() async {
        await run {
            try await service.sendVerifyCode(phone: smsPhone)
            message = "验证码已发送"
            isError = false
        }
    }

    func submitSms(studentId: String, code: String) async {
        await run {
            try await service.loginSms(phone: smsPhone, code: code, username: smsUsername, sid: smsSid, account: studentId, password: pendingPassword)
            account = service.snapshot()
            needsSms = false
            smsPhone = ""
            pendingPassword = ""
            message = nil
            isError = false
        }
        if account.loggedIn { await loadActivities(reset: true) }
    }

    func logout() {
        service.logout()
        PocketSiteData.removeLegacy()
        account = service.snapshot()
        activities = []
        activitiesMore = false
        needsSms = false
        smsPhone = ""
        smsUsername = ""
        smsSid = ""
        pendingPassword = ""
        message = nil
        isError = false
    }

    func ensureActivities() async {
        guard activities.isEmpty else { return }
        await loadActivities(reset: true)
    }

    func loadActivities(reset: Bool) async {
        guard account.loggedIn else { return }
        if reset { activityPage = 0 }
        let page = activityPage + 1
        let title = query.trimmingCharacters(in: .whitespacesAndNewlines)
        await run {
            let result = try await service.activities(page: page, title: title)
            activityPage = page
            activities = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(activities, with: result.items, by: \.id)
            activitiesMore = result.hasMore(loaded: activities.count, lastBatch: result.items.count, limit: 20)
            message = nil
            isError = false
        }
    }

    private func run(_ work: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await work()
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
            isError = true
            syncAccount()
        }
    }
}

struct PocketHomeView: View {
    var handlesLinks = false
    var onOpenRoute: (PocketRoute) -> Void = { _ in }
    @Environment(AppEnvironment.self) private var env
    @State private var model: PocketModel?
    @State private var tab = 0
    @State private var requestedId: Int64?
    @State private var showLinkSheet = false
    @State private var linkInput = ""
    @State private var linkError: String?
    @State private var modalTarget: PocketModalTarget?

    var body: some View {
        Group {
            if let model {
                pocketBody(model)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(NishiTheme.canvasBackground)
            }
        }
        .navigationTitle("PU 口袋")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if model == nil { prepareModel() }
            if handlesLinks, let id = env.pendingPocketActivityId { openLink(id) }
        }
        .onAppear {
            model?.syncAccount()
        }
        .onChange(of: env.sessionEpoch) { _, _ in prepareModel() }
        .onChange(of: env.pendingPocketActivityId) { _, id in
            if handlesLinks, let id { openLink(id) }
        }
        .sheet(isPresented: $showLinkSheet) {
            NavigationStack {
                Form {
                    Section {
                        TextField("粘贴 PU 活动链接或微信/QQ 分享文案", text: $linkInput, axis: .vertical)
                            .lineLimit(2...5)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button {
                            let clip = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                            if clip.isEmpty {
                                linkError = "剪贴板为空"
                            } else {
                                linkInput = clip
                                linkError = nil
                            }
                        } label: {
                            Label("粘贴剪贴板内容", systemImage: "doc.on.clipboard")
                        }
                    } footer: {
                        Text("支持 h5.pocketuni.net、puapp://、nishi:// 或包含活动链接的整段分享文字。")
                    }
                    if let linkError {
                        Section {
                            Text(linkError)
                                .font(.footnote)
                                .foregroundStyle(NishiTheme.signalRed)
                        }
                    }
                }
                .navigationTitle("通过链接打开活动")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { showLinkSheet = false }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("打开") {
                            if let id = PocketLinks.extractActivityId(linkInput) {
                                linkError = nil
                                showLinkSheet = false
                                NishiHaptics.selection()
                                onOpenRoute(.detail(id))
                            } else {
                                linkError = "未识别到有效的 PU 活动链接"
                            }
                        }
                        .disabled(linkInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
            .presentationDetents([.medium])
        }
        .fullScreenCover(item: $modalTarget) { target in
            switch target {
            case .credit:
                PocketCreditModalView()
            case .web(let title, let url):
                NavigationStack {
                    PocketWebPageView(title: title, url: url)
                }
            }
        }
    }

    private func prepareModel() {
        let next = PocketModel(service: env.pocketService, demo: env.isDemoMode)
        next.bind(academicStudentId(env))
        model = next
    }

    private func openLink(_ id: Int64) {
        guard env.pendingPocketActivityId == id else { return }
        guard model != nil else {
            requestedId = id
            return
        }
        env.consumePocketActivity()
        if model?.account.loggedIn == true {
            requestedId = nil
            onOpenRoute(.detail(id))
        } else {
            requestedId = id
        }
    }

    private func presentLinkSheet() {
        linkError = nil
        linkInput = ""
        showLinkSheet = true
    }

    private func openPocketPage(_ page: PocketWebPage) {
        if page.code == "apply" || PocketLinks.isCreditApplyWebUrl(page.url) {
            modalTarget = .credit
        } else {
            modalTarget = .web(title: page.name, url: page.url)
        }
    }

    @ViewBuilder
    private func pocketBody(_ model: PocketModel) -> some View {
        if model.account.loggedIn {
            VStack(spacing: 0) {
                Picker("PU 口袋", selection: $tab) {
                    Text("第二课堂").tag(0)
                    Text("我的").tag(1)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                if tab == 0 {
                    PocketActivityHome(model: model, onOpenLinkSheet: presentLinkSheet, onOpenPage: openPocketPage)
                } else {
                    PocketMineHome(account: model.account, onOpenPage: openPocketPage)
                }
            }
            .background(NishiTheme.canvasBackground)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        NishiHaptics.selection()
                        presentLinkSheet()
                    } label: {
                        Image(systemName: "link")
                    }
                    .accessibilityLabel("通过链接打开活动")

                    Button("退出") {
                        NishiHaptics.impact(.light)
                        model.logout()
                    }
                }
            }
        } else {
            PocketLoginView(model: model, studentId: academicStudentId(env), openingShared: requestedId != nil) {
                if let requestedId {
                    self.requestedId = nil
                    onOpenRoute(.detail(requestedId))
                }
            }
        }
    }
}

private struct PocketLoginView: View {
    @Bindable var model: PocketModel
    let studentId: String
    let openingShared: Bool
    let onLoggedIn: () -> Void
    @State private var password = ""
    @State private var code = ""
    @State private var reveal = false
    @State private var account = ""

    var body: some View {
        Form {
            Section {
                LabeledContent("学校", value: PocketIdentity.schoolName)
                TextField("学号或手机号", text: $account)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .disabled(model.needsSms || model.busy)
            } footer: {
                Text(openingShared ? "输入密码后会打开分享的这场活动。" : "学校固定为郑州师范学院。学号默认是教务学号，可以改成 PU 口袋账号，再填密码。")
            }
            if model.demo {
                Section {
                    NishiEmptyState(systemName: "wifi.slash", title: "离线演示", message: "演示模式不连接 PU 口袋")
                }
            } else if model.needsSms {
                Section("短信验证") {
                    Text("验证码将发到 \(masked(model.smsPhone))")
                        .font(.footnote)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    TextField("短信验证码", text: $code)
                        .keyboardType(.numberPad)
                    Button("发送验证码") { Task { await model.sendCode() } }
                        .disabled(model.busy)
                    Button("验证并登录") {
                        Task {
                            await model.submitSms(studentId: account.trimmingCharacters(in: .whitespacesAndNewlines), code: code)
                            if model.account.loggedIn { onLoggedIn() }
                        }
                    }
                    .disabled(model.busy || code.count < 4)
                    Button("返回账号密码登录", role: .cancel) {
                        code = ""
                        model.cancelSms()
                    }
                    .disabled(model.busy)
                }
            } else {
                Section {
                    HStack {
                        Group {
                            if reveal {
                                TextField("PU 口袋密码", text: $password)
                            } else {
                                SecureField("PU 口袋密码", text: $password)
                            }
                        }
                        .textContentType(.password)
                        Button {
                            reveal.toggle()
                        } label: {
                            Image(systemName: reveal ? "eye.slash" : "eye")
                        }
                        .accessibilityLabel(reveal ? "隐藏密码" : "显示密码")
                    }
                    Button {
                        NishiHaptics.impact(.light)
                        Task {
                            await model.login(account: account.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
                            if model.account.loggedIn {
                                password = ""
                                onLoggedIn()
                            }
                        }
                    } label: {
                        Group {
                            if model.busy { ProgressView() } else { Text("登录") }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .disabled(model.busy || account.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.isEmpty)
                } footer: {
                    Text("密码只用本机钥匙串保存，不会上传到泥石的服务器。")
                }
            }
            if let message = model.message {
                Section { NishiBanner(text: message, tint: model.isError ? NishiTheme.signalRed : NishiTheme.signalGreen) }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .onAppear {
            if account.isEmpty { account = studentId }
        }
    }
}

private struct PocketActivityHome: View {
    @Bindable var model: PocketModel
    let onOpenLinkSheet: () -> Void
    let onOpenPage: (PocketWebPage) -> Void

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                quickDock
                    .padding(.horizontal, 16)

                serviceStrip

                if let message = model.message {
                    NishiBanner(text: message, tint: model.isError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                        .padding(.horizontal, 16)
                }

                VStack(alignment: .leading, spacing: 10) {
                    NishiSectionHeader(
                        title: model.query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "校园活动" : "搜索结果",
                        trailing: model.activities.isEmpty ? nil : "\(model.activities.count) 场"
                    )
                    if model.activities.isEmpty && model.busy {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 36)
                    } else if model.activities.isEmpty {
                        NishiEmptyState(systemName: "calendar.badge.exclamationmark", title: "暂无活动", message: "换个关键词搜索，或下拉刷新。")
                            .nishiCard(cornerRadius: 16)
                    } else {
                        ForEach(model.activities) { activity in
                            NavigationLink(value: PocketRoute.detail(activity.id)) {
                                PocketActivityCard(activity: activity)
                            }
                            .buttonStyle(.plain)
                        }
                        if model.activitiesMore {
                            Button {
                                Task { await model.loadActivities(reset: false) }
                            } label: {
                                Group {
                                    if model.busy {
                                        ProgressView()
                                    } else {
                                        Text("加载更多活动")
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(NishiTheme.accentBlue)
                                    }
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .nishiCard(cornerRadius: 14)
                            }
                            .buttonStyle(.plain)
                            .disabled(model.busy)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.top, 6)
            .padding(.bottom, 24)
        }
        .background(NishiTheme.canvasBackground)
        .searchable(text: $model.query, prompt: "搜索活动名称")
        .onSubmit(of: .search) { Task { await model.loadActivities(reset: true) } }
        .onChange(of: model.query) { oldValue, newValue in
            if !oldValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
                newValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Task { await model.loadActivities(reset: true) }
            }
        }
        .refreshable { await model.loadActivities(reset: true) }
        .task { await model.ensureActivities() }
    }

    private var quickDock: some View {
        HStack(spacing: 4) {
            dockItem("二课部落", "person.3.fill", NishiTheme.signalIndigo, .tribes)
            dockItem("活动日历", "calendar", NishiTheme.accentBlue, .calendar)
            dockItem("扫码签到", "qrcode.viewfinder", NishiTheme.signalGreen, .scan)
            dockItem("我的活动", "list.bullet.rectangle.portrait.fill", NishiTheme.signalOrange, .mine(PocketMine.upcoming.rawValue))
            dockItem("消息", "bell.fill", NishiTheme.signalRed, .messages)
        }
        .padding(.vertical, 12)
        .padding(.horizontal, 6)
        .nishiCard(cornerRadius: 18)
    }

    private func dockItem(_ title: String, _ icon: String, _ tint: Color, _ route: PocketRoute) -> some View {
        NavigationLink(value: route) {
            VStack(spacing: 6) {
                NishiIconBadge(systemName: icon, tint: tint, size: 38)
                Text(title)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
    }

    private var serviceStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Button {
                    NishiHaptics.selection()
                    onOpenLinkSheet()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "link")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(NishiTheme.signalGreen)
                        Text("粘贴链接")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .nishiCard(cornerRadius: 20)
                }
                .buttonStyle(.plain)

                ForEach(pocketH5Pages()) { page in
                    let meta = pocketH5Meta(page.code)
                    Button {
                        NishiHaptics.selection()
                        onOpenPage(page)
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: meta.icon)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(meta.tint)
                            Text(page.name)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(NishiTheme.inkPrimary)
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .nishiCard(cornerRadius: 20)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
        }
    }
}

private struct PocketMineHome: View {
    @Environment(AppEnvironment.self) private var env
    let account: PocketAccountSnapshot
    let onOpenPage: (PocketWebPage) -> Void
    @State private var stats = PocketStats()
    @State private var message: String?

    private var displayName: String {
        if !account.realname.isEmpty { return account.realname }
        if !account.userName.isEmpty { return account.userName }
        return "PU 同学"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 14) {
                    NishiMonogramAvatar(name: displayName, isSignedIn: true, size: 52)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(displayName)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        Text([PocketIdentity.schoolName, account.studentId.isEmpty ? account.userName : account.studentId]
                            .filter { !$0.isEmpty }
                            .joined(separator: " · "))
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer()
                }
                .padding(14)
                .nishiCard(cornerRadius: 18)

                if let message {
                    NishiBanner(text: message, tint: NishiTheme.signalRed)
                }

                HStack(alignment: .top, spacing: 10) {
                    NishiStatTile(title: "实践学时", value: stats.credit.isEmpty ? "--" : stats.credit, subtitle: "第二课堂", icon: "graduationcap.fill", tint: NishiTheme.signalIndigo)
                    NishiStatTile(title: "诚信度", value: stats.cx.isEmpty ? "--" : stats.cx, subtitle: "当前评级", icon: "checkmark.seal.fill", tint: NishiTheme.signalTeal)
                    NishiStatTile(title: "PU 银豆", value: stats.puAmount.isEmpty ? "--" : stats.puAmount, subtitle: "账户余额", icon: "bitcoinsign.circle.fill", tint: NishiTheme.signalOrange)
                }

                VStack(alignment: .leading, spacing: 8) {
                    NishiSectionHeader(title: "待办事项")
                    HStack(spacing: 10) {
                        todoTile("待签到", count: stats.signIn, icon: "location.fill", tint: NishiTheme.signalGreen, route: .todo("signInTodo"))
                        todoTile("待签退", count: stats.signOut, icon: "flag.checkered", tint: NishiTheme.signalOrange, route: .todo("signOutTodo"))
                        todoTile("待评价", count: stats.evaluate, icon: "star.bubble.fill", tint: NishiTheme.accentBlue, route: .todo("evaluate"))
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    NishiSectionHeader(title: "我的活动")
                    VStack(spacing: 0) {
                        ForEach(Array(PocketMine.allCases.enumerated()), id: \.element.id) { idx, item in
                            NavigationLink(value: PocketRoute.mine(item.rawValue)) {
                                NishiSettingRow(
                                    icon: mineIcon(item),
                                    tint: mineTint(item),
                                    title: item.title,
                                    showsChevron: true
                                )
                                .padding(.horizontal, 14)
                                .padding(.vertical, 11)
                            }
                            .buttonStyle(.plain)
                            Divider().padding(.leading, 56)
                            if idx == PocketMine.allCases.count - 1 {
                                NavigationLink(value: PocketRoute.collects) {
                                    NishiSettingRow(
                                        icon: "star.fill",
                                        tint: NishiTheme.signalOrange,
                                        title: "我的收藏",
                                        showsChevron: true
                                    )
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 11)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .nishiCard(cornerRadius: 16)
                }

                VStack(alignment: .leading, spacing: 8) {
                    NishiSectionHeader(title: "第二课堂与服务")
                    VStack(spacing: 0) {
                        settingLink("二课部落", icon: "person.3.fill", tint: NishiTheme.signalIndigo, route: .tribes)
                        Divider().padding(.leading, 56)
                        settingLink("活动日历", icon: "calendar", tint: NishiTheme.accentBlue, route: .calendar)
                        Divider().padding(.leading, 56)
                        settingLink("扫码签到", icon: "qrcode.viewfinder", tint: NishiTheme.signalGreen, route: .scan)
                        Divider().padding(.leading, 56)
                        settingLink("消息通知", icon: "bell.fill", tint: NishiTheme.signalRed, route: .messages)
                        ForEach(pocketH5Pages()) { page in
                            let meta = pocketH5Meta(page.code)
                            Divider().padding(.leading, 56)
                            Button {
                                NishiHaptics.selection()
                                onOpenPage(page)
                            } label: {
                                NishiSettingRow(icon: meta.icon, tint: meta.tint, title: page.name, showsChevron: true)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 11)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .nishiCard(cornerRadius: 16)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 6)
            .padding(.bottom, 24)
        }
        .background(NishiTheme.canvasBackground)
        .refreshable { await loadStats() }
        .task { await loadStats() }
    }

    private func todoTile(_ title: String, count: Int, icon: String, tint: Color, route: PocketRoute) -> some View {
        NavigationLink(value: route) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    NishiIconBadge(systemName: icon, tint: count > 0 ? tint : NishiTheme.inkTertiary, size: 26)
                    Spacer()
                    Text("\(count)")
                        .font(.title3.weight(.bold))
                        .monospacedDigit()
                        .foregroundStyle(count > 0 ? tint : NishiTheme.inkTertiary)
                }
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .nishiCard(cornerRadius: 14)
        }
        .buttonStyle(.plain)
    }

    private func settingLink(_ title: String, icon: String, tint: Color, route: PocketRoute) -> some View {
        NavigationLink(value: route) {
            NishiSettingRow(icon: icon, tint: tint, title: title, showsChevron: true)
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
        }
        .buttonStyle(.plain)
    }

    private func mineIcon(_ item: PocketMine) -> String {
        switch item {
        case .upcoming: "clock.fill"
        case .running: "flame.fill"
        case .review: "hourglass"
        case .finished: "checkmark.circle.fill"
        case .done: "rosette"
        }
    }

    private func mineTint(_ item: PocketMine) -> Color {
        switch item {
        case .upcoming: NishiTheme.accentBlue
        case .running: NishiTheme.signalGreen
        case .review: NishiTheme.signalOrange
        case .finished: NishiTheme.signalTeal
        case .done: NishiTheme.signalIndigo
        }
    }

    private func loadStats() async {
        do {
            stats = try await env.pocketService.stats()
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketActivityCard: View {
    let activity: PocketActivity

    var body: some View {
        PocketActivityRow(activity: activity, showChevron: true)
            .padding(14)
            .nishiCard(cornerRadius: 16)
    }
}

struct PocketActivityRow: View {
    let activity: PocketActivity
    var showChevron = false

    private var statusTint: Color { pocketStatusTint(activity.statusName) }

    private var capacityRatio: Double? {
        guard let joined = Double(activity.joinUserCount),
              let allowed = Double(activity.allowUserCount),
              allowed > 0 else { return nil }
        return min(max(joined / allowed, 0), 1)
    }

    private var capacityTint: Color {
        guard let ratio = capacityRatio else { return NishiTheme.accentBlue }
        if ratio >= 0.98 { return NishiTheme.signalRed }
        if ratio >= 0.8 { return NishiTheme.signalOrange }
        return statusTint
    }

    var body: some View {
        HStack(alignment: .top, spacing: 11) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    if !activity.statusName.isEmpty {
                        NishiStatusPill(text: activity.statusName, tint: statusTint)
                    }
                    if pocketNonZero(activity.credit) {
                        NishiStatusPill(text: "+\(activity.credit) 学时", tint: NishiTheme.signalIndigo)
                    }
                    if pocketNonZero(activity.puAmount) {
                        NishiStatusPill(text: "+\(activity.puAmount) 银豆", tint: NishiTheme.signalOrange)
                    }
                    Spacer(minLength: 4)
                    if showChevron {
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }

                Text(activity.name)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)

                VStack(alignment: .leading, spacing: 3) {
                    if !activity.startTime.isEmpty {
                        HStack(spacing: 5) {
                            Image(systemName: "clock")
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkTertiary)
                            Text(pocketShortTime(activity.startTime))
                                .font(.caption)
                                .monospacedDigit()
                                .foregroundStyle(NishiTheme.inkSecondary)
                                .lineLimit(1)
                        }
                    }
                    if !activity.address.isEmpty {
                        HStack(spacing: 5) {
                            Image(systemName: "mappin.and.ellipse")
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkTertiary)
                            Text(activity.address)
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                                .lineLimit(1)
                        }
                    }
                }

                if let headcount {
                    HStack(spacing: 8) {
                        if let ratio = capacityRatio {
                            ProgressView(value: ratio)
                                .tint(capacityTint)
                        }
                        Text(headcount)
                            .font(.caption2.weight(.medium))
                            .monospacedDigit()
                            .foregroundStyle(capacityRatio != nil && capacityRatio! >= 0.8 ? capacityTint : NishiTheme.inkTertiary)
                            .fixedSize()
                    }
                }
            }
        }
        .padding(.leading, 10)
        .overlay(alignment: .leading) {
            Capsule()
                .fill(statusTint)
                .frame(width: 3.5)
                .padding(.vertical, 2)
        }
    }

    private var headcount: String? {
        guard !activity.joinUserCount.isEmpty else { return nil }
        if activity.allowUserCount.isEmpty { return "\(activity.joinUserCount) 人" }
        return "\(activity.joinUserCount)/\(activity.allowUserCount) 人"
    }
}

@MainActor
enum PocketWrite {
    /// Never replay a write to recover a failed read. Report acceptance before waiting on the read.
    static func submit<T>(
        write: () async throws -> String,
        accepted: (String) -> Void,
        read: () async throws -> T
    ) async throws -> T? {
        let message = try await write()
        accepted(message)
        return try? await read()
    }

    static func uncertain(_ error: Error) -> Bool {
        if let known = error as? PocketError { return known.isTransient }
        return true
    }
}

struct PocketDetailView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    let id: Int64
    @State private var detail: PocketActivityDetail?
    @State private var busy = false
    @State private var message: String?
    @State private var isError = false
    @State private var showSign = false
    @State private var signOut = false
    @State private var showEvaluate = false
    @State private var star = 5
    @State private var comment = ""
    @State private var showReason = false
    @State private var reason = ""
    @State private var showCancelConfirm = false
    @State private var needsRecheck = false

    var body: some View {
        Group {
            if let detail {
                VStack(spacing: 0) {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            heroHeader(detail)
                            if detail.endAtMillis > 0 {
                                countdownCard(detail)
                            }
                            metricsRow(detail)
                            quickActionBar(detail)
                                .disabled(needsRecheck || busy)
                            scheduleCard(detail)
                            signRuleCard(detail)
                            detailStory(detail)
                            organizerCard(detail)
                        }
                        .padding(16)
                    }
                    if let message {
                        NishiBanner(text: message, tint: isError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                    if needsRecheck {
                        Button("仅刷新活动详情") { Task { await reload() } }
                            .disabled(busy).padding()
                    } else {
                        stickyActionBar(detail)
                    }
                }
            } else if busy {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(spacing: 12) {
                    NishiEmptyState(systemName: "exclamationmark.triangle", title: "活动没有打开", message: message ?? "请稍后重试")
                    Button("重试") { Task { await reload() } }
                        .buttonStyle(.bordered)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("活动详情")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Task { await reload() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .disabled(busy)
                .accessibilityLabel("刷新活动详情")
            }
        }
        .task { await reload() }
        .sheet(isPresented: $showSign) {
            PocketSignSheet(startsAsSignOut: signOut) { event, place in
                showSign = false
                Task { await perform(event, address: place) }
            }
        }
        .sheet(isPresented: $showEvaluate) {
            NavigationStack {
                Form {
                    Stepper("\(star) 星", value: $star, in: 1...5)
                    TextField("评价", text: $comment, axis: .vertical)
                    Button("提交") {
                        showEvaluate = false
                        Task { await perform("evaluate", star: star, content: comment) }
                    }
                }
                .navigationTitle("评价")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("关闭") { showEvaluate = false }
                    }
                }
            }
            .presentationDetents([.medium])
        }
        .alert("确定取消报名？", isPresented: $showCancelConfirm) {
            Button("确定取消", role: .destructive) { Task { await perform("cancel") } }
            Button("再想想", role: .cancel) {}
        } message: {
            Text(detail?.name ?? "")
        }
        .alert("取消申请", isPresented: $showReason) {
            TextField("原因", text: $reason)
            Button("提交") { Task { await perform("cancel_apply", reason: reason) } }
            Button("取消", role: .cancel) {}
        }
    }

    private func heroHeader(_ detail: PocketActivityDetail) -> some View {
        let statusTint = pocketStatusTint(detail.statusName)
        return HStack(alignment: .top, spacing: 14) {
            if detail.logoUrl.hasPrefix("https://"), let url = URL(string: detail.logoUrl) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        coverPlaceholder(tint: statusTint)
                    }
                }
                .frame(width: 72, height: 72)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            } else {
                coverPlaceholder(tint: statusTint)
                    .frame(width: 72, height: 72)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(detail.name)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                tagRow(detail)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(
                colors: [
                    statusTint.opacity(colorScheme == .dark ? 0.16 : 0.09),
                    Color.clear,
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 18, style: .continuous)
        )
        .nishiCard(cornerRadius: 18)
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(statusTint.opacity(0.22), lineWidth: 0.75)
        )
    }

    private func coverPlaceholder(tint: Color) -> some View {
        ZStack {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(tint.opacity(0.14))
            Image(systemName: "text.book.closed.fill")
                .font(.title2.weight(.semibold))
                .foregroundStyle(tint)
        }
    }

    private func countdownCard(_ detail: PocketActivityDetail) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let now = Int64(context.date.timeIntervalSince1970 * 1000)
            let ended = now >= detail.endAtMillis
            let tint = ended ? NishiTheme.inkTertiary : NishiTheme.signalIndigo
            HStack(spacing: 10) {
                NishiIconBadge(systemName: ended ? "checkmark.circle.fill" : "timer", tint: tint, size: 30)
                Text(ended ? "活动状态" : "距离活动结束")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(NishiTheme.inkSecondary)
                Spacer()
                Text(pocketCountdownText(endAtMillis: detail.endAtMillis, nowMillis: now))
                    .font(.headline.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(tint)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .nishiCard(cornerRadius: 16)
        }
    }

    private func metricsRow(_ detail: PocketActivityDetail) -> some View {
        let creditVal = detail.credit.isEmpty ? "--" : detail.credit
        let joinVal: String = {
            if detail.joinUserCount.isEmpty && detail.allowUserCount.isEmpty { return "--" }
            if detail.allowUserCount.isEmpty { return detail.joinUserCount }
            return "\(detail.joinUserCount.isEmpty ? "0" : detail.joinUserCount)/\(detail.allowUserCount)"
        }()
        let signSubtitle = detail.signInUserCount.isEmpty ? "当前人数" : "已签 \(detail.signInUserCount) · 退 \(detail.signOutUserCount.isEmpty ? "0" : detail.signOutUserCount)"
        let thirdTitle = pocketNonZero(detail.puAmount) ? "PU 银豆" : (detail.averageStar.isEmpty ? "PU 银豆" : "活动评分")
        let thirdVal = pocketNonZero(detail.puAmount) ? detail.puAmount : (detail.averageStar.isEmpty ? "0" : "\(detail.averageStar) ★")
        let thirdSub = pocketNonZero(detail.puAmount) ? "完成可获" : (detail.averageStar.isEmpty ? "暂无奖励" : "综合评分")
        let thirdIcon = pocketNonZero(detail.puAmount) ? "bitcoinsign.circle.fill" : "star.fill"
        return HStack(spacing: 10) {
            NishiStatTile(title: "实践学时", value: creditVal, subtitle: detail.duration.isEmpty ? "二课学时" : detail.duration, icon: "graduationcap.fill", tint: NishiTheme.signalIndigo)
            NishiStatTile(title: "报名人数", value: joinVal, subtitle: signSubtitle, icon: "person.2.fill", tint: NishiTheme.accentBlue)
            NishiStatTile(title: thirdTitle, value: thirdVal, subtitle: thirdSub, icon: thirdIcon, tint: NishiTheme.signalOrange)
        }
    }

    private func quickActionBar(_ detail: PocketActivityDetail) -> some View {
        HStack(spacing: 4) {
            NavigationLink(value: PocketRoute.notices(detail.id)) {
                actionTile("megaphone.fill", "活动公告", NishiTheme.accentBlue)
            }
            .buttonStyle(.plain)

            Button {
                NishiHaptics.selection()
                signOut = false
                showSign = true
            } label: {
                actionTile("checkmark.seal.fill", "现场签到", NishiTheme.signalGreen)
            }
            .buttonStyle(.plain)

            NavigationLink(value: PocketRoute.signLog(detail.id)) {
                actionTile("list.clipboard.fill", "签到记录", NishiTheme.signalIndigo)
            }
            .buttonStyle(.plain)

            NavigationLink(value: PocketRoute.members(detail.id)) {
                actionTile("person.3.fill", "全部成员", NishiTheme.signalOrange)
            }
            .buttonStyle(.plain)
        }
        .padding(.vertical, 12)
        .padding(.horizontal, 6)
        .nishiCard(cornerRadius: 16)
    }

    private func actionTile(_ symbol: String, _ title: String, _ tint: Color) -> some View {
        VStack(spacing: 6) {
            NishiIconBadge(systemName: symbol, tint: tint, size: 36)
            Text(title)
                .font(.caption2.weight(.medium))
                .foregroundStyle(NishiTheme.inkPrimary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func scheduleCard(_ detail: PocketActivityDetail) -> some View {
        let rows: [(String, String, String)] = [
            ("calendar", "活动时间", pocketTimeRange(detail.startTime, detail.endTime)),
            ("clock.badge.checkmark", "报名时间", pocketTimeRange(detail.joinStartTime, detail.joinEndTime)),
            ("hourglass", "活动时长", detail.duration),
            ("mappin.and.ellipse", "活动地点", detail.address),
            ("person.crop.rectangle.stack", "报名范围", detail.joinScope),
        ].filter { !$0.2.isEmpty }
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                NishiSectionHeader(title: "时间与地点")
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { idx, row in
                        if idx > 0 { Divider().padding(.leading, 26) }
                        infoRow(icon: row.0, title: row.1, value: row.2)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 16)
            }
        }
    }

    @ViewBuilder
    private func signRuleCard(_ detail: PocketActivityDetail) -> some View {
        let rows: [(String, String, String)] = [
            ("qrcode.viewfinder", "签到方式", detail.signTypeName),
            ("clock", "签到开始", pocketShortTime(detail.signStartTime)),
            ("location.fill", "签到地点", detail.signInAddress),
            ("clock.arrow.circlepath", "签退开始", pocketShortTime(detail.signOutStartTime)),
            ("mappin.circle", "签退地点", detail.signOutAddress),
            ("checkmark.shield", "签退要求", detail.signOutRule),
            ("info.circle", "取消规则", detail.ruleName),
        ].filter { !$0.2.isEmpty }
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                NishiSectionHeader(title: "签到与规则")
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { idx, row in
                        if idx > 0 { Divider().padding(.leading, 26) }
                        infoRow(icon: row.0, title: row.1, value: row.2)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 16)
            }
        }
    }

    @ViewBuilder
    private func detailStory(_ detail: PocketActivityDetail) -> some View {
        if !detail.newsTitle.isEmpty || !detail.newsContent.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                NishiSectionHeader(title: "最新公告")
                VStack(alignment: .leading, spacing: 4) {
                    if !detail.newsTitle.isEmpty {
                        Text(detail.newsTitle)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                    }
                    if !detail.newsContent.isEmpty {
                        Text(detail.newsContent)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                            .lineSpacing(3)
                    }
                }
                .padding(.leading, 10)
                .overlay(alignment: .leading) {
                    Capsule()
                        .fill(NishiTheme.accentBlue)
                        .frame(width: 3)
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 16)
            }
        }
        if !detail.content.isEmpty || !detail.pictures.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                NishiSectionHeader(title: "活动简介")
                VStack(alignment: .leading, spacing: 10) {
                    if !detail.content.isEmpty {
                        Text(detail.content)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkPrimary)
                            .lineSpacing(4)
                    }
                    ForEach(detail.pictures, id: \.self) { picture in
                        if picture.hasPrefix("https://"), let url = URL(string: picture) {
                            AsyncImage(url: url) { phase in
                                if let image = phase.image {
                                    image.resizable().scaledToFit()
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 16)
            }
        }
    }

    @ViewBuilder
    private func organizerCard(_ detail: PocketActivityDetail) -> some View {
        let rows: [(String, String, String)] = [
            ("building.2.fill", "主办方", detail.creatorName),
            ("phone.fill", "联系人", detail.contact),
        ].filter { !$0.2.isEmpty }
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                NishiSectionHeader(title: "主办信息")
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { idx, row in
                        if idx > 0 { Divider().padding(.leading, 26) }
                        infoRow(icon: row.0, title: row.1, value: row.2)
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .nishiCard(cornerRadius: 16)
            }
        }
    }

    private func stickyActionBar(_ detail: PocketActivityDetail) -> some View {
        let isDestructive = detail.actionEvent == "cancel" || detail.actionEvent == "cancel_apply"
        let isSignAction = detail.actionEvent == "signIn" || detail.actionEvent == "signOut"
        let ctaTint: Color = if !detail.actionEnabled {
            NishiTheme.inkTertiary
        } else if isDestructive {
            NishiTheme.signalRed
        } else if isSignAction {
            NishiTheme.signalGreen
        } else {
            NishiTheme.accentBlue
        }
        return VStack(spacing: 0) {
            Divider()
            HStack(spacing: 12) {
                Button {
                    NishiHaptics.impact(.light)
                    Task { await perform(detail.collected ? "cancelCollect" : "collect") }
                } label: {
                    VStack(spacing: 2) {
                        Image(systemName: detail.collected ? "star.fill" : "star")
                            .font(.body.weight(.semibold))
                        Text(detail.collected ? "已藏" : "收藏")
                            .font(.caption2.weight(.medium))
                    }
                    .foregroundStyle(detail.collected ? NishiTheme.signalOrange : NishiTheme.inkSecondary)
                    .frame(width: 54, height: 48)
                    .background(
                        (detail.collected ? NishiTheme.signalOrange.opacity(0.14) : NishiTheme.secondarySurface),
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                    )
                }
                .buttonStyle(.plain)
                .disabled(busy)

                Button {
                    handle(detail)
                } label: {
                    HStack(spacing: 6) {
                        if busy {
                            ProgressView()
                                .tint(.white)
                        }
                        Text(detail.actionLabel)
                            .font(.body.weight(.semibold))
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(
                        ctaTint.opacity(detail.actionEnabled && !busy ? 1 : 0.45),
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                    )
                }
                .buttonStyle(.plain)
                .disabled(!detail.actionEnabled || busy)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(NishiTheme.cardBackground)
        }
    }

    private func tagRow(_ detail: PocketActivityDetail) -> some View {
        let tags: [(String, Color)] = [
            (detail.statusName, pocketStatusTint(detail.statusName)),
            (detail.needAudit ? "需审核" : "", NishiTheme.signalOrange),
            (detail.levelName, NishiTheme.signalIndigo),
            (detail.categoryName, NishiTheme.signalTeal),
        ].filter { !$0.0.isEmpty }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(Array(tags.enumerated()), id: \.offset) { _, tag in
                    NishiStatusPill(text: tag.0, tint: tag.1)
                }
            }
        }
    }

    private func infoRow(icon: String, title: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .font(.caption.weight(.semibold))
                .foregroundStyle(NishiTheme.inkTertiary)
                .frame(width: 16, alignment: .center)
                .padding(.top, 2)
            Text(title)
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkSecondary)
                .frame(width: 68, alignment: .leading)
            Text(value)
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkPrimary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func handle(_ detail: PocketActivityDetail) {
        NishiHaptics.selection()
        switch detail.actionEvent {
        case "cancel":
            showCancelConfirm = true
        case "signIn":
            signOut = false
            showSign = true
        case "signOut":
            signOut = true
            showSign = true
        case "evaluate":
            showEvaluate = true
        case "cancel_apply":
            showReason = true
        default:
            Task { await perform(detail.actionEvent) }
        }
    }

    private func reload() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            detail = try await env.pocketService.activity(id: id)
            needsRecheck = false
            message = nil
            isError = false
        } catch is CancellationError {
            return
        } catch {
            if !needsRecheck {
                message = error.localizedDescription
                isError = true
            }
        }
    }

    private func perform(_ event: String, reason: String = "", address: String = "", star: Int = 5, content: String = "") async {
        guard !busy, !needsRecheck else { return }
        busy = true
        defer { busy = false }
        do {
            let refreshed = try await PocketWrite.submit {
                try await env.pocketService.perform(id: id, event: event, reason: reason, address: address, star: star, content: content)
            } accepted: { result in
                message = result.isEmpty ? "操作成功" : result
                needsRecheck = true
                isError = false
                NishiHaptics.notify(.success)
            } read: {
                try await env.pocketService.activity(id: id)
            }
            if let refreshed {
                detail = refreshed
                needsRecheck = false
            } else {
                message = (message ?? "操作成功") + "，详情刷新失败，请刷新核对，勿重复提交。"
            }
        } catch {
            needsRecheck = PocketWrite.uncertain(error)
            message = needsRecheck ? "操作结果未确认，请刷新活动详情，勿重复提交。" : error.localizedDescription
            isError = true
            NishiHaptics.notify(.error)
        }
    }
}

struct PocketSignSheet: View {
    let startsAsSignOut: Bool
    let submit: (String, String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var signOut: Bool
    @State private var address = ""
    @State private var hint = "正在读取当前位置"
    @State private var locating = true
    @State private var locator = PocketLocator()

    init(startsAsSignOut: Bool, submit: @escaping (String, String) -> Void) {
        self.startsAsSignOut = startsAsSignOut
        self.submit = submit
        _signOut = State(initialValue: startsAsSignOut)
    }

    var body: some View {
        NavigationStack {
            Form {
                Picker("环节", selection: $signOut) {
                    Text("签到").tag(false)
                    Text("签退").tag(true)
                }
                .pickerStyle(.segmented)
                HStack {
                    TextField("地点", text: $address)
                    if locating {
                        ProgressView()
                    } else {
                        Button {
                            Task { await locate(overwrite: true) }
                        } label: {
                            Image(systemName: "location")
                        }
                        .accessibilityLabel("重新定位")
                    }
                }
                Text(hint).font(.footnote).foregroundStyle(NishiTheme.inkSecondary)
                // 允许用户手动输入地点后直接提交，不被室内慢定位卡死。
                Button(signOut ? "确认签退" : "确认签到") {
                    submit(signOut ? "signOut" : "signIn", address)
                }
                .disabled(address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .navigationTitle(signOut ? "签退" : "签到")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") {
                        locator.cancel()
                        dismiss()
                    }
                }
            }
            .task { await locate(overwrite: false) }
            .onDisappear { locator.cancel() }
        }
        .presentationDetents([.medium, .large])
    }

    private func locate(overwrite: Bool) async {
        locating = true
        hint = "正在读取当前位置"
        defer { locating = false }
        do {
            let text = try await locator.address()
            if overwrite || address.isEmpty { address = text }
            hint = "已根据当前位置填入地址，可以修改后再提交。服务器只保存这段文字。"
        } catch is CancellationError {
            return
        } catch {
            hint = error.localizedDescription
        }
    }
}

@MainActor
final class PocketLocator: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var continuation: CheckedContinuation<String, Error>?
    private var timeoutTask: Task<Void, Never>?
    private var isRequesting = false

    func address() async throws -> String {
        cancel()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                self.continuation = continuation
                self.isRequesting = false
                self.manager.delegate = self
                self.manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
                self.timeoutTask = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: 15_000_000_000)
                    guard !Task.isCancelled else { return }
                    self?.fail("定位超时，请到开阔处重试，或手动填写地点。")
                }
                switch self.manager.authorizationStatus {
                case .authorizedAlways, .authorizedWhenInUse:
                    self.requestLocationOnce()
                case .notDetermined:
                    self.manager.requestWhenInUseAuthorization()
                default:
                    self.fail("没有定位权限。可以手动填写地点，或在系统设置里允许泥石使用位置。")
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                self?.cancel()
            }
        }
    }

    func cancel() {
        timeoutTask?.cancel()
        timeoutTask = nil
        isRequesting = false
        if let pending = continuation {
            continuation = nil
            pending.resume(throwing: CancellationError())
        }
    }

    private func requestLocationOnce() {
        guard continuation != nil, !isRequesting else { return }
        isRequesting = true
        manager.requestLocation()
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            guard self.continuation != nil else { return }
            switch status {
            case .authorizedAlways, .authorizedWhenInUse:
                self.requestLocationOnce()
            case .denied, .restricted:
                self.fail("没有定位权限。可以手动填写地点，或在系统设置里允许泥石使用位置。")
            default:
                break
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else {
            Task { @MainActor in
                self.fail("暂时没有定位结果，请到开阔处重试，或手动填写地点。")
            }
            return
        }
        CLGeocoder().reverseGeocodeLocation(location) { marks, _ in
            let text = pocketPlaceText(parts: [
                marks?.first?.administrativeArea,
                marks?.first?.locality,
                marks?.first?.subLocality,
                marks?.first?.thoroughfare,
                marks?.first?.subThoroughfare,
                marks?.first?.name,
            ].compactMap { $0 })
            Task { @MainActor in
                if text.isEmpty {
                    self.fail("已定位，但系统没有解析出地址，请手动填写地点。")
                } else {
                    self.finish(text)
                }
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in
            self.fail("暂时没有定位结果，请到开阔处重试，或手动填写地点。")
        }
    }

    private func finish(_ text: String) {
        timeoutTask?.cancel()
        timeoutTask = nil
        isRequesting = false
        continuation?.resume(returning: text)
        continuation = nil
    }

    private func fail(_ message: String) {
        timeoutTask?.cancel()
        timeoutTask = nil
        isRequesting = false
        continuation?.resume(throwing: PocketError.message(message))
        continuation = nil
    }
}

struct PocketNoticeListView: View {
    @Environment(AppEnvironment.self) private var env
    let id: Int64
    @State private var items: [PocketNotice] = []
    @State private var more = false
    @State private var page = 0
    @State private var message: String?

    var body: some View {
        List {
            if let message, !items.isEmpty {
                Section { NishiBanner(text: message, tint: NishiTheme.signalRed) }
            }
            if items.isEmpty {
                NishiEmptyState(systemName: "megaphone", title: "暂无公告", message: message ?? "主办方还没有发布公告")
            }
            ForEach(items) { notice in
                VStack(alignment: .leading, spacing: 4) {
                    Text(notice.title).font(.headline).foregroundStyle(NishiTheme.inkPrimary)
                    Text([notice.author, notice.time].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(NishiTheme.inkTertiary)
                    if !notice.content.isEmpty {
                        Text(notice.content).font(.subheadline).foregroundStyle(NishiTheme.inkPrimary)
                    }
                }
                .padding(.vertical, 4)
            }
            if more {
                Button("加载更多") { Task { await load(reset: false) } }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("活动公告")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(reset: true) }
        .task { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset { page = 0 }
        let next = page + 1
        do {
            let result = try await env.pocketService.notices(id: id, page: next)
            page = next
            items = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(items, with: result.items, by: \.id)
            more = result.hasMore(loaded: items.count, lastBatch: result.items.count, limit: 20)
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketMemberListView: View {
    @Environment(AppEnvironment.self) private var env
    let id: Int64
    @State private var items: [PocketMember] = []
    @State private var more = false
    @State private var page = 0
    @State private var message: String?

    var body: some View {
        List {
            if let message, !items.isEmpty {
                Section { NishiBanner(text: message, tint: NishiTheme.signalRed) }
            }
            if items.isEmpty {
                NishiEmptyState(systemName: "person.3", title: "暂无成员", message: message ?? "还没有人报名")
            }
            ForEach(items) { member in
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(member.name).font(.headline).foregroundStyle(NishiTheme.inkPrimary)
                        if !member.level.isEmpty {
                            NishiStatusPill(text: member.level, tint: NishiTheme.signalIndigo)
                        }
                    }
                    if !member.meta.isEmpty || !member.signName.isEmpty {
                        Text([member.meta, member.signName].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }
                .padding(.vertical, 4)
            }
            if more {
                Button("加载更多") { Task { await load(reset: false) } }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("全部成员")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(reset: true) }
        .task { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset { page = 0 }
        let next = page + 1
        do {
            let result = try await env.pocketService.members(id: id, page: next)
            page = next
            items = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(items, with: result.items, by: \.id)
            more = result.hasMore(loaded: items.count, lastBatch: result.items.count, limit: 20)
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketSignRecordView: View {
    @Environment(AppEnvironment.self) private var env
    let id: Int64
    @State private var record: PocketSignRecord?
    @State private var message: String?

    var body: some View {
        Group {
            if let record {
                List {
                    ForEach(Array(record.marks.enumerated()), id: \.offset) { _, mark in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(mark.title).font(.headline)
                                Spacer()
                                Text(mark.done ? "已完成" : "未完成")
                                    .font(.caption)
                                    .foregroundStyle(mark.done ? NishiTheme.signalIndigo : NishiTheme.inkTertiary)
                            }
                            if !mark.time.isEmpty { Text("时间  \(mark.time)").font(.subheadline).foregroundStyle(NishiTheme.inkSecondary) }
                            if !mark.address.isEmpty { Text("地点  \(mark.address)").font(.subheadline).foregroundStyle(NishiTheme.inkSecondary) }
                            if !mark.remark.isEmpty { Text("备注  \(mark.remark)").font(.subheadline).foregroundStyle(NishiTheme.inkSecondary) }
                        }
                    }
                    if !record.midways.isEmpty {
                        Section("中途签到") {
                            ForEach(Array(record.midways.enumerated()), id: \.offset) { _, mark in
                                Text([mark.title, mark.time].filter { !$0.isEmpty }.joined(separator: "  "))
                            }
                        }
                    }
                    if record.multi {
                        LabeledContent("多次签到", value: "\(record.multiDone) / \(record.multiTotal)")
                    }
                    Text("签到数据由主办方设定。未记录时间表示该环节尚未完成。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                .scrollContentBackground(.hidden)
            } else if message == nil {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                NishiEmptyState(systemName: "exclamationmark.triangle", title: "签到记录没有打开", message: message ?? "")
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("签到记录")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            do {
                record = try await env.pocketService.signRecord(id: id)
                message = nil
            } catch is CancellationError {
                return
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

enum PocketListKind: Equatable {
    case mine(Int)
    case todo(String)
    case collects
}

struct PocketActivityPage: View {
    @Environment(AppEnvironment.self) private var env
    let title: String
    let kind: PocketListKind
    @State private var activeMineType: Int
    @State private var items: [PocketActivity] = []
    @State private var more = false
    @State private var page = 0
    @State private var busy = false
    @State private var message: String?

    init(title: String, kind: PocketListKind) {
        self.title = title
        self.kind = kind
        if case .mine(let type) = kind {
            _activeMineType = State(initialValue: type)
        } else {
            _activeMineType = State(initialValue: PocketMine.upcoming.rawValue)
        }
    }

    private var isMineList: Bool {
        if case .mine = kind { return true }
        return false
    }

    private var currentTitle: String {
        if isMineList { return PocketMine(rawValue: activeMineType)?.title ?? "我的活动" }
        return title
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                if isMineList {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(PocketMine.allCases) { tab in
                                let selected = activeMineType == tab.rawValue
                                Button(tab.title) {
                                    guard !selected else { return }
                                    NishiHaptics.selection()
                                    activeMineType = tab.rawValue
                                }
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .foregroundStyle(selected ? Color.white : NishiTheme.inkPrimary)
                                .background(selected ? NishiTheme.accentBlue : NishiTheme.cardBackground, in: Capsule())
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
                if let message, !items.isEmpty {
                    NishiBanner(text: message, tint: NishiTheme.signalRed)
                        .padding(.horizontal, 16)
                }
                if items.isEmpty && !busy {
                    NishiEmptyState(systemName: "tray", title: "这里是空的", message: message ?? "暂时没有内容")
                        .nishiCard(cornerRadius: 16)
                        .padding(.horizontal, 16)
                }
                if busy && items.isEmpty {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 36)
                }
                VStack(spacing: 10) {
                    ForEach(items) { activity in
                        NavigationLink(value: PocketRoute.detail(activity.id)) {
                            PocketActivityCard(activity: activity)
                        }
                        .buttonStyle(.plain)
                    }
                    if more {
                        Button {
                            Task { await load(reset: false) }
                        } label: {
                            Text("加载更多")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(NishiTheme.accentBlue)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .nishiCard(cornerRadius: 14)
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.top, 8)
            .padding(.bottom, 24)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle(currentTitle)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(reset: true) }
        .task(id: activeMineType) { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset {
            page = 0
            items = []
            more = false
        }
        let next = page + 1
        busy = true
        defer { busy = false }
        do {
            let result: PocketPage<PocketActivity>
            switch kind {
            case .mine:
                result = try await env.pocketService.myActivities(type: activeMineType, page: next)
            case .todo(let name):
                result = try await env.pocketService.todo(name: name, page: next)
            case .collects:
                result = try await env.pocketService.collects(page: next)
            }
            page = next
            items = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(items, with: result.items, by: \.id)
            more = result.hasMore(loaded: items.count, lastBatch: result.items.count, limit: 20)
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketTribeListView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var items: [PocketTribe] = []
    @State private var query = ""
    @State private var page = 0
    @State private var more = false
    @State private var busy = false
    @State private var message: String?

    var body: some View {
        List {
            if let message, !items.isEmpty {
                Section { NishiBanner(text: message, tint: NishiTheme.signalRed) }
            }
            if items.isEmpty && !busy {
                NishiEmptyState(systemName: "person.3", title: "没有部落", message: message ?? "换个关键词，或下拉重试")
            }
            ForEach(items) { tribe in
                NavigationLink(value: PocketRoute.tribe(tribe.id)) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(tribe.name).font(.body.weight(.semibold)).foregroundStyle(NishiTheme.inkPrimary)
                        let meta = [tribe.typeName, tribe.college, tribe.activeNum.isEmpty ? "" : "活跃 \(tribe.activeNum)"]
                            .filter { !$0.isEmpty }
                            .joined(separator: " · ")
                        if !meta.isEmpty {
                            Text(meta).font(.caption).foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                }
            }
            if more {
                Button("加载更多") { Task { await load(reset: false) } }
                    .disabled(busy)
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("二课部落")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: "搜索部落")
        .onSubmit(of: .search) { Task { await load(reset: true) } }
        .refreshable { await load(reset: true) }
        .task { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset { page = 0 }
        let next = page + 1
        let keyword = query.trimmingCharacters(in: .whitespacesAndNewlines)
        busy = true
        defer { busy = false }
        do {
            let result = try await env.pocketService.tribes(page: next, title: keyword)
            page = next
            items = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(items, with: result.items, by: \.id)
            more = result.hasMore(loaded: items.count, lastBatch: result.items.count, limit: 20)
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketTribeDetailView: View {
    @Environment(AppEnvironment.self) private var env
    let id: Int64
    @State private var detail: PocketTribeDetail?
    @State private var message: String?
    @State private var isError = false
    @State private var busy = false

    var body: some View {
        Group {
            if let detail {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(detail.name).font(.title2.weight(.bold)).foregroundStyle(NishiTheme.inkPrimary)
                        Text([detail.typeName, detail.college].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.subheadline).foregroundStyle(NishiTheme.inkSecondary)
                        if !detail.intro.isEmpty {
                            Text(detail.intro).font(.body).foregroundStyle(NishiTheme.inkPrimary)
                        }
                        if let message { NishiBanner(text: message, tint: isError ? NishiTheme.signalRed : NishiTheme.signalGreen) }
                        Button(label(detail)) { Task { await act(detail) } }
                            .buttonStyle(.borderedProminent)
                            .disabled(busy)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
                }
            } else if busy {
                ProgressView()
            } else {
                VStack(spacing: 12) {
                    NishiEmptyState(systemName: "person.3", title: "部落没有打开", message: message ?? "请稍后重试")
                    Button("重试") { Task { await reload() } }.buttonStyle(.bordered)
                }
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("部落")
        .navigationBarTitleDisplayMode(.inline)
        .task { await reload() }
    }

    private func label(_ detail: PocketTribeDetail) -> String {
        if detail.member { return "退出部落" }
        if detail.pending { return "取消申请" }
        return "申请加入"
    }

    private func act(_ detail: PocketTribeDetail) async {
        busy = true
        defer { busy = false }
        do {
            if detail.member { try await env.pocketService.exitTribe(id: id); message = "已退出" }
            else if detail.pending { try await env.pocketService.cancelTribe(id: id); message = "已取消申请" }
            else { try await env.pocketService.joinTribe(id: id); message = "已提交申请" }
            isError = false
            await reload()
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
            isError = true
        }
    }

    private func reload() async {
        busy = true
        defer { busy = false }
        do {
            detail = try await env.pocketService.tribe(id: id)
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
            isError = true
        }
    }
}

struct PocketMessageListView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var items: [PocketMessage] = []
    @State private var page = 0
    @State private var more = false
    @State private var busy = false
    @State private var expandedId: String?
    @State private var message: String?

    var body: some View {
        List {
            if let message, !items.isEmpty {
                Section { NishiBanner(text: message, tint: NishiTheme.signalRed) }
            }
            if items.isEmpty && !busy {
                NishiEmptyState(systemName: "bell", title: "没有消息", message: message ?? "系统通知和校内通知会显示在这里")
            }
            ForEach(items) { item in
                let expanded = expandedId == item.id
                Button {
                    expandedId = expanded ? nil : item.id
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(item.title).font(.body.weight(.semibold)).foregroundStyle(NishiTheme.inkPrimary)
                            Spacer()
                            if item.isUnread { NishiStatusPill(text: "未读", tint: NishiTheme.signalOrange) }
                        }
                        if !item.content.isEmpty {
                            Text(item.content)
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                                .lineLimit(expanded ? nil : 3)
                        }
                        if !item.time.isEmpty {
                            Text([item.kind == "sys" ? "系统通知" : "校内通知", item.time].joined(separator: " · "))
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                    }
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if more {
                Button("加载更多") { Task { await load(reset: false) } }
                    .disabled(busy)
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("消息")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(reset: true) }
        .task { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset { page = 0 }
        let next = page + 1
        busy = true
        defer { busy = false }
        do {
            let feed = try await env.pocketService.messages(page: next)
            page = next
            items = reset
                ? pocketMergeUnique([], with: feed.items, by: \.id)
                : pocketMergeUnique(items, with: feed.items, by: \.id)
            more = feed.more
            message = nil
        } catch is CancellationError {
            return
        } catch {
            message = error.localizedDescription
        }
    }
}

@MainActor
func academicStudentId(_ env: AppEnvironment) -> String {
    PocketIdentity.academicStudentId(
        scheduleStudentId: env.schedule?.student.studentId,
        teachingAccount: env.keychain.loadString(forKey: KeychainKey.academicAccount)
    )
}

private func pocketTodoTitle(_ name: String) -> String {
    switch name {
    case "signInTodo": "待签到"
    case "signOutTodo": "待签退"
    case "evaluate": "待评价"
    default: "待办"
    }
}

private func masked(_ phone: String) -> String {
    guard phone.count >= 7 else { return phone }
    let start = phone.index(phone.startIndex, offsetBy: 3)
    let end = phone.index(phone.startIndex, offsetBy: min(7, phone.count))
    return phone.replacingCharacters(in: start..<end, with: "****")
}
