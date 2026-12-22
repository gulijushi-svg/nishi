import NishiCore
import SwiftUI
import UIKit

/// Express pickup hub combining multi-platform Packages (`包裹`) and Identity Codes (`身份码`).
/// Replicates Android `ExpressHub` + `ExpressScreen.kt` 1:1 while keeping `pickup.tab.packages` and `pickup.tab.identity`.
struct PickupServiceView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme

    @State private var showIdentity = PickupIdentityLaunch.openIdentityTab
    @State private var expressVM: PickupExpressViewModel?
    @State private var accountsPlatform: PickupPlatform?
    @State private var showAccounts = false
    @State private var showPasteSheet = false
    @State private var showOptionsSheet = false
    @State private var showQuickLinks = false

    @State private var waybillInput = ""
    @State private var suffixInput = ""
    @State private var confirmPastedPickup: SmsPickup?
    @State private var deleteTargetItem: ExpressItem?
    @State private var deleteTargetSms: SmsPickup?
    @State private var bannerMessage: String?
    @State private var launchFailure: String?
    @State private var openingExternal = false
    @State private var requestOpenCainiaoToken = 0

    var body: some View {
        applyExpressAlerts(
            to: applyExpressSheets(to: hubContent)
        )
    }

    private var hubContent: some View {
        VStack(spacing: 0) {
            pagePicker
            if showIdentity {
                PickupIdentityView(
                    requestOpenCainiaoToken: requestOpenCainiaoToken,
                    onOpenAccounts: { platform in
                        accountsPlatform = platform
                        showAccounts = true
                    },
                    onUseNotification: {
                        showIdentity = false
                        showPasteSheet = true
                    }
                )
            } else if let expressVM {
                packagesPage(vm: expressVM)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("快递")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button("管理账号") {
                    accountsPlatform = .taobao
                    showAccounts = true
                }
                .accessibilityIdentifier("pickup.accounts")
            }
        }
        .navigationDestination(isPresented: $showAccounts) {
            PickupAccountView(
                initialPlatform: accountsPlatform ?? .taobao,
                onShowCainiao: {
                    env.pickupIdentity.setEntryEnabled(.cainiao, enabled: true)
                    env.pickupIdentity.select(.cainiao)
                    requestOpenCainiaoToken &+= 1
                    showIdentity = true
                }
            )
        }
        .onAppear {
            ensureExpressViewModel()
        }
        .onChange(of: env.sessionEpoch) { _, _ in
            expressVM = nil
            ensureExpressViewModel()
        }
    }

    private func applyExpressSheets<Content: View>(to content: Content) -> some View {
        content
            .sheet(isPresented: $showPasteSheet) {
                if let expressVM {
                    PickupPasteNotificationSheet(
                        onAddParsed: { pickup in
                            bannerMessage = expressVM.addLocalPickup(pickup)
                            NishiHaptics.notify(.success)
                        },
                        onAddManual: { code, station, carrier, tracking in
                            let msg = expressVM.addManualPickup(
                                code: code,
                                station: station,
                                carrier: carrier,
                                trackingNo: tracking
                            )
                            bannerMessage = msg
                            NishiHaptics.notify(.success)
                            return msg
                        }
                    )
                }
            }
            .sheet(isPresented: $showOptionsSheet) {
                if let expressVM {
                    PickupOptionsSheet(
                        crossLookup: Binding(
                            get: { expressVM.ui.crossLookup },
                            set: { expressVM.setCrossLookup($0) }
                        ),
                        onOpenQuickLink: { dest in
                            openExternal(dest)
                        }
                    )
                }
            }
            .sheet(item: Binding(
                get: { expressVM?.ui.detailFor },
                set: { item in if item == nil { expressVM?.dismissDetail() } }
            )) { detailItem in
                if let expressVM {
                    ExpressDetailSheet(
                        item: detailItem,
                        detail: expressVM.ui.detail,
                        loading: expressVM.ui.detailLoading,
                        error: expressVM.ui.detailError,
                        onCopy: { copySensitive($0) },
                        onRetry: { expressVM.loadDetail(detailItem) }
                    )
                }
            }
    }

    private func applyExpressAlerts<Content: View>(to content: Content) -> some View {
        content
            .alert("加入本机待取件？", isPresented: Binding(
                get: { confirmPastedPickup != nil },
                set: { if !$0 { confirmPastedPickup = nil } }
            )) {
                Button("确认添加") {
                    if let pickup = confirmPastedPickup, let expressVM {
                        bannerMessage = expressVM.addLocalPickup(pickup)
                        waybillInput = ""
                        NishiHaptics.notify(.success)
                    }
                    confirmPastedPickup = nil
                }
                Button("取消", role: .cancel) { confirmPastedPickup = nil }
            } message: {
                if let pickup = confirmPastedPickup {
                    let parts = [
                        "取件码：\(pickup.code)",
                        pickup.station.isEmpty ? nil : "站点：\(pickup.station)",
                        pickup.carrier.isEmpty ? nil : "快递：\(pickup.carrier)",
                        pickup.trackingNo.map { "运单号：\($0)" },
                        "仅在本机保留识别结果，最多 7 天。不会保存原文或联网查询。"
                    ].compactMap { $0 }
                    Text(parts.joined(separator: "\n"))
                }
            }
            .alert("删除包裹", isPresented: Binding(
                get: { deleteTargetItem != nil },
                set: { if !$0 { deleteTargetItem = nil } }
            )) {
                Button("删除", role: .destructive) {
                    if let target = deleteTargetItem {
                        expressVM?.deleteExpressItem(target)
                        bannerMessage = "已删除"
                    }
                    deleteTargetItem = nil
                }
                Button("取消", role: .cancel) { deleteTargetItem = nil }
            } message: {
                if let no = deleteTargetItem?.trackingNo, !no.isEmpty {
                    Text("确认删除运单 \(no)？重新查询该单号可恢复。")
                } else {
                    Text("确认从列表中删除此包裹？")
                }
            }
            .alert("删除本机取件码", isPresented: Binding(
                get: { deleteTargetSms != nil },
                set: { if !$0 { deleteTargetSms = nil } }
            )) {
                Button("删除", role: .destructive) {
                    if let target = deleteTargetSms {
                        expressVM?.deleteSmsPickup(id: target.id)
                        bannerMessage = "已删除"
                    }
                    deleteTargetSms = nil
                }
                Button("取消", role: .cancel) { deleteTargetSms = nil }
            } message: {
                Text("确认删除取件码 \(deleteTargetSms?.code ?? "")？")
            }
            .alert("无法打开快递服务", isPresented: Binding(
                get: { launchFailure != nil },
                set: { if !$0 { launchFailure = nil } }
            )) {
                Button("知道了", role: .cancel) { launchFailure = nil }
            } message: {
                Text(launchFailure ?? "")
            }
    }

    private func ensureExpressViewModel() {
        if expressVM == nil {
            expressVM = PickupExpressViewModel(graph: env.pickupGraph)
        }
    }

    // MARK: - Top Tab Bar

    private var pagePicker: some View {
        HStack(spacing: 0) {
            pageTab(title: "包裹", systemImage: "shippingbox", selected: !showIdentity, identifier: "pickup.tab.packages") {
                showIdentity = false
            }
            pageTab(title: "身份码", systemImage: "qrcode", selected: showIdentity, identifier: "pickup.tab.identity") {
                showIdentity = true
            }
        }
        .padding(3)
        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 4)
    }

    private func pageTab(title: String, systemImage: String, selected: Bool, identifier: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 15, weight: .semibold))
                Text(title)
                    .font(.subheadline.weight(selected ? .bold : .medium))
            }
            .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
            .frame(maxWidth: .infinity, minHeight: 40)
            .background(selected ? NishiTheme.cardBackground : Color.clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    // MARK: - Packages Page

    private func packagesPage(vm: PickupExpressViewModel) -> some View {
        let ui = vm.ui
        let localItems: [SmsPickup] = {
            switch ui.tab {
            case .wait: return ui.smsPickups.filter { !ui.smsPickedIds.contains($0.id) }
            case .picked: return ui.smsPickups.filter { ui.smsPickedIds.contains($0.id) }
            case .transit: return []
            }
        }()
        let groups: [StationGroup] = {
            switch ui.tab {
            case .wait: return ui.stations
            case .transit: return ui.inTransit
            case .picked: return ui.picked
            }
        }()

        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                packagesHeaderSection(vm: vm, ui: ui)
                segmentTabs(vm: vm, ui: ui)
                packagesEmptyOrErrorSection(vm: vm, ui: ui, groups: groups, localItems: localItems)
                if !localItems.isEmpty {
                    localSmsSection(vm: vm, items: localItems, isPickedTab: ui.tab == .picked)
                }
                ForEach(groups) { group in
                    stationGroupSection(vm: vm, group: group, tab: ui.tab)
                }
                secondaryQuickLinksSection
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)
            .padding(.bottom, 28)
        }
        .refreshable {
            await vm.refreshAndWait(force: true)
        }
    }

    @ViewBuilder
    private func packagesHeaderSection(vm: PickupExpressViewModel, ui: ExpressUiState) -> some View {
        statusBarRow(vm: vm, ui: ui)

        if let bannerMessage {
            HStack {
                Text(bannerMessage)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(NishiTheme.inkPrimary)
                Spacer()
                Button("关闭") { self.bannerMessage = nil }
                    .font(.caption.weight(.semibold))
            }
            .padding(12)
            .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }

        waybillSearchCard(vm: vm, ui: ui)

        if let needSuffixNo = ui.needSuffixFor {
            sfSuffixCard(vm: vm, ui: ui, trackingNo: needSuffixNo)
        }

        if let partial = ui.partialError, !partial.isEmpty {
            HStack(spacing: 8) {
                Text(partial)
                    .font(.footnote)
                    .foregroundStyle(NishiTheme.signalRed)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if partial.contains("重新登录") {
                    Button("去登录") {
                        accountsPlatform = .taobao
                        showAccounts = true
                    }
                    .font(.caption.weight(.semibold))
                }
            }
            .padding(12)
            .background(NishiTheme.signalRed.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    @ViewBuilder
    private func packagesEmptyOrErrorSection(
        vm: PickupExpressViewModel,
        ui: ExpressUiState,
        groups: [StationGroup],
        localItems: [SmsPickup]
    ) -> some View {
        if ui.loading && groups.isEmpty && localItems.isEmpty {
            VStack(spacing: 12) {
                ProgressView().controlSize(.large)
                Text("正在同步各平台包裹…")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            .frame(maxWidth: .infinity, minHeight: 180)
        } else if let error = ui.error, groups.isEmpty && localItems.isEmpty {
            VStack(spacing: 12) {
                Text(error)
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.signalRed)
                    .multilineTextAlignment(.center)
                HStack(spacing: 10) {
                    Button("登录快递账号") {
                        accountsPlatform = .taobao
                        showAccounts = true
                    }
                    .buttonStyle(.borderedProminent)
                    Button("重试") {
                        vm.refresh(force: true)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity)
            .nishiCard(cornerRadius: 18)
        } else if groups.isEmpty && localItems.isEmpty {
            emptyPackagesState(ui: ui)
        }
    }

    private func statusBarRow(vm: PickupExpressViewModel, ui: ExpressUiState) -> some View {
        HStack(spacing: 8) {
            Text(ui.loggedInPlatforms.isEmpty
                 ? "本机取件码"
                 : "已连接 \(ui.loggedInPlatforms.count) 个平台" + (ui.showingOfflineCache ? " · 离线缓存" : ""))
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)
                .lineLimit(1)
            Spacer(minLength: 4)
            Button {
                showPasteSheet = true
            } label: {
                Label("粘贴通知", systemImage: "doc.on.clipboard")
                    .font(.caption.weight(.semibold))
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .accessibilityIdentifier("pickup.pasteNotification")

            Button {
                showOptionsSheet = true
            } label: {
                Image(systemName: "slider.horizontal.3")
                    .font(.subheadline.weight(.medium))
            }
            .buttonStyle(.plain)
            .foregroundStyle(NishiTheme.inkSecondary)
            .accessibilityLabel("识别与查件设置")

            Button {
                vm.refresh(force: true)
            } label: {
                if ui.loading {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "arrow.clockwise")
                        .font(.subheadline.weight(.medium))
                }
            }
            .buttonStyle(.plain)
            .foregroundStyle(NishiTheme.inkSecondary)
            .disabled(ui.loading)
            .accessibilityLabel("刷新包裹")
        }
    }

    private func waybillSearchCard(vm: PickupExpressViewModel, ui: ExpressUiState) -> some View {
        let detected = SmsCodeExtractor.extract(body: waybillInput)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                TextField("运单号或取件短信", text: $waybillInput)
                    .textFieldStyle(.roundedBorder)
                    .submitLabel(.search)
                    .onSubmit { submitSearch(vm: vm, detected: detected) }
                    .accessibilityIdentifier("pickup.waybillInput")

                if !waybillInput.isEmpty {
                    Button {
                        waybillInput = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(NishiTheme.inkTertiary)
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    submitSearch(vm: vm, detected: detected)
                } label: {
                    if ui.searching {
                        ProgressView().controlSize(.small)
                    } else {
                        Text(detected != nil ? "添加" : "查询")
                            .font(.subheadline.weight(.semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(waybillInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || ui.searching)
                .accessibilityIdentifier("pickup.waybillSearch")
            }

            Text(detected != nil
                 ? "已识别取件码 \(detected!.code)，确认后仅保存在本机"
                 : "粘贴短信可在本机识别取件码。查件仅发送运单号给已登录的平台。")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkSecondary)

            if ui.searchResult != nil || ui.searchNotice != nil {
                Divider()
                HStack {
                    Text("查询结果")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkSecondary)
                    Spacer()
                    Button("关闭") { vm.clearSearch() }
                        .font(.caption.weight(.semibold))
                }
            }

            if let code = ui.searchResult {
                Button {
                    copySensitive(code.code)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("取件码（\(code.expressId)）· 点按复制")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                        Text(code.code)
                            .font(.title.monospaced().weight(.bold))
                            .foregroundStyle(NishiTheme.accentBlue)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
            }

            if let notice = ui.searchNotice {
                Text(notice)
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }

            if ui.searchResult == nil, let searched = ui.lastSearchedNo, !searched.isEmpty {
                HStack(spacing: 10) {
                    Button("复制单号并打开菜鸟") {
                        copySensitive(searched)
                        if let dest = PickupDestination.latest.first(where: { $0.id == "cainiao-code" }) {
                            openExternal(dest)
                        }
                    }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    if ui.searchSuggestLogin {
                        Button("登录更多平台") {
                            accountsPlatform = .taobao
                            showAccounts = true
                        }
                        .font(.caption.weight(.semibold))
                    }
                }
            } else if ui.searchSuggestLogin {
                Button("登录更多平台") {
                    accountsPlatform = .taobao
                    showAccounts = true
                }
                .font(.caption.weight(.semibold))
            }
        }
        .padding(14)
        .nishiCard(cornerRadius: 18)
    }

    private func sfSuffixCard(vm: PickupExpressViewModel, ui: ExpressUiState, trackingNo: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("验证顺丰收件手机后 4 位查询 \(trackingNo)")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(NishiTheme.inkPrimary)
                Spacer()
                Button {
                    vm.dismissSuffix()
                    suffixInput = ""
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.plain)
            }
            HStack(spacing: 8) {
                TextField("手机后 4 位", text: Binding(
                    get: { suffixInput },
                    set: { suffixInput = String($0.filter(\.isNumber).prefix(4)) }
                ))
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)

                Button("验证查询") {
                    vm.lookupWithSuffix(suffixInput)
                }
                .buttonStyle(.borderedProminent)
                .disabled(suffixInput.count != 4 || ui.searching)
            }
        }
        .padding(14)
        .background(NishiTheme.signalOrange.opacity(0.12), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private func segmentTabs(vm: PickupExpressViewModel, ui: ExpressUiState) -> some View {
        HStack(spacing: 4) {
            ForEach(ExpressTab.allCases) { tab in
                let selected = ui.tab == tab
                let count = ui.count(for: tab)
                Button {
                    NishiHaptics.selection()
                    vm.setTab(tab)
                } label: {
                    HStack(spacing: 4) {
                        Text(tab.label)
                            .font(.footnote.weight(selected ? .bold : .medium))
                            .foregroundStyle(selected ? NishiTheme.inkPrimary : NishiTheme.inkSecondary)
                        if count > 0 {
                            Text("\(count)")
                                .font(.caption2.weight(.bold))
                                .monospacedDigit()
                                .foregroundStyle(selected ? NishiTheme.accentBlue : NishiTheme.inkSecondary)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 36)
                    .background(
                        selected ? NishiTheme.cardBackground : Color.clear,
                        in: RoundedRectangle(cornerRadius: 9, style: .continuous)
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("pickup.express.tab.\(tab.rawValue)")
            }
        }
        .padding(3)
        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func emptyPackagesState(ui: ExpressUiState) -> some View {
        VStack(spacing: 12) {
            Image(systemName: "shippingbox")
                .font(.system(size: 38, weight: .light))
                .foregroundStyle(NishiTheme.accentBlue)
            Text(ui.tab == .wait ? "暂无待取件包裹" : (ui.tab == .transit ? "暂无运输中包裹" : "暂无已签收包裹"))
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            if ui.loggedInPlatforms.isEmpty {
                Text(ui.tab == .wait
                     ? "登录顺丰、淘宝或拼多多账号自动同步包裹，或粘贴取件通知直接添加。"
                     : "登录快递账号后可查看包裹进度。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .multilineTextAlignment(.center)
                HStack(spacing: 10) {
                    Button("登录快递账号") {
                        accountsPlatform = .taobao
                        showAccounts = true
                    }
                    .buttonStyle(.borderedProminent)
                    if ui.tab == .wait {
                        Button("粘贴取件通知") {
                            showPasteSheet = true
                        }
                        .buttonStyle(.bordered)
                    }
                }
            }
        }
        .padding(.vertical, 30)
        .padding(.horizontal, 18)
        .frame(maxWidth: .infinity)
        .nishiCard(cornerRadius: 18)
    }

    private func localSmsSection(vm: PickupExpressViewModel, items: [SmsPickup], isPickedTab: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "mappin.and.ellipse")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(NishiTheme.accentBlue)
                Text("本机取件码")
                    .font(.headline)
                    .foregroundStyle(NishiTheme.inkPrimary)
                Text("最多保留 7 天")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            ForEach(items) { item in
                SmsPickupCard(
                    item: item,
                    picked: isPickedTab,
                    onCopy: { copySensitive($0) },
                    onTogglePicked: {
                        if isPickedTab {
                            vm.restoreSmsPicked(id: item.id)
                            bannerMessage = "已恢复至待取件"
                        } else {
                            vm.markSmsPicked(id: item.id)
                            bannerMessage = "已标记已取出"
                        }
                        NishiHaptics.selection()
                    },
                    onDelete: { deleteTargetSms = item }
                )
            }
        }
    }

    private func stationGroupSection(vm: PickupExpressViewModel, group: StationGroup, tab: ExpressTab) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "mappin.and.ellipse")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(NishiTheme.accentBlue)
                Text(group.stationName)
                    .font(.headline)
                    .foregroundStyle(NishiTheme.inkPrimary)
            }
            ForEach(group.items) { item in
                ExpressItemCard(
                    item: item,
                    isPickedTab: tab == .picked,
                    dark: colorScheme == .dark,
                    onTap: { vm.loadDetail(item) },
                    onCopyCode: { copySensitive($0) },
                    onTogglePicked: {
                        if tab == .picked {
                            vm.restorePicked(item)
                            bannerMessage = "已恢复至待取件"
                        } else {
                            vm.markPicked(item)
                            bannerMessage = "已移入已签收"
                        }
                        NishiHaptics.selection()
                    },
                    onDelete: { deleteTargetItem = item }
                )
            }
        }
    }

    private var secondaryQuickLinksSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.easeInOut(duration: 0.2)) {
                    showQuickLinks.toggle()
                }
            } label: {
                HStack {
                    Text("官方应用快捷入口")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkSecondary)
                    Spacer()
                    Image(systemName: showQuickLinks ? "chevron.up" : "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                .padding(.vertical, 6)
            }
            .buttonStyle(.plain)

            if showQuickLinks {
                VStack(spacing: 0) {
                    let all = PickupDestination.latest
                    ForEach(Array(all.enumerated()), id: \.element.id) { index, dest in
                        Button {
                            openExternal(dest)
                        } label: {
                            HStack(spacing: 12) {
                                NishiIconBadge(
                                    systemName: dest.systemImage,
                                    tint: dest.group == .code ? NishiTheme.signalIndigo : NishiTheme.signalOrange,
                                    size: 32
                                )
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(dest.title)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    Text(dest.detail)
                                        .font(.caption2)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                                Spacer()
                                Image(systemName: "arrow.up.forward")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                        }
                        .buttonStyle(.plain)
                        .disabled(openingExternal)
                        .accessibilityIdentifier("pickup.\(dest.id)")
                        if index < all.count - 1 {
                            Divider().padding(.leading, 56)
                        }
                    }
                }
                .nishiCard(cornerRadius: 16)
            }
        }
        .padding(.top, 4)
    }

    // MARK: - Actions

    private func submitSearch(vm: PickupExpressViewModel, detected: SmsPickup?) {
        let raw = waybillInput
        guard !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !vm.ui.searching else { return }
        if let detected {
            confirmPastedPickup = detected
            return
        }
        let extracted = vm.extractTrackingNo(raw)
        if !extracted.isEmpty && extracted != raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() {
            waybillInput = extracted
        }
        vm.lookupByTrackingNo(raw) { cleanNo, found in
            if found {
                waybillInput = ""
            } else if !cleanNo.isEmpty {
                waybillInput = cleanNo
            }
        }
    }

    private func copySensitive(_ value: String) {
        UIPasteboard.general.setItems(
            [["public.utf8-plain-text": value]],
            options: [.localOnly: true]
        )
        bannerMessage = "已复制：\(value)"
        NishiHaptics.notify(.success)
    }

    private func openExternal(_ destination: PickupDestination) {
        guard !openingExternal else { return }
        openingExternal = true
        NishiHaptics.selection()
        Task { @MainActor in
            defer { openingExternal = false }
            let result = await PickupLaunch.launch(
                destination,
                canOpen: { UIApplication.shared.canOpenURL($0) },
                open: { await UIApplication.shared.open($0, options: [:]) }
            )
            switch result {
            case .app, .web:
                if let note = result.notice { bannerMessage = note }
            case .unavailable, .failed:
                launchFailure = result.notice
            }
        }
    }
}

// MARK: - Row & Sheet Subviews

private struct ExpressItemCard: View {
    let item: ExpressItem
    let isPickedTab: Bool
    let dark: Bool
    let onTap: @MainActor () -> Void
    let onCopyCode: @MainActor (String) -> Void
    let onTogglePicked: @MainActor () -> Void
    let onDelete: @MainActor () -> Void

    var body: some View {
        let accent = PickupBrand.color(for: item.platform, dark: dark)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                thumbnail(accent: accent)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text((item.trackingNo?.isEmpty == false) ? item.trackingNo! : "\(item.platform.label)包裹")
                            .font(.subheadline.monospaced().weight(.medium))
                            .foregroundStyle(NishiTheme.inkPrimary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Spacer(minLength: 4)
                        statusPill
                    }
                    if let summary = item.summary, !summary.isEmpty {
                        Text(summary)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                            .lineLimit(1)
                    }
                }
            }

            footerRow
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 16)
        .contentShape(Rectangle())
        .onTapGesture(perform: onTap)
        .contextMenu {
            if let code = item.pickupCode, !code.isEmpty, item.status == .waitPickup {
                Button("复制取件码", systemImage: "doc.on.doc") { onCopyCode(code) }
            }
            if let no = item.trackingNo, !no.isEmpty {
                Button("复制运单号", systemImage: "number") { onCopyCode(no) }
            }
            Button(isPickedTab ? "恢复待取件" : "标记已取出", systemImage: isPickedTab ? "arrow.uturn.backward" : "checkmark.circle") {
                onTogglePicked()
            }
            Button("删除包裹", systemImage: "trash", role: .destructive, action: onDelete)
        }
    }

    @ViewBuilder
    private func thumbnail(accent: Color) -> some View {
        if let raw = item.imageUrl, let url = URL(string: raw) {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().scaledToFill()
                default:
                    brandTile(accent: accent)
                }
            }
            .frame(width: 44, height: 44)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        } else {
            brandTile(accent: accent)
        }
    }

    private func brandTile(accent: Color) -> some View {
        Text(String(item.platform.label.prefix(1)))
            .font(.headline.weight(.bold))
            .foregroundStyle(accent)
            .frame(width: 44, height: 44)
            .background(accent.opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    private var statusPill: some View {
        let (label, tint): (String, Color) = {
            switch item.status {
            case .waitPickup: return ("待取件", NishiTheme.accentBlue)
            case .inTransit: return ("运输中", NishiTheme.signalOrange)
            case .picked: return ("已取出", NishiTheme.inkTertiary)
            case .timeout: return ("超时", NishiTheme.signalRed)
            case .unknown: return ("未知", NishiTheme.inkTertiary)
            }
        }()
        return NishiStatusPill(text: label, tint: tint)
    }

    private var footerRow: some View {
        let infoText = [
            item.arrivedAt.map { "入仓 \(PickupDateFormat.short($0))" },
            item.pickupCodeSource.map { "来自\($0.label)" },
        ].compactMap { $0 }.joined(separator: " · ")

        return HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                if let code = item.pickupCode, !code.isEmpty, item.status == .waitPickup {
                    Button {
                        onCopyCode(code)
                    } label: {
                        HStack(spacing: 4) {
                            Text(code)
                                .font(.title2.monospaced().weight(.bold))
                                .foregroundStyle(NishiTheme.accentBlue)
                            Image(systemName: "doc.on.doc")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.accentBlue.opacity(0.75))
                        }
                    }
                    .buttonStyle(.plain)
                }
                if !infoText.isEmpty {
                    Text(infoText)
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
            Spacer(minLength: 4)
            Button(action: onTogglePicked) {
                Label(isPickedTab ? "恢复" : "已取出", systemImage: isPickedTab ? "arrow.uturn.backward" : "checkmark.circle")
                    .font(.caption.weight(.semibold))
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        }
    }
}

private struct SmsPickupCard: View {
    let item: SmsPickup
    let picked: Bool
    let onCopy: @MainActor (String) -> Void
    let onTogglePicked: @MainActor () -> Void
    let onDelete: @MainActor () -> Void

    var body: some View {
        let title = !item.carrier.isEmpty ? item.carrier : (!item.station.isEmpty ? item.station : "本机取件")
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Text(String(title.prefix(1)))
                    .font(.headline.weight(.bold))
                    .foregroundStyle(NishiTheme.accentBlue)
                    .frame(width: 44, height: 44)
                    .background(NishiTheme.accentBlue.opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                        NishiStatusPill(
                            text: picked ? "已取出" : "待取件",
                            tint: picked ? NishiTheme.inkTertiary : NishiTheme.accentBlue
                        )
                    }
                    if !item.station.isEmpty && item.station != title {
                        Text(item.station)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
                Spacer()
                Button(role: .destructive, action: onDelete) {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                .buttonStyle(.plain)
            }

            if let no = item.trackingNo, !no.isEmpty {
                Button {
                    onCopy(no)
                } label: {
                    Text("运单号 \(no)")
                        .font(.caption.monospaced())
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                .buttonStyle(.plain)
            }

            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    if !picked {
                        Button {
                            onCopy(item.code)
                        } label: {
                            HStack(spacing: 4) {
                                Text(item.code)
                                    .font(.title2.monospaced().weight(.bold))
                                    .foregroundStyle(NishiTheme.accentBlue)
                                Image(systemName: "doc.on.doc")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.accentBlue.opacity(0.75))
                            }
                        }
                        .buttonStyle(.plain)
                    }
                    Text(PickupDateFormat.short(item.receivedAt))
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer()
                Button(action: onTogglePicked) {
                    Label(picked ? "恢复" : "已取出", systemImage: picked ? "arrow.uturn.backward" : "checkmark.circle")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 16)
    }
}

private struct ExpressDetailSheet: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dismiss) private var dismiss

    let item: ExpressItem
    let detail: ExpressDetail?
    let loading: Bool
    let error: String?
    let onCopy: @MainActor (String) -> Void
    let onRetry: @MainActor () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    header
                    extraMetadata
                    Divider()
                    bodyContent
                }
                .padding(20)
            }
            .navigationTitle("物流详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private var header: some View {
        let accent = PickupBrand.color(for: item.platform, dark: colorScheme == .dark)
        return HStack(spacing: 12) {
            Text(String(item.platform.label.prefix(1)))
                .font(.title3.weight(.bold))
                .foregroundStyle(accent)
                .frame(width: 48, height: 48)
                .background(accent.opacity(0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))

            VStack(alignment: .leading, spacing: 4) {
                Text(detail?.goodsName ?? item.summary ?? item.station)
                    .font(.headline)
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(2)
                if let no = item.trackingNo, !no.isEmpty {
                    Button {
                        onCopy(no)
                    } label: {
                        Label(no, systemImage: "doc.on.doc")
                            .font(.caption.monospaced())
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            Spacer()
            if let statusDesc = detail?.statusDesc, !statusDesc.isEmpty {
                NishiStatusPill(text: statusDesc, tint: accent)
            }
        }
    }

    @ViewBuilder
    private var extraMetadata: some View {
        let parts = [
            detail?.courier.flatMap { $0.isEmpty ? nil : "快递 \($0)" },
            detail?.fromTo,
            detail?.sender.map { "寄 \($0)" },
            detail?.receiver.map { "收 \($0)" },
        ].compactMap { $0 }
        if !parts.isEmpty {
            Text(parts.joined(separator: "  ·  "))
                .font(.caption)
                .foregroundStyle(NishiTheme.inkSecondary)
        }
    }

    @ViewBuilder
    private var bodyContent: some View {
        if loading {
            VStack(spacing: 14) {
                ForEach(0..<4, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(NishiTheme.secondarySurface)
                        .frame(height: 18)
                }
            }
        } else if let detail {
            if detail.tracks.isEmpty {
                Text("暂无物流轨迹")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 20)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(detail.tracks.enumerated()), id: \.offset) { index, point in
                        HStack(alignment: .top, spacing: 12) {
                            VStack(spacing: 0) {
                                Circle()
                                    .fill(index == 0 ? NishiTheme.accentBlue : NishiTheme.hairline)
                                    .frame(width: 10, height: 10)
                                    .padding(.top, 4)
                                if index < detail.tracks.count - 1 {
                                    Rectangle()
                                        .fill(NishiTheme.hairline)
                                        .frame(width: 2)
                                        .frame(minHeight: 36)
                                }
                            }
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text((point.opName?.isEmpty == false) ? point.opName! : "物流更新")
                                        .font(.subheadline.weight(index == 0 ? .semibold : .regular))
                                        .foregroundStyle(index == 0 ? NishiTheme.inkPrimary : NishiTheme.inkSecondary)
                                    Spacer()
                                    if let time = point.opTime, !time.isEmpty {
                                        Text(time)
                                            .font(.caption2)
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                }
                                if let desc = point.description, !desc.isEmpty {
                                    Text(desc)
                                        .font(.caption)
                                        .foregroundStyle(NishiTheme.inkSecondary)
                                }
                            }
                            .padding(.bottom, 12)
                        }
                    }
                }
            }
        } else {
            VStack(spacing: 12) {
                Text(error ?? "暂无物流详情")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                Button("重试", action: onRetry)
                    .buttonStyle(.bordered)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 20)
        }
    }
}

