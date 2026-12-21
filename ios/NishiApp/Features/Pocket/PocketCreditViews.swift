import Foundation
import NishiCore
import Observation
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

enum PocketCreditRoute: Hashable {
    case history(PocketCreditStatusTab)
    case detail(id: Int64, formId: Int64)
    case form(formId: Int64, applicationId: Int64?)
}

/// 独立全屏模态承载整套原生 SwiftUI「学分认定」流程。
/// 处于 `UITabBarController` 之上，物理隔离底部标签栏，彻底避免任何 iOS 版本下被 TabBar 遮挡。
struct PocketCreditModalView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var routes: [PocketCreditRoute]

    init(initialFormId: Int64? = nil) {
        if let initialFormId {
            _routes = State(initialValue: [.form(formId: initialFormId, applicationId: nil)])
        } else {
            _routes = State(initialValue: [])
        }
    }

    var body: some View {
        NavigationStack(path: $routes) {
            PocketCreditHomeView(
                onClose: { dismiss() },
                onOpenHistory: { tab in routes.append(.history(tab)) },
                onOpenForm: { formId in routes.append(.form(formId: formId, applicationId: nil)) }
            )
            .navigationDestination(for: PocketCreditRoute.self) { route in
                switch route {
                case .history(let initialTab):
                    PocketCreditHistoryView(
                        initialTab: initialTab,
                        onOpenDetail: { id, formId in
                            routes.append(.detail(id: id, formId: formId))
                        },
                        onEdit: { id, formId in
                            routes.append(.form(formId: formId, applicationId: id))
                        }
                    )
                case .detail(let id, let formId):
                    PocketCreditDetailView(
                        recordId: id,
                        formId: formId,
                        onEdit: { editId, editFormId in
                            routes.append(.form(formId: editFormId, applicationId: editId))
                        }
                    )
                case .form(let formId, let applicationId):
                    PocketCreditFormView(
                        formId: formId,
                        applicationId: applicationId,
                        onSubmittedGoHistory: {
                            routes = [.history(.pending)]
                        }
                    )
                }
            }
        }
    }
}

/// 供外层 `NavigationStack` 兜底路由（`PocketRoute.credit`）使用的嵌入式入口，
/// 点击历史记录或具体表单时通过子路由推进，避免嵌套 `NavigationStack`。
struct PocketCreditEmbeddedHostView: View {
    @State private var activeRoute: PocketCreditRoute?

    var body: some View {
        PocketCreditHomeView(
            onClose: nil,
            onOpenHistory: { tab in activeRoute = .history(tab) },
            onOpenForm: { formId in activeRoute = .form(formId: formId, applicationId: nil) }
        )
        .fullScreenCover(item: Binding(
            get: { activeRoute.map(PocketCreditEmbeddedModal.init) },
            set: { if $0 == nil { activeRoute = nil } }
        )) { modal in
            PocketCreditSubflowModal(initialRoute: modal.route)
        }
    }
}

private struct PocketCreditEmbeddedModal: Identifiable {
    let route: PocketCreditRoute
    var id: Int { route.hashValue }
}

private struct PocketCreditSubflowModal: View {
    @Environment(\.dismiss) private var dismiss
    let initialRoute: PocketCreditRoute
    @State private var routes: [PocketCreditRoute] = []

    var body: some View {
        NavigationStack(path: $routes) {
            rootView
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            dismiss()
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "chevron.backward")
                                    .font(.body.weight(.semibold))
                                Text("学分认定")
                            }
                        }
                    }
                }
                .navigationDestination(for: PocketCreditRoute.self) { route in
                    destinationView(for: route)
                }
        }
    }

    @ViewBuilder
    private var rootView: some View {
        destinationView(for: initialRoute)
    }

    @ViewBuilder
    private func destinationView(for route: PocketCreditRoute) -> some View {
        switch route {
        case .history(let initialTab):
            PocketCreditHistoryView(
                initialTab: initialTab,
                onOpenDetail: { id, formId in routes.append(.detail(id: id, formId: formId)) },
                onEdit: { id, formId in routes.append(.form(formId: formId, applicationId: id)) }
            )
        case .detail(let id, let formId):
            PocketCreditDetailView(
                recordId: id,
                formId: formId,
                onEdit: { editId, editFormId in routes.append(.form(formId: editFormId, applicationId: editId)) }
            )
        case .form(let formId, let applicationId):
            PocketCreditFormView(
                formId: formId,
                applicationId: applicationId,
                onSubmittedGoHistory: {
                    routes = [.history(.pending)]
                }
            )
        }
    }
}

// MARK: - 学分认定主页（分类树 + 搜索 + 历史申请记录入口）

struct PocketCreditHomeView: View {
    @Environment(AppEnvironment.self) private var env
    var onClose: (() -> Void)?
    var onOpenHistory: (PocketCreditStatusTab) -> Void
    var onOpenForm: (Int64) -> Void

    @State private var overview = PocketCreditOverview()
    @State private var selectedPuType = 0
    @State private var categories: [PocketCreditCategory] = []
    @State private var expandedCategoryIds: Set<Int64> = []
    @State private var query = ""
    @State private var loading = false
    @State private var errorMessage: String?
    @State private var initialized = false

