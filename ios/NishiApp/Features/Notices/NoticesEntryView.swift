// CURSOR-OWNED: tasks, schedule-change cards, and the full notice inbox.
import NishiCore
import SwiftUI
import UIKit

public struct NoticesEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var layer: NoticeLayer = .tasks
    @State private var inboxFilter: InboxFilter = .all
    @State private var categoryFilter: NoticeCategory?
    @State private var isRefreshing = false
    @State private var errorMessage: String?
    @State private var infoMessage: String?
    @State private var refreshGeneration = 0

    public init() {}

    public var body: some View {
        List {
            Section {
                Picker("通知层级", selection: $layer) {
                    ForEach(NoticeLayer.allCases) { item in
                        Text(item.title).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                .listRowBackground(Color.clear)
            }

            if let errorMessage {
                Section {
                    NishiBanner(text: errorMessage)
                        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                        .listRowBackground(Color.clear)
                }
            }
            if let infoMessage {
                Section {
                    NishiBanner(text: infoMessage, tint: NishiTheme.signalGreen)
                        .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                        .listRowBackground(Color.clear)
                }
            }

            switch layer {
            case .tasks:
                taskSections
            case .changes:
                changeSections
            case .all:
                inboxSections
            }
        }
        .listStyle(.insetGrouped)
        .refreshable {
            await refreshNotices()
        }
        .navigationTitle("学习通通知")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    Task { await refreshNotices() }
                } label: {
                    if isRefreshing {
                        ProgressView()
                    } else {
                        Image(systemName: "arrow.clockwise")
                    }
                }
                .accessibilityLabel("刷新通知")
                .disabled(isRefreshing)
            }
        }
        .task(id: env.sessionEpoch) {
            await refreshNotices()
            while !Task.isCancelled {
                do {
                    try await Task.sleep(for: .seconds(30 * 60))
                } catch {
                    return
                }
                await refreshNotices()
            }
        }
    }

    @ViewBuilder
    private var taskSections: some View {
        let openTasks = allTasks.filter { !isDone($0) && $0.status != .closed }
        let doneTasks = allTasks.filter(isDone)
        let closedTasks = allTasks.filter { !isDone($0) && $0.status == .closed }

        if allTasks.isEmpty {
            Section {
                NishiEmptyState(systemName: "checklist", title: "没有待办", message: "作业和考试提醒会从学习通通知里整理到这里。")
            }
        }
        if !openTasks.isEmpty {
            Section("待完成 \(openTasks.count)") {
                ForEach(openTasks) { task in
                    taskRow(task)
                }
            }
        }
        if !doneTasks.isEmpty {
            Section("已完成 \(doneTasks.count)") {
                ForEach(doneTasks) { task in
                    taskRow(task)
                }
            }
        }
        if !closedTasks.isEmpty {
            Section("已截止 \(closedTasks.count)") {
                ForEach(closedTasks) { task in
                    taskRow(task)
                }
            }
        }
    }

    private func taskRow(_ task: TaskItem) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Button {
                toggleTask(task)
            } label: {
                Image(systemName: isDone(task) ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isDone(task) ? NishiTheme.signalGreen : NishiTheme.inkTertiary)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(isDone(task) ? "标为未完成" : "标为已完成")

            NavigationLink {
                NoticeDetailView(notice: task.latest)
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        NishiStatusPill(text: task.kind.label, tint: task.status == .urgent ? NishiTheme.signalRed : NishiTheme.accentBlue)
                        if task.status == .urgent, !isDone(task) {
                            NishiStatusPill(text: "即将截止", tint: NishiTheme.signalRed)
                        }
                        if task.submitState == .notSubmitted, !isDone(task) {
                            NishiStatusPill(text: "未提交", tint: NishiTheme.signalOrange)
                        }
                        Spacer(minLength: 0)
                    }
                    Text(task.title)
                        .font(.body.weight(.semibold))
                        .strikethrough(isDone(task))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text(task.courseName.isEmpty ? "未注明课程" : task.courseName)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    Text(deadlineText(task))
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
        }
        .padding(.vertical, 4)
        .swipeActions(edge: .leading) {
            Button(isDone(task) ? "未完成" : "完成") {
                toggleTask(task)
            }
            .tint(NishiTheme.signalGreen)
        }
    }

    @ViewBuilder
    private var changeSections: some View {
        let extracted = NoticeExtract.buildChanges(notices: env.notices)
        if extracted.isEmpty, env.changes.isEmpty {
            Section {
                NishiEmptyState(systemName: "arrow.triangle.2.circlepath", title: "没有课表异动", message: "调课、停课和补课通知会整理成卡片。")
            }
        }
        if !extracted.isEmpty {
            Section("通知中的异动") {
                ForEach(extracted) { change in
                    NavigationLink {
                        NoticeDetailView(notice: change.notice)
                    } label: {
                        scheduleChangeCard(change)
                    }
                }
            }
        }
        if !env.changes.isEmpty {
            Section("已记录的课表变化") {
                ForEach(env.changes) { change in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            NishiStatusPill(text: localChangeLabel(change.type), tint: NishiTheme.signalOrange)
                            Text(change.course)
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                        }
                        Text(change.detail)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                        if change.detectedAt > 0 {
                            Text(NishiFormat.dateTime(millis: change.detectedAt))
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
    }

    private func scheduleChangeCard(_ change: ScheduleChange) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                NishiStatusPill(text: changeKindLabel(change.kind), tint: changeKindTint(change.kind))
                if change.applicable {
                    NishiStatusPill(text: "含目标节次", tint: NishiTheme.signalTeal)
                }
                Spacer()
                Text(change.notice.timeText)
                    .font(.caption2)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            Text(change.courseName.isEmpty ? "未识别课程" : change.courseName)
                .font(.body.weight(.semibold))
                .foregroundStyle(NishiTheme.inkPrimary)
            if !changeSummary(change).isEmpty {
                Text(changeSummary(change))
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            if !change.excerpt.isEmpty {
                Text(change.excerpt)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(3)
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private var inboxSections: some View {
        Section {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(InboxFilter.allCases) { filter in
                        FilterChip(title: filter.title, selected: inboxFilter == filter) {
                            inboxFilter = filter
                        }
                    }
                    Divider().frame(height: 16)
                    FilterChip(title: "全部类型", selected: categoryFilter == nil) {
                        categoryFilter = nil
                    }
                    ForEach(NoticeCategory.allCases, id: \.self) { category in
                        FilterChip(title: category.label, selected: categoryFilter == category) {
                            categoryFilter = category
                        }
                    }
                }
                .padding(.vertical, 4)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
        }

        let rows = filteredNotices
        Section(rows.isEmpty ? "没有匹配的通知" : "通知 \(rows.count)") {
            if rows.isEmpty {
                NishiEmptyState(systemName: "tray", title: "这里是空的", message: "换一个筛选，或下拉同步学习通通知。")
            } else {
                ForEach(rows) { notice in
                    NavigationLink {
                        NoticeDetailView(notice: notice)
                    } label: {
                        noticeRow(notice)
                    }
                    .swipeActions {
                        Button(isArchived(notice) ? "取消归档" : "归档") {
                            NishiFeatureStore.setNoticeArchived(env, id: notice.id, archived: !isArchived(notice))
                        }
                        .tint(NishiTheme.signalIndigo)
                        Button(isLocallyRead(notice) ? "标为未读" : "标为已读") {
                            NishiFeatureStore.markNoticeRead(env, id: notice.id, read: !isLocallyRead(notice))
                        }
                        .tint(NishiTheme.accentBlue)
                    }
                }
            }
        }
    }

    private func noticeRow(_ notice: XuexitongNotice) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                if isUnread(notice) {
                    Circle()
                        .fill(NishiTheme.signalRed)
                        .frame(width: 8, height: 8)
                }
                NishiStatusPill(text: notice.category.label, tint: NishiTheme.accentBlue)
                Spacer()
                Text(notice.timeText)
                    .font(.caption2)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            Text(notice.title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(isUnread(notice) ? NishiTheme.inkPrimary : NishiTheme.inkSecondary)
            if !notice.content.isEmpty {
                Text(notice.content)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(2)
            }
            HStack(spacing: 8) {
                if !notice.sender.isEmpty {
                    Text(notice.sender)
                }
                if !notice.attachmentName.isEmpty {
                    Label(notice.attachmentName, systemImage: "paperclip")
                        .lineLimit(1)
                }
            }
            .font(.caption2)
            .foregroundStyle(NishiTheme.inkTertiary)
        }
        .padding(.vertical, 4)
    }

    private var allTasks: [TaskItem] {
        NoticeExtract.buildTasks(notices: env.notices)
    }

    private var filteredNotices: [XuexitongNotice] {
        env.notices.filter { notice in
            let archived = isArchived(notice)
            switch inboxFilter {
            case .all where archived:
                return false
            case .unread where !isUnread(notice):
                return false
            case .archived where !archived:
                return false
            default:
                break
            }
            if let categoryFilter, notice.category != categoryFilter {
                return false
            }
            return true
        }
    }

    private func isDone(_ task: TaskItem) -> Bool {
        env.settings.doneTaskKeys.contains(task.key)
    }

    private func toggleTask(_ task: TaskItem) {
        nishiLightHaptic()
        NishiFeatureStore.toggleID(env, task.key, \.doneTaskKeys)
    }

    private func isArchived(_ notice: XuexitongNotice) -> Bool {
        env.settings.xuexitongArchivedIds.contains(notice.id)
    }

    private func isLocallyRead(_ notice: XuexitongNotice) -> Bool {
        env.settings.xuexitongReadIds.contains(notice.id)
    }

    private func isUnread(_ notice: XuexitongNotice) -> Bool {
        notice.serverUnread && !isLocallyRead(notice) && !isArchived(notice)
    }

    private func deadlineText(_ task: TaskItem) -> String {
        guard let millis = task.deadlineMillis else { return "未写明截止时间" }
        let prefix = task.deadlineEstimated ? "约 " : ""
        var text = prefix + NishiFormat.dateTime(millis: millis) + " 截止"
        if task.reminderCount > 1 {
            text += " · \(task.reminderCount) 次提醒"
        }
        return text
    }

    private func changeKindLabel(_ kind: ChangeKind) -> String {
        switch kind {
        case .move: return "调课"
        case .swap: return "互调"
        case .cancel: return "停课"
        case .syncHint: return "异动"
        }
    }

    private func changeKindTint(_ kind: ChangeKind) -> Color {
        switch kind {
        case .move: return NishiTheme.signalOrange
        case .swap: return NishiTheme.signalIndigo
        case .cancel: return NishiTheme.signalRed
        case .syncHint: return NishiTheme.signalTeal
        }
    }

    private func changeSummary(_ change: ScheduleChange) -> String {
        var parts: [String] = []
        if let date = change.toDate {
            parts.append(NishiFormat.day(date))
        }
        if let start = change.toStartPeriod, let end = change.toEndPeriod {
            parts.append("第\(start)–\(end)节")
        }
        if !change.place.isEmpty {
            parts.append(change.place)
        }
        return parts.joined(separator: " · ")
    }

    private func localChangeLabel(_ type: String) -> String {
        switch type {
        case ChangeType.added: return "新增"
        case ChangeType.removed: return "移除"
        default: return "调整"
        }
    }

    private func refreshNotices() async {
        refreshGeneration += 1
        let generation = refreshGeneration
        let epoch = env.sessionEpoch
        let firstBaseline = !env.settings.xuexitongBaselineDone
        isRefreshing = true
        errorMessage = nil
        defer {
            if generation == refreshGeneration {
                isRefreshing = false
            }
        }
        func current() -> Bool {
            generation == refreshGeneration && epoch == env.sessionEpoch && !Task.isCancelled
        }
        do {
            let fetched = try await fetchNoticesRecoveringSession(maxPages: firstBaseline ? 2 : 1, epoch: epoch)
            guard current() else { return }
            let merged = NoticeMerge.merge(
                fetched: fetched,
                old: env.notices,
                locallyRead: Set(env.settings.xuexitongReadIds),
                firstBaseline: firstBaseline
            )
            env.notices = merged.notices
            if !env.isDemoMode {
                env.localStore.saveNotices(merged.notices)
            }
            guard current() else { return }
            if !fetched.isEmpty {
                NishiFeatureStore.updateSettings(env) { settings in
                    settings.xuexitongBaselineDone = true
                    settings.xuexitongLastFetchAt = Int64(Date().timeIntervalSince1970 * 1000)
                }
            }
            if firstBaseline {
                infoMessage = fetched.isEmpty ? nil : "已建立通知基线"
            } else if !merged.newUnread.isEmpty {
                infoMessage = "收到 \(merged.newUnread.count) 条新通知"
            }
        } catch {
            if nishiIsCancellation(error) || !current() { return }
            errorMessage = error.localizedDescription
        }
    }

    private func fetchNoticesRecoveringSession(maxPages: Int, epoch: Int) async throws -> [XuexitongNotice] {
        do {
            return try await env.xuexitongService.fetchNotices(maxPages: maxPages)
        } catch {
            if nishiIsCancellation(error) { throw error }
            guard nishiIsSessionExpired(error), epoch == env.sessionEpoch, !env.isDemoMode else { throw error }
            let phone = env.keychain.loadString(forKey: KeychainKey.xuexitongPhone) ?? ""
            let password = env.keychain.loadString(forKey: KeychainKey.xuexitongPassword) ?? ""
            guard !phone.isEmpty, !password.isEmpty else {
                throw NishiError.sessionExpired("学习通登录已失效，请重新登录")
            }
            try await env.xuexitongService.login(account: phone, password: password)
            guard epoch == env.sessionEpoch else { throw CancellationError() }
            return try await env.xuexitongService.fetchNotices(maxPages: maxPages)
        }
    }
}

private enum NoticeLayer: String, CaseIterable, Identifiable, Hashable {
    case tasks
    case changes
    case all

    var id: String { rawValue }
    var title: String {
        switch self {
        case .tasks: return "待办"
        case .changes: return "异动"
        case .all: return "通知"
        }
    }
}

private enum InboxFilter: String, CaseIterable, Identifiable, Hashable {
    case all
    case unread
    case archived

    var id: String { rawValue }
    var title: String {
        switch self {
        case .all: return "全部"
        case .unread: return "未读"
        case .archived: return "归档"
        }
    }
}

private struct FilterChip: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
                .background(selected ? NishiTheme.accentBlue.opacity(0.14) : NishiTheme.secondarySurface, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

fileprivate func nishiLightHaptic() {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
}
