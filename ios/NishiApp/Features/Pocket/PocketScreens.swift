import NishiCore
import Observation
import SwiftUI

enum PocketRoute: Hashable {
    case detail(Int64)
    case tribes
    case tribe(Int64)
    case messages
    case mine(Int)
    case todo(String)
    case collects
}

private enum PocketMine: Int, CaseIterable, Identifiable {
    case review = 5, upcoming = 1, running = 2, finished = 3, done = 4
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
        account = service.snapshot()
        if !account.loggedIn {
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
            }
        }
        if account.loggedIn { await loadActivities(reset: true) }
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
            pendingPassword = ""
            message = nil
        }
        if account.loggedIn { await loadActivities(reset: true) }
    }

    func logout() {
        service.logout()
        account = service.snapshot()
        activities = []
        activitiesMore = false
        needsSms = false
        message = nil
    }

    func loadActivities(reset: Bool) async {
        guard account.loggedIn else { return }
        if reset { activityPage = 0 }
        let page = activityPage + 1
        let title = query.trimmingCharacters(in: .whitespacesAndNewlines)
        await run {
            let result = try await service.activities(page: page, title: title)
            activityPage = page
            activities = reset ? result.items : activities + result.items
            activitiesMore = result.hasMore(loaded: activities.count, lastBatch: result.items.count, limit: 20)
        }
    }

    private func run(_ work: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await work()
        } catch {
            message = error.localizedDescription
            isError = true
            account = service.snapshot()
        }
    }
}

struct PocketHomeView: View {
    var handlesLinks = false
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    @State private var model: PocketModel?
    @State private var tab = 0
    @State private var requestedId: Int64?
    @State private var linkedActivity: Int64?