    private var trimmedQuery: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var displayedCategories: [PocketCreditCategory] {
        guard !trimmedQuery.isEmpty else { return categories }
        return categories.compactMap { $0.filtered(by: trimmedQuery) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                historyCard

                if overview.tabs.count > 1 {
                    Picker("认定类型", selection: $selectedPuType) {
                        ForEach(overview.tabs) { tab in
                            Text(tab.title).tag(tab.code)
                        }
                    }
                    .pickerStyle(.segmented)
                }

                NishiSectionHeader(
                    title: selectedPuType == 2 ? "创新创业申请" : "申请加分",
                    trailing: displayedCategories.isEmpty ? nil : "\(displayedCategories.count) 类"
                )

                if let errorMessage {
                    NishiBanner(text: errorMessage, tint: NishiTheme.signalRed)
                }

                if loading && categories.isEmpty {
                    ProgressView("正在加载认定项目...")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 40)
                } else if displayedCategories.isEmpty {
                    NishiEmptyState(
                        systemName: trimmedQuery.isEmpty ? "tray" : "magnifyingglass",
                        title: trimmedQuery.isEmpty ? "暂无可申请项目" : "没有找到匹配项目",
                        message: trimmedQuery.isEmpty ? "下拉刷新重试，或切换上方类别查看。" : "试试换个关键词，例如「团学」「荣誉」「竞赛」。"
                    )
                    .nishiCard(cornerRadius: 16)
                } else {
                    VStack(spacing: 12) {
                        ForEach(displayedCategories) { category in
                            categoryCard(category)
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 28)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("学分认定")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: "请输入比赛、论文等关键词")
        .toolbar {
            if let onClose {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        onClose()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "chevron.backward")
                                .font(.body.weight(.semibold))
                            Text("PU 口袋")
                        }
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Task { await reload(forceOverview: false) }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .disabled(loading)
                .accessibilityLabel("刷新学分认定项目")
            }
        }
        .refreshable {
            await Task {
                await reload(forceOverview: true, showSpinner: false)
            }.value
        }
        .onChange(of: selectedPuType) { _, _ in
            Task { await reload(forceOverview: false) }
        }
        .task {
            guard !initialized else { return }
            initialized = true
            await reload(forceOverview: true)
        }
    }

    private var historyCard: some View {
        Button {
            NishiHaptics.selection()
            onOpenHistory(.pending)
        } label: {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color.white.opacity(0.22))
                        .frame(width: 40, height: 40)
                    Image(systemName: "doc.text.magnifyingglass")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(.white)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text("历史申请记录")
                        .font(.headline.weight(.semibold))
                        .foregroundStyle(.white)
                    Text("查看待审核、已通过与已驳回申请")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.88))
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.9))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(
                LinearGradient(
                    colors: [NishiTheme.signalOrange, NishiTheme.signalOrange.opacity(0.84)],
                    startPoint: .leading,
                    endPoint: .trailing
                ),
                in: RoundedRectangle(cornerRadius: 16, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func categoryCard(_ category: PocketCreditCategory) -> some View {
        let isExpanded = !trimmedQuery.isEmpty || expandedCategoryIds.contains(category.id)
        return VStack(spacing: 0) {
            Button {
                NishiHaptics.selection()
                withAnimation(.easeInOut(duration: 0.2)) {
                    if expandedCategoryIds.contains(category.id) {
                        expandedCategoryIds.remove(category.id)
                    } else {
                        expandedCategoryIds.insert(category.id)
                    }
                }
            } label: {
                HStack(spacing: 10) {
                    Text(category.name)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded {
                Divider().padding(.leading, 16)
                VStack(spacing: 0) {
                    ForEach(category.children) { child in
                        subCategorySection(child)
                    }
                    ForEach(Array(category.forms.enumerated()), id: \.element.id) { idx, entry in
                        if idx > 0 || !category.children.isEmpty {
                            Divider().padding(.leading, 16)
                        }
                        formEntryRow(entry)
                    }
                }
            }
        }
        .nishiCard(cornerRadius: 16)
    }

    private func subCategorySection(_ child: PocketCreditCategory) -> some View {
        let childKey = child.id ^ 0x5555_5555
        let isExpanded = !trimmedQuery.isEmpty || expandedCategoryIds.contains(childKey)
        return VStack(spacing: 0) {
            Button {
                NishiHaptics.selection()
                withAnimation(.easeInOut(duration: 0.2)) {
                    if expandedCategoryIds.contains(childKey) {
                        expandedCategoryIds.remove(childKey)
                    } else {
                        expandedCategoryIds.insert(childKey)
                    }
                }
            } label: {
                HStack(spacing: 8) {
                    Text(child.name)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if !child.forms.isEmpty {
                        Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 11)
                .background(NishiTheme.secondarySurface.opacity(0.45))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded {
                ForEach(Array(child.forms.enumerated()), id: \.element.id) { idx, entry in
                    if idx > 0 {
                        Divider().padding(.leading, 24)
                    }
                    formEntryRow(entry, indented: true)
                }
            }
        }
    }

    private func formEntryRow(_ entry: PocketCreditFormEntry, indented: Bool = false) -> some View {
        Button {
            NishiHaptics.selection()
            onOpenForm(entry.id)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(entry.name)
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .multilineTextAlignment(.leading)
                    if !entry.subtitle.isEmpty {
                        Text(entry.subtitle)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 8)
                NishiStatusPill(text: "去申请", tint: NishiTheme.signalOrange)
            }
            .padding(.leading, indented ? 24 : 16)
            .padding(.trailing, 16)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func reload(forceOverview: Bool, showSpinner: Bool = true) async {
        let trackLoading = showSpinner || categories.isEmpty
        if trackLoading { loading = true }
        defer { if trackLoading { loading = false } }
        do {
            if forceOverview {
                overview = try await env.pocketService.creditOverview()
                if !overview.tabs.contains(where: { $0.code == selectedPuType }) {
                    selectedPuType = 0
                }
            }
            categories = try await env.pocketService.creditCategories(puType: selectedPuType)
            errorMessage = nil
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - 历史申请记录（待审核 / 已通过 / 已驳回）

struct PocketCreditHistoryView: View {
    @Environment(AppEnvironment.self) private var env
    let initialTab: PocketCreditStatusTab
    var serviceOverride: (any PocketServicing)? = nil
    var refreshTrigger: Int = 0
    var onRecordsChanged: (([Int64]) -> Void)? = nil
    var onOpenDetail: (Int64, Int64) -> Void
    var onEdit: (Int64, Int64) -> Void

    @State private var selectedTab: PocketCreditStatusTab
    @State private var overview = PocketCreditOverview()
    @State private var records: [PocketCreditRecord] = []
    @State private var currentPage = 0
    @State private var hasMore = false
    @State private var loading = false
    @State private var loadGeneration = 0
    @State private var errorMessage: String?
    @State private var pendingDelete: PocketCreditRecord?
    @State private var deletingId: Int64?

    private var service: any PocketServicing {
        serviceOverride ?? env.pocketService
    }

    init(
        initialTab: PocketCreditStatusTab = .pending,
        serviceOverride: (any PocketServicing)? = nil,
        refreshTrigger: Int = 0,
        onRecordsChanged: (([Int64]) -> Void)? = nil,
        onOpenDetail: @escaping (Int64, Int64) -> Void,
        onEdit: @escaping (Int64, Int64) -> Void
    ) {
        self.initialTab = initialTab
        self.serviceOverride = serviceOverride
        self.refreshTrigger = refreshTrigger
        self.onRecordsChanged = onRecordsChanged
        self.onOpenDetail = onOpenDetail
        self.onEdit = onEdit
        _selectedTab = State(initialValue: initialTab)
    }

    var body: some View {
        VStack(spacing: 0) {
            Picker("审核状态", selection: $selectedTab) {
                ForEach(PocketCreditStatusTab.allCases) { tab in
                    Text(tab.title).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(NishiTheme.canvasBackground)

            ScrollView {
                LazyVStack(spacing: 12) {
                    if let errorMessage {
                        NishiBanner(text: errorMessage, tint: NishiTheme.signalRed)
                    }

                    if loading && records.isEmpty {
                        ProgressView("正在加载申请记录...")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 48)
                    } else if records.isEmpty {
                        NishiEmptyState(
                            systemName: "doc.plaintext",
                            title: "暂无\(selectedTab.title)记录",
                            message: "提交新的学分认定申请后，可在这里实时跟踪审核状态。"
                        )
                        .nishiCard(cornerRadius: 16)
                    } else {
                        ForEach(records) { record in
                            recordCard(record)
                        }
                        if hasMore {
                            Button {
                                Task { await loadPage(reset: false) }
                            } label: {
                                HStack(spacing: 8) {
                                    if loading { ProgressView() }
                                    Text(loading ? "正在加载..." : "加载更多")
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(NishiTheme.accentBlue)
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .nishiCard(cornerRadius: 14)
                            }
                            .buttonStyle(.plain)
                            .disabled(loading)
                        } else {
                            Text("没有更多了")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkTertiary)
                                .padding(.vertical, 10)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 28)
            }
            .refreshable {
                await Task {
                    await loadPage(reset: true, clearExisting: false)
                }.value
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("历史申请记录")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: selectedTab) { _, _ in
            Task { await loadPage(reset: true, clearExisting: true) }
        }
        .onChange(of: refreshTrigger) { _, _ in
            Task { await loadPage(reset: true, clearExisting: false) }
        }
        .onChange(of: records.map(\.id)) { _, ids in
            onRecordsChanged?(ids)
        }
        .task {
            async let loadedOverview: PocketCreditOverview? = try? await service.creditOverview()
            await loadPage(reset: true, clearExisting: false)
            if let loadedOverview = await loadedOverview {
                overview = loadedOverview
            }
        }
        .alert("确认删除该条申请？", isPresented: Binding(
            get: { pendingDelete != nil },
            set: { if !$0 { pendingDelete = nil } }
        )) {
            Button("取消", role: .cancel) { pendingDelete = nil }
            Button("删除", role: .destructive) {
                if let target = pendingDelete {
                    pendingDelete = nil
                    Task { await deleteRecord(target) }
                }
            }
        } message: {
            Text("删除后将无法找回该条申请数据。")
        }
    }

    private func recordCard(_ record: PocketCreditRecord) -> some View {
        let badgeTint = creditStatusTint(selectedTab)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                Text(record.belongPath.isEmpty ? "学分认定" : "归属于：\(record.belongPath)")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                NishiStatusPill(text: selectedTab.title, tint: badgeTint)
            }

            Divider()

            Button {
                NishiHaptics.selection()
                onOpenDetail(record.id, record.formId)
            } label: {
                VStack(alignment: .leading, spacing: 8) {
                    Text(record.name.isEmpty ? "未命名申请" : record.name)
                        .font(.headline.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    VStack(alignment: .leading, spacing: 4) {
                        if !record.createdAt.isEmpty {
                            Text("申请时间：\(record.createdAt)")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        if !record.auditor.isEmpty {
                            Text("审核人：\(record.auditor)")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        if !record.auditor2.isEmpty {
                            Text("终审人：\(record.auditor2)")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        if selectedTab == .rejected && !record.rejectReason.isEmpty {
                            Text("驳回理由：\(record.rejectReason)")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(NishiTheme.signalRed)
                        }
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(overview.creditLabel(for: record.puType))：\(record.credit.isEmpty ? "0" : record.credit)")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        if record.isVolunteerMinutes {
                            Text("志愿服务时长：\(record.volunteerMinutes)（分钟）")
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        } else if !record.semesterName.isEmpty {
                            Text("实践或获奖时间：\(record.semesterName)")
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if !record.limitNote.isEmpty || selectedTab.allowsEditAndDelete {
                HStack(spacing: 10) {
                    if !record.limitNote.isEmpty {
                        Text("注：\(record.limitNote)")
                            .font(.caption2)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer()
                    if selectedTab.allowsEditAndDelete {
                        Button {
                            NishiHaptics.impact(.light)
                            pendingDelete = record
                        } label: {
                            Text(deletingId == record.id ? "删除中..." : "删除")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(NishiTheme.signalOrange)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 7)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .strokeBorder(NishiTheme.signalOrange, lineWidth: 1)
                                )
                        }
                        .buttonStyle(.plain)
                        .disabled(deletingId == record.id)

                        Button {
                            NishiHaptics.selection()
                            onEdit(record.id, record.formId)
                        } label: {
                            Text("编辑")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 18)
                                .padding(.vertical, 7)
                                .background(NishiTheme.signalOrange, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(14)
        .nishiCard(cornerRadius: 16)
    }

    private func loadPage(reset: Bool, clearExisting: Bool = false) async {
        loadGeneration += 1
        let generation = loadGeneration
        let targetTab = selectedTab
        if clearExisting {
            currentPage = 0
            records = []
            hasMore = false
            errorMessage = nil
        }
        let nextPage = reset ? 1 : (currentPage + 1)
        let trackLoading = records.isEmpty || !reset
        if trackLoading { loading = true }
        defer {
            if trackLoading && generation == loadGeneration {
                loading = false
            }
        }
        do {
            let result = try await service.creditRecords(status: targetTab, page: nextPage)
            guard generation == loadGeneration, targetTab == selectedTab else { return }
            currentPage = max(result.page, nextPage)
            records = reset
                ? pocketMergeUnique([], with: result.items, by: \.id)
                : pocketMergeUnique(records, with: result.items, by: \.id)
            if result.total > 0 {
                hasMore = currentPage < result.total
            } else {
                hasMore = result.hasMore(loaded: records.count, lastBatch: result.items.count, limit: 10)
            }
            errorMessage = nil
        } catch is CancellationError {
            return
        } catch {
            guard generation == loadGeneration, targetTab == selectedTab else { return }
            errorMessage = error.localizedDescription
            if !reset || records.isEmpty {
                hasMore = false
            }
        }
    }

    private func deleteRecord(_ record: PocketCreditRecord) async {
        deletingId = record.id
        defer { deletingId = nil }
        do {
            try await service.deleteCreditRecord(id: record.id)
            records.removeAll { $0.id == record.id }
            NishiHaptics.notify(.success)
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
            NishiHaptics.notify(.error)
        }
    }
}

// MARK: - 申请详情页

struct PocketCreditDetailView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let recordId: Int64
    let formId: Int64
    var onEdit: (Int64, Int64) -> Void

    @State private var detail: PocketCreditRecordDetail?
    @State private var loading = false
    @State private var deleting = false
    @State private var errorMessage: String?
    @State private var confirmDelete = false
    @State private var previewImage: PocketCreditAttachment?
    @State private var sharedFile: PocketCreditTempFile?
    @State private var downloadingAttachmentId: Int64?

    var body: some View {
        Group {
            if let detail {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        headerCard(detail)
                        basicInfoCard(detail)
                        if !detail.fields.isEmpty {
                            contentCard(detail)
                        }
                        if !detail.auditSteps.isEmpty {
                            auditCard(detail)
                        }
                        if let errorMessage {
                            NishiBanner(text: errorMessage, tint: NishiTheme.signalRed)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 24)
                }
                .safeAreaInset(edge: .bottom) {
                    if detail.allowsEditAndDelete {
                        bottomActionBar(detail)
                    }
                }
            } else if loading {
                ProgressView("正在加载申请详情...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(spacing: 12) {
                    NishiEmptyState(
                        systemName: "exclamationmark.triangle",
                        title: "申请详情加载失败",
                        message: errorMessage ?? "请稍后重试"
                    )
                    Button("重试") { Task { await load() } }
                        .buttonStyle(.bordered)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("申请详情")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .alert("确认删除该条申请？", isPresented: $confirmDelete) {
            Button("取消", role: .cancel) {}
            Button("删除", role: .destructive) { Task { await performDelete() } }
        } message: {
            Text("删除后将无法找回该条申请数据。")
        }
        .sheet(item: $previewImage) { item in
            PocketCreditImagePreviewSheet(attachment: item)
        }
        .sheet(item: $sharedFile) { file in
            PocketCreditFileShareSheet(url: file.url)
        }
    }

    private func headerCard(_ detail: PocketCreditRecordDetail) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Text(detail.belongPath.isEmpty ? "学分认定" : "归属于：\(detail.belongPath)")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                NishiStatusPill(text: detail.status.title, tint: creditStatusTint(detail.status))
            }
            Divider()
            Text(detail.name.isEmpty ? "未命名申请" : detail.name)
                .font(.title3.weight(.bold))
                .foregroundStyle(NishiTheme.inkPrimary)
            if !detail.createdAt.isEmpty {
                Text("申请时间：\(detail.createdAt)")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    private func basicInfoCard(_ detail: PocketCreditRecordDetail) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            NishiSectionHeader(title: "基本信息")
            detailLine(title: "分类", value: detail.categoryName.isEmpty ? "--" : detail.categoryName)
            if !detail.ymName.isEmpty {
                Divider()
                detailLine(title: "归属青马培训班", value: detail.ymName)
            }
            Divider()
            detailLine(
                title: detail.semesterLabel,
                value: detail.semesterValue.isEmpty ? "--" : detail.semesterValue
            )
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    private func contentCard(_ detail: PocketCreditRecordDetail) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            NishiSectionHeader(title: "申请内容")
            ForEach(Array(detail.fields.enumerated()), id: \.element.id) { idx, field in
                if idx > 0 { Divider() }
                VStack(alignment: .leading, spacing: 6) {
                    Text(field.title)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkSecondary)
                    if !field.valueText.isEmpty {
                        Text(field.valueText)
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkPrimary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if !field.attachments.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(field.attachments) { item in
                                Button {
                                    Task { await openAttachment(item) }
                                } label: {
                                    HStack(spacing: 8) {
                                        Image(systemName: item.isImage ? "photo" : "doc.fill")
                                            .font(.subheadline)
                                            .foregroundStyle(NishiTheme.accentBlue)
                                        Text(item.name)
                                            .font(.subheadline)
                                            .foregroundStyle(NishiTheme.accentBlue)
                                            .lineLimit(2)
                                            .multilineTextAlignment(.leading)
                                        Spacer()
                                        if downloadingAttachmentId == item.id {
                                            ProgressView().controlSize(.small)
                                        } else {
                                            Image(systemName: "arrow.up.right.square")
                                                .font(.caption)
                                                .foregroundStyle(NishiTheme.inkTertiary)
                                        }
                                    }
                                    .padding(10)
                                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                }
                                .buttonStyle(.plain)
                                .disabled(downloadingAttachmentId != nil)
                            }
                        }
                    } else if field.valueText.isEmpty {
                        Text("--")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }
            }
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    private func auditCard(_ detail: PocketCreditRecordDetail) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            NishiSectionHeader(title: "审核情况")
            ForEach(Array(detail.auditSteps.enumerated()), id: \.element.id) { idx, step in
                if idx > 0 { Divider() }
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("\(step.auditorName)（\(step.statusName)）")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        Spacer()
                        if !step.time.isEmpty {
                            Text(step.time)
                                .font(.caption2)
                                .foregroundStyle(NishiTheme.inkTertiary)
                        }
                    }
                    if !step.stepName.isEmpty {
                        Text(step.stepName)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    if !step.reason.isEmpty {
                        Text("驳回理由：\(step.reason)")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(NishiTheme.signalRed)
                    }
                }
            }
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    private func detailLine(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(NishiTheme.inkSecondary)
            Text(value)
                .font(.subheadline)
                .foregroundStyle(NishiTheme.inkPrimary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func bottomActionBar(_ detail: PocketCreditRecordDetail) -> some View {
        VStack(spacing: 0) {
            Divider()
            HStack(spacing: 12) {
                Button {
                    NishiHaptics.impact(.light)
                    confirmDelete = true
                } label: {
                    Text(deleting ? "删除中..." : "删除")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.signalOrange)
                        .frame(maxWidth: .infinity, minHeight: 46)
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(NishiTheme.signalOrange, lineWidth: 1.2)
                        )
                }
                .buttonStyle(.plain)
                .disabled(deleting)

                Button {
                    NishiHaptics.selection()
                    onEdit(detail.id, detail.formId)
                } label: {
                    Text("编辑")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 46)
                        .background(NishiTheme.signalOrange, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(deleting)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(NishiTheme.cardBackground)
        }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            detail = try await env.pocketService.creditRecordDetail(id: recordId, formId: formId)
            errorMessage = nil
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func performDelete() async {
        deleting = true
        defer { deleting = false }
        do {
            try await env.pocketService.deleteCreditRecord(id: recordId)
            NishiHaptics.notify(.success)
            dismiss()
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
            NishiHaptics.notify(.error)
        }
    }

    private func openAttachment(_ item: PocketCreditAttachment) async {
        guard !item.url.isEmpty, let url = URL(string: item.url) else {
            errorMessage = "该附件缺少可打开的链接"
            return
        }
        if item.isImage {
            previewImage = item
            return
        }
        downloadingAttachmentId = item.id
        defer { downloadingAttachmentId = nil }
        do {
            let file = try await pocketDownloadTempFile(from: url, preferredName: item.name)
            sharedFile = file
        } catch is CancellationError {
            return
        } catch {
            errorMessage = "附件下载失败，请稍后重试"
        }
    }
}

// MARK: - 动态申请表单页（新增 / 编辑）

struct PocketCreditFormView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss

    let formId: Int64
    let applicationId: Int64?
    var onSubmittedGoHistory: () -> Void

    @State private var schema: PocketCreditFormSchema?
    @State private var loading = false
    @State private var submitting = false
    @State private var uploadingCount = 0
    @State private var errorMessage: String?

    @State private var titleText = ""
    @State private var selectedSemester: PocketCreditSelectOption?
    @State private var volunteerMinutesText = ""
    @State private var selectedQmClass: PocketCreditSelectOption?
    @State private var fieldValues: [Int64: PocketCreditFieldValue] = [:]
    @State private var selectedOrg: PocketCreditAuditorOrg?
    @State private var selectedAuditor: PocketCreditAuditor?

    @State private var showRequirementSheet = false
    @State private var showTitlePicker = false
    @State private var showSemesterPicker = false
    @State private var showQmPicker = false
    @State private var showOrgPicker = false
    @State private var showAuditorPicker = false
    @State private var activeChoiceSpec: PocketCreditInputSpec?
    @State private var activeDateSpec: PocketCreditInputSpec?
    @State private var activeMemberSpec: PocketCreditInputSpec?
    @State private var sharedTemplateFile: PocketCreditTempFile?
    @State private var downloadingTemplate = false
    @State private var showSubmitSuccess = false
    @State private var confirmSubmission = false
    @State private var submissionUncertain = false
    @State private var showUncertain = false

    var body: some View {
        Group {
            if let schema {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if !schema.requirementDesc.isEmpty {
                            requirementBanner(schema.requirementDesc)
                        }

                        metaPillsRow(schema)

                        if let errorMessage {
                            NishiBanner(text: errorMessage, tint: NishiTheme.signalRed)
                        }

                        mainFormCard(schema)

                        auditorSectionCard(schema)
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 24)
                }
                .scrollDismissesKeyboard(.interactively)
                .safeAreaInset(edge: .bottom) {
                    submitBar(schema)
                }
            } else if loading {
                ProgressView("正在加载申请表单...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(spacing: 12) {
                    NishiEmptyState(
                        systemName: "exclamationmark.triangle",
                        title: "申请表单加载失败",
                        message: errorMessage ?? "请稍后重试"
                    )
                    Button("重试") { Task { await loadForm() } }
                        .buttonStyle(.bordered)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle(schema.flatMap { $0.name.isEmpty ? nil : $0.name } ?? "学分认定")
        .navigationBarTitleDisplayMode(.inline)
        .task { await loadForm() }
        .sheet(isPresented: $showRequirementSheet) {
            if let desc = schema?.requirementDesc {
                NavigationStack {
                    ScrollView {
                        Text(desc)
                            .font(.body)
                            .foregroundStyle(NishiTheme.inkPrimary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(20)
                    }
                    .background(NishiTheme.canvasBackground)
                    .navigationTitle("申请要求")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("知道了") { showRequirementSheet = false }
                        }
                    }
                }
                .presentationDetents([.medium, .large])
            }
        }
        .sheet(isPresented: $showTitlePicker) {
            if let schema {
                PocketCreditTitlePickerSheet(
                    title: schema.titleLabel,
                    presets: schema.presetTitles,
                    currentValue: titleText
                ) { chosen in
                    titleText = chosen
                }
            }
        }
        .sheet(isPresented: $showSemesterPicker) {
            if let schema {
                PocketCreditSearchPickerSheet(
                    title: schema.semesterLabel,
                    items: schema.semesters,
                    label: \.name,
                    selectedId: selectedSemester?.id
                ) { picked in
                    selectedSemester = picked
                }
            }
        }
        .sheet(isPresented: $showQmPicker) {
            if let schema {
                PocketCreditSearchPickerSheet(
                    title: "归属青马工程培训班",
                    items: schema.qmClasses,
                    label: \.name,
                    selectedId: selectedQmClass?.id
                ) { picked in
                    selectedQmClass = picked
                }
            }
        }
        .sheet(isPresented: $showOrgPicker) {
            if let schema {
                PocketCreditSearchPickerSheet(
                    title: "审核人组织/院系",
                    items: schema.auditorOrgs,
                    label: \.name,
                    selectedId: selectedOrg?.id
                ) { org in
                    if selectedOrg?.id != org.id {
                        selectedOrg = org
                        selectedAuditor = nil
                    }
                }
            }
        }
        .sheet(isPresented: $showAuditorPicker) {
            if let org = selectedOrg {
                PocketCreditSearchPickerSheet(
                    title: "审核人",
                    items: org.auditors,
                    label: \.name,
                    selectedId: selectedAuditor?.id
                ) { auditor in
                    selectedAuditor = auditor
                }
            }
        }
        .sheet(item: $activeChoiceSpec) { spec in
            PocketCreditSearchPickerSheet(
                title: spec.name,
                items: spec.options,
                label: { $0.displayLabel(showUnit: spec.showOptionUnit, isPercent: spec.isPercent) },
                selectedId: fieldValues[spec.id]?.selectedOptionIndex
            ) { option in
                var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                val.selectedOptionIndex = option.index
                fieldValues[spec.id] = val
            }
        }
        .sheet(item: $activeDateSpec) { spec in
            PocketCreditDatePickerSheet(
                spec: spec,
                initialValue: fieldValues[spec.id] ?? PocketCreditFieldValue()
            ) { updated in
                fieldValues[spec.id] = updated
            }
        }
        .sheet(item: $activeMemberSpec) { spec in
            PocketCreditMemberPickerSheet(
                title: spec.name,
                existing: fieldValues[spec.id]?.members ?? []
            ) { member in
                var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                if !val.members.contains(member) && val.members.count < 20 {
                    val.members.append(member)
                }
                fieldValues[spec.id] = val
            }
        }
        .sheet(item: $sharedTemplateFile) { file in
            PocketCreditFileShareSheet(url: file.url)
        }
        .confirmationDialog("确认提交学分认定申请？", isPresented: $confirmSubmission, titleVisibility: .visible) {
            Button("确认提交") {
                if let schema { Task { await submit(schema) } }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("请核对申请内容、附件和审核人。提交后请在历史记录查看进度。")
        }
        .alert("提交结果未确认", isPresented: $showUncertain) {
            Button("查看申请记录") { onSubmittedGoHistory() }
            Button("留在此页", role: .cancel) {}
        } message: {
            Text("申请可能已经送达，请先核对历史申请记录，勿重复提交。")
        }
        .alert("提交成功", isPresented: $showSubmitSuccess) {
            Button("返回", role: .cancel) {
                dismiss()
            }
            Button("去查看") {
                onSubmittedGoHistory()
            }
        } message: {
            Text("您可在「学分认定 - 历史申请记录」查看审核进度，审核通过后学分将自动发放到您的账户。")
        }
    }

    private func requirementBanner(_ text: String) -> some View {
        Button {
            NishiHaptics.selection()
            showRequirementSheet = true
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "doc.text.fill")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.signalOrange)
                Text("申请要求：\(text)")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(NishiTheme.signalOrange)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(NishiTheme.signalOrange)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(NishiTheme.signalOrange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func metaPillsRow(_ schema: PocketCreditFormSchema) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                NishiStatusPill(text: "基础得分：\(schema.baseCredit)", tint: NishiTheme.signalOrange)
                if !schema.uniqueRangeLabel.isEmpty {
                    NishiStatusPill(text: "按\(schema.uniqueRangeLabel)去重", tint: NishiTheme.accentBlue)
                }
            }
        }
    }

    private func mainFormCard(_ schema: PocketCreditFormSchema) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                Capsule()
                    .fill(NishiTheme.signalOrange)
                    .frame(width: 4, height: 18)
                Text(schema.name.isEmpty ? "申请信息" : schema.name)
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
            }

            if schema.puType == 3 {
                VStack(alignment: .leading, spacing: 6) {
                    fieldHeader(title: "归属青马工程培训班", hint: "", required: true)
                    selectorButton(
                        text: selectedQmClass?.name,
                        placeholder: "请选择"
                    ) {
                        showQmPicker = true
                    }
                }
                Divider()
            }

            // 1. 名称
            VStack(alignment: .leading, spacing: 6) {
                fieldHeader(title: schema.titleLabel, hint: schema.titleHint, required: true)
                if !schema.presetTitles.isEmpty {
                    selectorButton(
                        text: titleText.isEmpty ? nil : titleText,
                        placeholder: "请选择或自定义输入"
                    ) {
                        showTitlePicker = true
                    }
                } else {
                    TextField("请输入", text: $titleText)
                        .textFieldStyle(.plain)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .onChange(of: titleText) { _, newValue in
                            if schema.titleMaxLength > 0 && newValue.count > schema.titleMaxLength {
                                titleText = String(newValue.prefix(schema.titleMaxLength))
                            }
                        }
                }
            }

            Divider()

            // 2. 实践或获奖时间 / 志愿服务时长
            VStack(alignment: .leading, spacing: 6) {
                fieldHeader(title: schema.semesterLabel, hint: schema.semesterHint, required: true)
                if schema.isVolunteerMinutes {
                    HStack(spacing: 8) {
                        TextField("请输入时长", text: $volunteerMinutesText)
                            .keyboardType(.numberPad)
                            .textFieldStyle(.plain)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .onChange(of: volunteerMinutesText) { _, newValue in
                                let filtered = newValue.filter(\.isNumber)
                                if filtered != newValue { volunteerMinutesText = filtered }
                            }
                        Text("分钟")
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    if schema.maxVolunteerMinutes > 0 {
                        Text("单次最多填报 \(schema.maxVolunteerMinutes) 分钟")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                } else {
                    selectorButton(
                        text: selectedSemester?.name,
                        placeholder: "请选择"
                    ) {
                        showSemesterPicker = true
                    }
                }
            }

            // 3. 动态表单字段
            ForEach(schema.inputs) { spec in
                Divider()
                dynamicFieldView(spec)
            }

            if !schema.templateName.isEmpty && !schema.templateUrl.isEmpty {
                Divider()
                Button {
                    Task { await downloadTemplate(schema) }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "arrow.down.doc.fill")
                            .foregroundStyle(NishiTheme.accentBlue)
                        Text("附件下载《\(schema.templateName)》")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(NishiTheme.accentBlue)
                            .multilineTextAlignment(.leading)
                        Spacer()
                        if downloadingTemplate {
                            ProgressView().controlSize(.small)
                        }
                    }
                    .padding(12)
                    .background(NishiTheme.accentBlue.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(downloadingTemplate)
            }
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    @ViewBuilder
    private func dynamicFieldView(_ spec: PocketCreditInputSpec) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            fieldHeader(title: spec.name, hint: spec.desc, required: spec.required)

            switch spec.kind {
            case .text:
                TextField("请输入", text: textBinding(for: spec.id))
                    .keyboardType(spec.pureNumber ? .numberPad : .default)
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .onChange(of: fieldValues[spec.id]?.text ?? "") { _, newValue in
                        var adjusted = spec.pureNumber ? newValue.filter(\.isNumber) : newValue
                        if spec.maxLength > 0 && adjusted.count > spec.maxLength {
                            adjusted = String(adjusted.prefix(spec.maxLength))
                        }
                        if adjusted != newValue {
                            var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                            val.text = adjusted
                            fieldValues[spec.id] = val
                        }
                    }
                if !spec.lengthTipText.isEmpty {
                    Text(spec.lengthTipText)
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }

            case .textarea:
                TextField("请输入", text: textBinding(for: spec.id), axis: .vertical)
                    .lineLimit(4...8)
                    .textFieldStyle(.plain)
                    .padding(12)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .onChange(of: fieldValues[spec.id]?.text ?? "") { _, newValue in
                        if spec.maxLength > 0 && newValue.count > spec.maxLength {
                            var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                            val.text = String(newValue.prefix(spec.maxLength))
                            fieldValues[spec.id] = val
                        }
                    }
                HStack {
                    if !spec.lengthTipText.isEmpty {
                        Text(spec.lengthTipText)
                            .font(.caption2)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer()
                    let count = fieldValues[spec.id]?.text.count ?? 0
                    if spec.maxLength > 0 {
                        Text("\(count)/\(spec.maxLength)")
                            .font(.caption2)
                            .monospacedDigit()
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                }

            case .singleChoice:
                if spec.options.count > 5 {
                    let chosenLabel: String? = {
                        guard let idx = fieldValues[spec.id]?.selectedOptionIndex,
                              spec.options.indices.contains(idx) else { return nil }
                        return spec.options[idx].displayLabel(showUnit: spec.showOptionUnit, isPercent: spec.isPercent)
                    }()
                    selectorButton(text: chosenLabel, placeholder: "请选择") {
                        activeChoiceSpec = spec
                    }
                } else {
                    VStack(spacing: 8) {
                        ForEach(spec.options) { option in
                            let selected = fieldValues[spec.id]?.selectedOptionIndex == option.index
                            Button {
                                NishiHaptics.selection()
                                var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                                val.selectedOptionIndex = option.index
                                fieldValues[spec.id] = val
                            } label: {
                                HStack(alignment: .top, spacing: 10) {
                                    Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                                        .font(.body)
                                        .foregroundStyle(selected ? NishiTheme.signalOrange : NishiTheme.inkTertiary)
                                        .padding(.top, 1)
                                    Text(option.displayLabel(showUnit: spec.showOptionUnit, isPercent: spec.isPercent))
                                        .font(.subheadline)
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                        .multilineTextAlignment(.leading)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .padding(12)
                                .background(
                                    (selected ? NishiTheme.signalOrange.opacity(0.10) : NishiTheme.secondarySurface),
                                    in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(selected ? NishiTheme.signalOrange : Color.clear, lineWidth: 1)
                                )
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

            case .attachments:
                PocketCreditAttachmentFieldView(
                    maxAttachments: spec.maxAttachments,
                    attachments: attachmentsBinding(for: spec.id),
                    uploadingCount: $uploadingCount,
                    errorMessage: $errorMessage
                )

            case .dateTimeRange:
                let current = fieldValues[spec.id]
                let display: String? = {
                    guard let s = current?.startEpochSeconds, let e = current?.endEpochSeconds else { return nil }
                    return "\(creditViewFormatDateTime(s)) ~ \(creditViewFormatDateTime(e))"
                }()
                selectorButton(text: display, placeholder: "请选择开始与结束时间") {
                    activeDateSpec = spec
                }

            case .date:
                let display: String? = fieldValues[spec.id]?.dateEpochSeconds.map(creditViewFormatDate)
                selectorButton(text: display, placeholder: "请选择日期") {
                    activeDateSpec = spec
                }

            case .memberSelect:
                let members = fieldValues[spec.id]?.members ?? []
                selectorButton(
                    text: members.isEmpty ? nil : "已添加 \(members.count) 人（点击继续添加）",
                    placeholder: "搜索并添加成员"
                ) {
                    activeMemberSpec = spec
                }
                if !members.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(members.enumerated()), id: \.offset) { idx, member in
                            HStack(spacing: 8) {
                                Text(member)
                                    .font(.subheadline)
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Spacer()
                                Button {
                                    var val = fieldValues[spec.id] ?? PocketCreditFieldValue()
                                    if val.members.indices.contains(idx) {
                                        val.members.remove(at: idx)
                                    }
                                    fieldValues[spec.id] = val
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(NishiTheme.inkTertiary)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }
                    }
                }
            }
        }
    }

    private func auditorSectionCard(_ schema: PocketCreditFormSchema) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Capsule()
                    .fill(NishiTheme.signalOrange)
                    .frame(width: 4, height: 18)
                Text("审核人选择")
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
            }

            VStack(alignment: .leading, spacing: 6) {
                fieldHeader(title: "审核人组织/院系", hint: "", required: true)
                selectorButton(text: selectedOrg?.name, placeholder: "请选择审核人组织/院系") {
                    showOrgPicker = true
                }
            }

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                fieldHeader(title: "审核人", hint: "", required: true)
                selectorButton(text: selectedAuditor?.name, placeholder: "请选择审核人") {
                    if selectedOrg == nil {
                        errorMessage = "请先选择审核人组织/院系"
                        NishiHaptics.notify(.warning)
                    } else {
                        showAuditorPicker = true
                    }
                }
            }
        }
        .padding(16)
        .nishiCard(cornerRadius: 16)
    }

    private func submitBar(_ schema: PocketCreditFormSchema) -> some View {
        VStack(spacing: 0) {
            Divider()
            Button {
                if submissionUncertain { onSubmittedGoHistory() }
                else { confirmSubmission = true }
            } label: {
                HStack(spacing: 8) {
                    if submitting || uploadingCount > 0 {
                        ProgressView().tint(.white)
                    }
                    Text(submissionUncertain ? "查看申请记录" : (uploadingCount > 0 ? "附件上传中..." : (submitting ? "正在提交..." : "提交申请")))
                        .font(.body.weight(.semibold))
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(
                    NishiTheme.signalOrange.opacity(submitting || uploadingCount > 0 ? 0.55 : 1),
                    in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                )
            }
            .buttonStyle(.plain)
            .disabled(submitting || uploadingCount > 0)
            .accessibilityIdentifier("pocket_credit_submit_button")
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(NishiTheme.cardBackground)
        }
    }

    private func fieldHeader(title: String, hint: String, required: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            if required {
                Text("*")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(NishiTheme.signalRed)
            }
            Text("\(title)：")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(NishiTheme.inkPrimary)
            if !hint.isEmpty {
                Text(hint)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func selectorButton(text: String?, placeholder: String, action: @escaping () -> Void) -> some View {
        Button {
            NishiHaptics.selection()
            action()
        } label: {
            HStack(spacing: 8) {
                Text((text?.isEmpty == false ? text : nil) ?? placeholder)
                    .font(.subheadline)
                    .foregroundStyle(text?.isEmpty == false ? NishiTheme.inkPrimary : NishiTheme.inkTertiary)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 11)
            .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func textBinding(for id: Int64) -> Binding<String> {
        Binding(
            get: { fieldValues[id]?.text ?? "" },
            set: { newValue in
                var val = fieldValues[id] ?? PocketCreditFieldValue()
                val.text = newValue
                fieldValues[id] = val
            }
        )
    }

    private func attachmentsBinding(for id: Int64) -> Binding<[PocketCreditAttachment]> {
        Binding(
            get: { fieldValues[id]?.attachments ?? [] },
            set: { newList in
                var val = fieldValues[id] ?? PocketCreditFieldValue()
                val.attachments = newList
                fieldValues[id] = val
            }
        )
    }

    private func loadForm() async {
        loading = true
        defer { loading = false }
        do {
            let loaded = try await env.pocketService.creditForm(formId: formId, applicationId: applicationId)
            schema = loaded
            applyInitialValues(from: loaded)
            errorMessage = nil
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func applyInitialValues(from loaded: PocketCreditFormSchema) {
        if let prefill = loaded.prefill {
            titleText = prefill.title
            volunteerMinutesText = prefill.volunteerMinutes
            if let matchSem = loaded.semesters.first(where: { $0.id == prefill.semesterId }) {
                selectedSemester = matchSem
            } else if prefill.semesterId != 0 && !prefill.semesterName.isEmpty {
                selectedSemester = PocketCreditSelectOption(id: prefill.semesterId, name: prefill.semesterName)
            }
            if prefill.ymId > 0 {
                selectedQmClass = loaded.qmClasses.first(where: { $0.id == prefill.ymId })
                    ?? PocketCreditSelectOption(id: prefill.ymId, name: prefill.ymName)
            }
            fieldValues = prefill.fieldValues
            if prefill.auditorId > 0 {
                for org in loaded.auditorOrgs {
                    if let person = org.auditors.first(where: { $0.id == prefill.auditorId }) {
                        selectedOrg = org
                        selectedAuditor = person
                        break
                    }
                }
            }
        }
        if selectedOrg == nil && loaded.auditorOrgs.count == 1 {
            selectedOrg = loaded.auditorOrgs.first
            if loaded.auditorOrgs[0].auditors.count == 1 {
                selectedAuditor = loaded.auditorOrgs[0].auditors.first
            }
        }
    }

    private func submit(_ schema: PocketCreditFormSchema) async {
        guard !submitting, !submissionUncertain, !showSubmitSuccess else { return }
        guard uploadingCount == 0 else {
            errorMessage = "请等待文件上传完成"
            return
        }
        submitting = true
        defer { submitting = false }
        let submission = PocketCreditSubmission(
            formId: schema.formId,
            applicationId: schema.prefill?.applicationId ?? applicationId,
            puType: schema.puType,
            isVolunteerMinutes: schema.isVolunteerMinutes,
            maxVolunteerMinutes: schema.maxVolunteerMinutes,
            titleLabel: schema.titleLabel,
            semesterLabel: schema.semesterLabel,
            title: titleText,
            semesterId: selectedSemester?.id ?? 0,
            volunteerMinutes: Int(volunteerMinutesText) ?? 0,
            auditorId: selectedAuditor?.id ?? 0,
            ymId: selectedQmClass?.id,
            inputs: schema.inputs,
            values: fieldValues
        )
        do {
            try await env.pocketService.submitCreditApplication(submission)
            errorMessage = nil
            NishiHaptics.notify(.success)
            showSubmitSuccess = true
        } catch {
            submissionUncertain = PocketWrite.uncertain(error)
            showUncertain = submissionUncertain
            errorMessage = submissionUncertain ? "提交结果未确认，请先查看申请记录。" : error.localizedDescription
            NishiHaptics.notify(.error)
        }
    }

    private func downloadTemplate(_ schema: PocketCreditFormSchema) async {
        guard let url = URL(string: schema.templateUrl) else { return }
        downloadingTemplate = true
        defer { downloadingTemplate = false }
        do {
            sharedTemplateFile = try await pocketDownloadTempFile(from: url, preferredName: schema.templateName)
        } catch is CancellationError {
            return
        } catch {
            errorMessage = "模板下载失败，请稍后重试"
        }
    }
}

// MARK: - 附件上传子视图（支持相册图片压缩上传 + 文件选择器）

private struct PocketCreditAttachmentFieldView: View {
    @Environment(AppEnvironment.self) private var env
    let maxAttachments: Int
    @Binding var attachments: [PocketCreditAttachment]
    @Binding var uploadingCount: Int
    @Binding var errorMessage: String?

    @State private var selectedPhotos: [PhotosPickerItem] = []
    @State private var showFileImporter = false
    @State private var localUploading = 0

    private var remaining: Int {
        max(0, maxAttachments - attachments.count)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !attachments.isEmpty {
                VStack(spacing: 8) {
                    ForEach(attachments) { item in
                        HStack(spacing: 10) {
                            Image(systemName: item.isImage ? "photo.fill" : "doc.fill")
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.accentBlue)
                            Text(item.name)
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkPrimary)
                                .lineLimit(1)
                            Spacer()
                            Button {
                                NishiHaptics.impact(.light)
                                attachments.removeAll { $0.id == item.id }
                            } label: {
                                Image(systemName: "trash")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.signalRed)
                                    .padding(6)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }

            if localUploading > 0 {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("正在上传 \(localUploading) 个文件...")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }

            if remaining > 0 {
                HStack(spacing: 10) {
                    PhotosPicker(
                        selection: $selectedPhotos,
                        maxSelectionCount: remaining,
                        matching: .images
                    ) {
                        Label("选择照片", systemImage: "photo.on.rectangle.angled")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(NishiTheme.signalOrange)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(NishiTheme.signalOrange.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    Button {
                        NishiHaptics.selection()
                        showFileImporter = true
                    } label: {
                        Label("选择文件", systemImage: "folder")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(NishiTheme.accentBlue)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }

            Text("已上传 \(attachments.count)/\(maxAttachments) 个文件，支持照片、PDF 及常见办公文档")
                .font(.caption2)
                .foregroundStyle(NishiTheme.inkTertiary)
        }
        .onChange(of: selectedPhotos) { _, items in
            guard !items.isEmpty else { return }
            selectedPhotos = []
            Task { await uploadPhotos(items) }
        }
        .fileImporter(
            isPresented: $showFileImporter,
            allowedContentTypes: [.pdf, .image, .plainText, .commaSeparatedText, .data],
            allowsMultipleSelection: remaining > 1
        ) { result in
            switch result {
            case .success(let urls):
                Task { await uploadFiles(urls) }
            case .failure(let error):
                errorMessage = "读取文件失败：\(error.localizedDescription)"
            }
        }
    }

    private func uploadPhotos(_ items: [PhotosPickerItem]) async {
        let slots = Array(items.prefix(remaining))
        guard !slots.isEmpty else { return }
        localUploading += slots.count
        uploadingCount += slots.count
        defer {
            localUploading = max(0, localUploading - slots.count)
            uploadingCount = max(0, uploadingCount - slots.count)
        }
        for item in slots {
            do {
                guard let rawData = try await item.loadTransferable(type: Data.self) else { continue }
                let compressed = UIImage(data: rawData)?.jpegData(compressionQuality: 0.8) ?? rawData
                let name = "photo-\(UUID().uuidString.prefix(8)).jpg"
                let uploaded = try await env.pocketService.uploadCreditAttachment(
                    filename: name,
                    mimeType: "image/jpeg",
                    data: compressed
                )
                attachments.append(uploaded)
                NishiHaptics.impact(.light)
            } catch is CancellationError {
                return
            } catch {
                errorMessage = "照片上传失败：\(error.localizedDescription)"
                NishiHaptics.notify(.error)
            }
        }
    }

    private func uploadFiles(_ urls: [URL]) async {
        let slots = Array(urls.prefix(remaining))
        guard !slots.isEmpty else { return }
        localUploading += slots.count
        uploadingCount += slots.count
        defer {
            localUploading = max(0, localUploading - slots.count)
            uploadingCount = max(0, uploadingCount - slots.count)
        }
        for url in slots {
            do {
                let accessed = url.startAccessingSecurityScopedResource()
                defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                let data = try Data(contentsOf: url)
                let filename = url.lastPathComponent.isEmpty ? "attachment.bin" : url.lastPathComponent
                let mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                let uploaded = try await env.pocketService.uploadCreditAttachment(
                    filename: filename,
                    mimeType: mime,
                    data: data
                )
                attachments.append(uploaded)
                NishiHaptics.impact(.light)
            } catch is CancellationError {
                return
            } catch {
                errorMessage = "文件上传失败：\(error.localizedDescription)"
                NishiHaptics.notify(.error)
            }
        }
    }
}

// MARK: - 通用选择器弹窗与预览辅助

private struct PocketCreditSearchPickerSheet<Item: Identifiable>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let items: [Item]
    let label: (Item) -> String
    let selectedId: Item.ID?
    let onSelect: (Item) -> Void

    @State private var query = ""

    private var filtered: [Item] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return items }
        return items.filter { label($0).localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        NavigationStack {
            List {
                if filtered.isEmpty {
                    NishiEmptyState(systemName: "magnifyingglass", title: "无匹配选项", message: "请尝试其他关键词")
                        .listRowBackground(Color.clear)
                } else {
                    ForEach(filtered) { item in
                        Button {
                            NishiHaptics.selection()
                            onSelect(item)
                            dismiss()
                        } label: {
                            HStack(spacing: 10) {
                                Text(label(item))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                if selectedId == item.id {
                                    Image(systemName: "checkmark")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(NishiTheme.signalOrange)
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .searchable(text: $query, prompt: "搜索\(title)")
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct PocketCreditTitlePickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let presets: [String]
    let currentValue: String
    let onSelect: (String) -> Void

    @State private var query = ""
    @State private var customInput = ""

    private var filtered: [String] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return presets }
        return presets.filter { $0.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section("自定义输入") {
                    HStack(spacing: 8) {
                        TextField("其他，请输入", text: $customInput)
                        Button("确认") {
                            let trimmed = customInput.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !trimmed.isEmpty else { return }
                            onSelect(trimmed)
                            dismiss()
                        }
                        .disabled(customInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                Section("可选名称") {
                    if filtered.isEmpty {
                        Text("无匹配预设名称，可在上方自定义输入。")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    } else {
                        ForEach(filtered, id: \.self) { name in
                            Button {
                                NishiHaptics.selection()
                                onSelect(name)
                                dismiss()
                            } label: {
                                HStack {
                                    Text(name)
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    Spacer()
                                    if currentValue == name {
                                        Image(systemName: "checkmark")
                                            .foregroundStyle(NishiTheme.signalOrange)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .searchable(text: $query, prompt: "搜索\(title)")
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
            }
            .onAppear {
                if !presets.contains(currentValue) {
                    customInput = currentValue
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct PocketCreditDatePickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let spec: PocketCreditInputSpec
    let initialValue: PocketCreditFieldValue
    let onConfirm: (PocketCreditFieldValue) -> Void

    @State private var singleDate: Date
    @State private var startDate: Date
    @State private var endDate: Date

    init(
        spec: PocketCreditInputSpec,
        initialValue: PocketCreditFieldValue,
        onConfirm: @escaping (PocketCreditFieldValue) -> Void
    ) {
        self.spec = spec
        self.initialValue = initialValue
        self.onConfirm = onConfirm
        let now = Date()
        _singleDate = State(initialValue: initialValue.dateEpochSeconds.map { Date(timeIntervalSince1970: TimeInterval($0)) } ?? now)
        _startDate = State(initialValue: initialValue.startEpochSeconds.map { Date(timeIntervalSince1970: TimeInterval($0)) } ?? now)
        _endDate = State(initialValue: initialValue.endEpochSeconds.map { Date(timeIntervalSince1970: TimeInterval($0)) } ?? now)
    }

    var body: some View {
        NavigationStack {
            Form {
                if spec.kind == .dateTimeRange {
                    DatePicker("开始时间", selection: $startDate, displayedComponents: [.date, .hourAndMinute])
                    DatePicker("结束时间", selection: $endDate, in: startDate..., displayedComponents: [.date, .hourAndMinute])
                } else {
                    DatePicker("选择日期", selection: $singleDate, displayedComponents: [.date])
                        .datePickerStyle(.graphical)
                }
                if !spec.required {
                    Section {
                        Button("清除已选时间", role: .destructive) {
                            var cleared = initialValue
                            cleared.dateEpochSeconds = nil
                            cleared.startEpochSeconds = nil
                            cleared.endEpochSeconds = nil
                            onConfirm(cleared)
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle(spec.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("确定") {
                        var updated = initialValue
                        if spec.kind == .dateTimeRange {
                            let s = Int64(startDate.timeIntervalSince1970)
                            let e = max(s, Int64(endDate.timeIntervalSince1970))
                            updated.startEpochSeconds = s
                            updated.endEpochSeconds = e
                        } else {
                            updated.dateEpochSeconds = Int64(singleDate.timeIntervalSince1970)
                        }
                        onConfirm(updated)
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct PocketCreditMemberPickerSheet: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.dismiss) private var dismiss
    let title: String
    let existing: [String]
    let onAdd: (String) -> Void

    @State private var query = ""
    @State private var results: [String] = []
    @State private var searching = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                if let errorMessage {
                    NishiBanner(text: errorMessage, tint: NishiTheme.signalRed)
                        .listRowBackground(Color.clear)
                }
                if searching {
                    ProgressView("正在搜索成员...")
                        .frame(maxWidth: .infinity)
                } else if results.isEmpty {
                    Text(query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "请输入学号或姓名后点击搜索" : "未找到匹配的同学")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                } else {
                    ForEach(results, id: \.self) { person in
                        let added = existing.contains(person)
                        Button {
                            NishiHaptics.selection()
                            onAdd(person)
                            dismiss()
                        } label: {
                            HStack {
                                Text(person)
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Spacer()
                                if added {
                                    Text("已添加")
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkTertiary)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(added)
                    }
                }
            }
            .searchable(text: $query, prompt: "请输入账号或姓名")
            .onSubmit(of: .search) {
                Task { await performSearch() }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("搜索") { Task { await performSearch() } }
                        .disabled(query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || searching)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func performSearch() async {
        let keyword = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !keyword.isEmpty else { return }
        searching = true
        defer { searching = false }
        do {
            results = try await env.pocketService.searchCreditUsers(keyword: keyword)
            errorMessage = nil
        } catch is CancellationError {
            return
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct PocketCreditImagePreviewSheet: View {
    @Environment(\.dismiss) private var dismiss
    let attachment: PocketCreditAttachment

    var body: some View {
        NavigationStack {
            ZStack {
                NishiTheme.canvasBackground.ignoresSafeArea()
                if let url = URL(string: attachment.url) {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .success(let image):
                            image
                                .resizable()
                                .scaledToFit()
                                .padding(12)
                        case .failure:
                            NishiEmptyState(systemName: "photo", title: "图片加载失败", message: attachment.name)
                        default:
                            ProgressView("正在加载图片...")
                        }
                    }
                }
            }
            .navigationTitle(attachment.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }
}

private final class PocketCreditTempFile: Identifiable {
    let id = UUID()
    let url: URL

    init(data: Data, filename: String) throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let leaf = filename.replacingOccurrences(of: "\\", with: "/").components(separatedBy: "/").last ?? ""
        let safe = leaf.isEmpty || leaf == "." || leaf == ".." ? "PU-附件" : leaf
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let target = dir.appendingPathComponent(safe, isDirectory: false)
        try data.write(to: target, options: .atomic)
        self.url = target
    }

    deinit {
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
    }
}

private struct PocketCreditFileShareSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

private func pocketDownloadTempFile(from url: URL, preferredName: String) async throws -> PocketCreditTempFile {
    let (data, response) = try await URLSession.shared.data(from: url)
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
        throw PocketError.message("文件下载失败（\(http.statusCode)）")
    }
    let name = preferredName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        ? (response.suggestedFilename ?? "PU-附件")
        : preferredName
    return try PocketCreditTempFile(data: data, filename: name)
}

private func creditStatusTint(_ status: PocketCreditStatusTab) -> Color {
    switch status {
    case .pending: return NishiTheme.signalOrange
    case .approved: return NishiTheme.signalGreen
    case .rejected: return NishiTheme.signalRed
    }
}

private func creditViewFormatDateTime(_ epochSeconds: Int64) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    formatter.dateFormat = "yyyy-MM-dd HH:mm"
    return formatter.string(from: Date(timeIntervalSince1970: TimeInterval(epochSeconds)))
}

private func creditViewFormatDate(_ epochSeconds: Int64) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date(timeIntervalSince1970: TimeInterval(epochSeconds)))
}