private struct PickupPasteNotificationSheet: View {
    @Environment(\.dismiss) private var dismiss

    let onAddParsed: @MainActor (SmsPickup) -> Void
    let onAddManual: @MainActor (String, String, String, String?) -> String

    @State private var mode = 0
    @State private var pastedText = ""
    @State private var manualCode = ""
    @State private var manualStation = ""
    @State private var manualCarrier = ""
    @State private var manualTracking = ""
    @State private var feedback: String?

    private var extracted: SmsPickup? {
        SmsCodeExtractor.extract(body: pastedText)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("添加方式", selection: $mode) {
                        Text("粘贴取件通知").tag(0)
                        Text("手动输入").tag(1)
                    }
                    .pickerStyle(.segmented)
                }

                if let feedback {
                    Section {
                        Text(feedback)
                            .font(.footnote)
                            .foregroundStyle(NishiTheme.signalRed)
                    }
                }

                if mode == 0 {
                    Section("取件短信或通知文案") {
                        Button {
                            if let clip = UIPasteboard.general.string, !clip.isEmpty {
                                pastedText = clip
                                feedback = nil
                            } else {
                                feedback = "剪贴板为空"
                            }
                        } label: {
                            Label("读取剪贴板", systemImage: "doc.on.clipboard")
                        }
                        .accessibilityIdentifier("pickup.paste.clipboard")

                        TextEditor(text: $pastedText)
                            .frame(minHeight: 100)
                    }

                    if let extracted {
                        Section("识别结果预览") {
                            LabeledContent("取件码") {
                                Text(extracted.code)
                                    .font(.headline.monospaced().weight(.bold))
                                    .foregroundStyle(NishiTheme.accentBlue)
                            }
                            if !extracted.station.isEmpty {
                                LabeledContent("驿站", value: extracted.station)
                            }
                            if !extracted.carrier.isEmpty {
                                LabeledContent("快递", value: extracted.carrier)
                            }
                            if let no = extracted.trackingNo {
                                LabeledContent("运单号", value: no)
                            }
                            Button("加入本机待取件") {
                                onAddParsed(extracted)
                                dismiss()
                            }
                            .fontWeight(.semibold)
                            .accessibilityIdentifier("pickup.paste.confirm")
                        }
                    } else if !pastedText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Section {
                            Text("未识别出完整取件码，可切换到「手动输入」直接添加。")
                                .font(.footnote)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                    }
                } else {
                    Section("手动录入") {
                        TextField("取件码（例如 3-2-1048）", text: $manualCode)
                        TextField("驿站名称（可选）", text: $manualStation)
                        TextField("快递公司（可选）", text: $manualCarrier)
                        TextField("运单号（可选）", text: $manualTracking)
                    }
                    Section {
                        Button("加入本机待取件") {
                            let result = onAddManual(manualCode, manualStation, manualCarrier, manualTracking)
                            if result.contains("已加入") || result.contains("已存在") {
                                dismiss()
                            } else {
                                feedback = result
                            }
                        }
                        .fontWeight(.semibold)
                        .disabled(manualCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                Section {
                    Text("仅在本机保留识别后的结构化取件码，最多保存 7 天，不保存短信原文，也不上传服务器。")
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
            .navigationTitle("粘贴取件通知")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct PickupOptionsSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var crossLookup: Bool
    let onOpenQuickLink: @MainActor (PickupDestination) -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("跨平台补查取件码", isOn: $crossLookup)
                } header: {
                    Text("包裹聚合")
                } footer: {
                    Text("开启后，待取件包裹缺少取件码时，会将运单号发给其他已登录的快递平台查询。")
                }

                Section("快捷打开官方应用") {
                    ForEach(PickupDestination.latest) { dest in
                        Button {
                            dismiss()
                            onOpenQuickLink(dest)
                        } label: {
                            HStack {
                                Label(dest.title, systemImage: dest.systemImage)
                                Spacer()
                                Image(systemName: "arrow.up.forward")
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                        }
                    }
                }
            }
            .navigationTitle("识别与查件设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

@MainActor
private enum PickupDateFormat {
    private static let formatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "zh_CN")
        f.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        f.dateFormat = "MM-dd HH:mm"
        return f
    }()

    static func short(_ ms: Int64) -> String {
        formatter.string(from: Date(timeIntervalSince1970: TimeInterval(ms) / 1000.0))
    }
}