    var body: some View {
        NavigationStack {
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
            .toolbar(.visible, for: .navigationBar)
            .navigationDestination(item: $linkedActivity) { activityId in
                PocketDetailView(id: activityId)
            }
            .navigationDestination(for: PocketRoute.self) { route in
                switch route {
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
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "chevron.backward")
                    }
                    .accessibilityLabel("返回")
                }
            }
            .task {
                prepareModel()
                if handlesLinks, let id = env.pendingPocketActivityId { openLink(id) }
            }
            .onChange(of: env.sessionEpoch) { _, _ in prepareModel() }
            .onChange(of: env.pendingPocketActivityId) { _, id in
                if handlesLinks, let id { openLink(id) }
            }
        }
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
    }

    private func prepareModel() {
        let next = PocketModel(service: env.pocketService, demo: env.isDemoMode)
        next.bind(academicStudentId(env))
        model = next
    }

    private func openLink(_ id: Int64) {
        guard model != nil else {
            requestedId = id
            return
        }
        env.consumePocketActivity()
        if model?.account.loggedIn == true {
            requestedId = nil
            linkedActivity = id
        } else {
            requestedId = id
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
                    PocketActivityHome(model: model)
                } else {
                    PocketMineHome()
                }
            }
            .background(NishiTheme.canvasBackground)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("退出") {
                        NishiHaptics.impact(.light)
                        model.logout()
                    }
                }
            }
        } else {
            PocketLoginView(model: model, studentId: academicStudentId(env), openingShared: requestedId != nil) {
                if let requestedId {
                    linkedActivity = requestedId
                    self.requestedId = nil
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

    var body: some View {
        Form {
            Section {
                LabeledContent("学校", value: PocketIdentity.schoolName)
                LabeledContent("学号", value: studentId.isEmpty ? "登录教务后自动填入" : studentId)
            } footer: {
                Text(openingShared ? "输入密码后会打开分享的这场活动。" : "学校和学号已填好，只需填写 PU 口袋密码。")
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
                            await model.submitSms(studentId: studentId, code: code)
                            if model.account.loggedIn { onLoggedIn() }
                        }
                    }
                    .disabled(model.busy || code.count < 4)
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
                            await model.login(account: studentId, password: password)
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
                    .disabled(model.busy || studentId.isEmpty || password.isEmpty)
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
    }
}

private struct PocketActivityHome: View {
    @Bindable var model: PocketModel

    var body: some View {
        List {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        shortcut("二课部落", "person.3.fill", .tribes)
                        shortcut("我的活动", "list.bullet", .mine(PocketMine.review.rawValue))
                        shortcut("消息", "bell.fill", .messages)
                    }
                }
            }
            Section {
                if model.activities.isEmpty && !model.busy {
                    NishiEmptyState(systemName: "calendar", title: "没有活动", message: "换个关键词，或下拉刷新。")
                }
                ForEach(model.activities) { activity in
                    NavigationLink(value: PocketRoute.detail(activity.id)) {
                        PocketActivityRow(activity: activity)
                    }
                }
                if model.activitiesMore {
                    Button("加载更多") { Task { await model.loadActivities(reset: false) } }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .searchable(text: $model.query, prompt: "搜索活动")
        .onSubmit(of: .search) { Task { await model.loadActivities(reset: true) } }
        .refreshable { await model.loadActivities(reset: true) }
        .task { await model.loadActivities(reset: true) }
        .overlay(alignment: .top) {
            if let message = model.message {
                NishiBanner(text: message, tint: model.isError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    .padding(.horizontal, 16)
            }
        }
    }

    private func shortcut(_ title: String, _ icon: String, _ route: PocketRoute) -> some View {
        NavigationLink(value: route) {
            HStack(spacing: 6) {
                Image(systemName: icon)
                Text(title)
            }
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(NishiTheme.secondarySurface, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

private struct PocketMineHome: View {
    @Environment(AppEnvironment.self) private var env
    @State private var stats = PocketStats()

    var body: some View {
        List {
            Section {
                HStack(alignment: .top, spacing: 10) {
                    NishiStatTile(title: "实践学时", value: stats.credit.isEmpty ? "--" : stats.credit, subtitle: "第二课堂", icon: "graduationcap.fill", tint: NishiTheme.signalIndigo)
                    NishiStatTile(title: "诚信度", value: stats.cx.isEmpty ? "--" : stats.cx, subtitle: "当前", icon: "checkmark.seal.fill", tint: NishiTheme.signalTeal)
                    NishiStatTile(title: "PU 银豆", value: stats.puAmount.isEmpty ? "--" : stats.puAmount, subtitle: "余额", icon: "bitcoinsign.circle.fill", tint: NishiTheme.signalOrange)
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0))
            Section("我的活动") {
                ForEach(PocketMine.allCases) { item in
                    NavigationLink(item.title, value: PocketRoute.mine(item.rawValue))
                }
                NavigationLink("我的收藏", value: PocketRoute.collects)
            }
            Section("待办") {
                NavigationLink("待签到 \(stats.signIn)", value: PocketRoute.todo("signInTodo"))
                NavigationLink("待签退 \(stats.signOut)", value: PocketRoute.todo("signOutTodo"))
                NavigationLink("待评价 \(stats.evaluate)", value: PocketRoute.todo("evaluate"))
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .task {
            stats = (try? await env.pocketService.stats()) ?? PocketStats()
        }
    }
}

struct PocketActivityRow: View {
    let activity: PocketActivity

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(activity.name)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(2)
                Spacer(minLength: 8)
                if !activity.statusName.isEmpty {
                    NishiStatusPill(text: activity.statusName, tint: NishiTheme.signalGreen)
                }
            }
            Text([activity.startTime, activity.address].filter { !$0.isEmpty }.joined(separator: " · "))
                .font(.caption)
                .foregroundStyle(NishiTheme.inkSecondary)
                .lineLimit(1)
            if !activity.credit.isEmpty || !activity.joinUserCount.isEmpty {
                Text([activity.credit.isEmpty ? nil : "\(activity.credit) 学时", headcount].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption2)
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
        }
        .padding(.vertical, 4)
    }

    private var headcount: String? {
        guard !activity.joinUserCount.isEmpty else { return nil }
        if activity.allowUserCount.isEmpty { return "\(activity.joinUserCount) 人" }
        return "\(activity.joinUserCount)/\(activity.allowUserCount) 人"
    }
}

struct PocketDetailView: View {
    @Environment(AppEnvironment.self) private var env
    let id: Int64
    @State private var detail: PocketActivityDetail?
    @State private var busy = false
    @State private var message: String?
    @State private var isError = false
    @State private var showSign = false
    @State private var signOut = false
    @State private var address = PocketIdentity.schoolName
    @State private var showEvaluate = false
    @State private var star = 5
    @State private var comment = ""
    @State private var showReason = false
    @State private var reason = ""

    var body: some View {
        Group {
            if let detail {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(detail.name)
                            .font(.title2.weight(.bold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        if !detail.statusName.isEmpty {
                            NishiStatusPill(text: detail.statusName, tint: NishiTheme.signalGreen)
                        }
                        detailLine("时间", [detail.startTime, detail.endTime].filter { !$0.isEmpty }.joined(separator: " — "))
                        detailLine("地点", detail.address)
                        detailLine("学时", detail.credit)
                        if !detail.ruleName.isEmpty { detailLine("规则", detail.ruleName) }
                        if !detail.content.isEmpty {
                            Text(detail.content)
                                .font(.body)
                                .foregroundStyle(NishiTheme.inkPrimary)
                        }
                        if let message {
                            NishiBanner(text: message, tint: isError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                        }
                        Button(detail.collected ? "取消收藏" : "收藏") {
                            Task { await perform(detail.collected ? "cancelCollect" : "collect") }
                        }
                        .buttonStyle(.bordered)
                        Button(detail.actionLabel) { handle(detail) }
                            .buttonStyle(.borderedProminent)
                            .disabled(!detail.actionEnabled || busy)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
                }
            } else if busy {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                NishiEmptyState(systemName: "exclamationmark.triangle", title: "活动没有打开", message: message ?? "请稍后重试")
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("活动详情")
        .navigationBarTitleDisplayMode(.inline)
        .task { await reload() }
        .sheet(isPresented: $showSign) {
            NavigationStack {
                Form {
                    TextField("签到地点", text: $address)
                    Button(signOut ? "签退" : "签到") {
                        let event = signOut ? "signOut" : "signIn"
                        showSign = false
                        Task { await perform(event, address: address) }
                    }
                    .disabled(busy)
                }
                .navigationTitle(signOut ? "签退" : "签到")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("关闭") { showSign = false }
                    }
                }
            }
            .presentationDetents([.medium])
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
        .alert("取消申请", isPresented: $showReason) {
            TextField("原因", text: $reason)
            Button("提交") { Task { await perform("cancel_apply", reason: reason) } }
            Button("取消", role: .cancel) {}
        }
    }

    private func handle(_ detail: PocketActivityDetail) {
        NishiHaptics.selection()
        switch detail.actionEvent {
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
        busy = true
        defer { busy = false }
        do {
            detail = try await env.pocketService.activity(id: id)
            message = nil
        } catch {
            message = error.localizedDescription
            isError = true
        }
    }

    private func perform(_ event: String, reason: String = "", address: String = "", star: Int = 5, content: String = "") async {
        busy = true
        defer { busy = false }
        do {
            message = try await env.pocketService.perform(id: id, event: event, reason: reason, address: address, star: star, content: content)
            isError = false
            NishiHaptics.notify(.success)
            detail = try await env.pocketService.activity(id: id)
        } catch {
            message = error.localizedDescription
            isError = true
            NishiHaptics.notify(.error)
        }
    }

    private func detailLine(_ title: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.subheadline).foregroundStyle(NishiTheme.inkSecondary).frame(width: 44, alignment: .leading)
            Text(value.isEmpty ? "—" : value).font(.subheadline).foregroundStyle(NishiTheme.inkPrimary)
        }
    }
}

enum PocketListKind {
    case mine(Int)
    case todo(String)
    case collects
}

struct PocketActivityPage: View {
    @Environment(AppEnvironment.self) private var env
    let title: String
    let kind: PocketListKind
    @State private var items: [PocketActivity] = []
    @State private var more = false
    @State private var page = 0
    @State private var message: String?

    var body: some View {
        List {
            if items.isEmpty {
                NishiEmptyState(systemName: "tray", title: "这里是空的", message: message ?? "暂时没有内容")
            }
            ForEach(items) { activity in
                NavigationLink(value: PocketRoute.detail(activity.id)) {
                    PocketActivityRow(activity: activity)
                }
            }
            if more {
                Button("加载更多") { Task { await load(reset: false) } }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .task { await load(reset: true) }
    }

    private func load(reset: Bool) async {
        if reset { page = 0 }
        let next = page + 1
        do {
            let result: PocketPage<PocketActivity>
            switch kind {
            case .mine(let type):
                result = try await env.pocketService.myActivities(type: type, page: next)
            case .todo(let name):
                result = try await env.pocketService.todo(name: name, page: next)
            case .collects:
                result = try await env.pocketService.collects(page: next)
            }
            page = next
            items = reset ? result.items : items + result.items
            more = result.hasMore(loaded: items.count, lastBatch: result.items.count, limit: 20)
            message = nil
        } catch {
            message = error.localizedDescription
        }
    }
}

struct PocketTribeListView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var items: [PocketTribe] = []
    @State private var message: String?

    var body: some View {
        List {
            if items.isEmpty {
                NishiEmptyState(systemName: "person.3", title: "没有部落", message: message ?? "下拉可以重试")
            }
            ForEach(items) { tribe in
                NavigationLink(value: PocketRoute.tribe(tribe.id)) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(tribe.name).font(.body.weight(.semibold)).foregroundStyle(NishiTheme.inkPrimary)
                        Text([tribe.typeName, tribe.college].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("二课部落")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            items = try await env.pocketService.tribes(page: 1, title: "").items
            message = nil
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
                NishiEmptyState(systemName: "person.3", title: "部落没有打开", message: message ?? "请稍后重试")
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
        } catch {
            message = error.localizedDescription
            isError = true
        }
    }

    private func reload() async {
        busy = true
        defer { busy = false }
        do { detail = try await env.pocketService.tribe(id: id) } catch { message = error.localizedDescription; isError = true }
    }
}

struct PocketMessageListView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var items: [PocketMessage] = []
    @State private var message: String?

    var body: some View {
        List {
            if items.isEmpty {
                NishiEmptyState(systemName: "bell", title: "没有消息", message: message ?? "系统通知和校内通知会显示在这里")
            }
            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(item.title).font(.body.weight(.semibold)).foregroundStyle(NishiTheme.inkPrimary)
                        Spacer()
                        if item.isUnread { NishiStatusPill(text: "未读", tint: NishiTheme.signalOrange) }
                    }
                    if !item.content.isEmpty {
                        Text(item.content).font(.caption).foregroundStyle(NishiTheme.inkSecondary).lineLimit(3)
                    }
                    if !item.time.isEmpty {
                        Text(item.time).font(.caption2).foregroundStyle(NishiTheme.inkTertiary)
                    }
                }
                .padding(.vertical, 4)
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("消息")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            items = try await env.pocketService.messages(page: 1).items
            message = nil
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
