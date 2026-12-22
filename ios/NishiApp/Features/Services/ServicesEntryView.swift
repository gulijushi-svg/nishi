// CURSOR-OWNED: campus services hub for electricity, drinking water, laundry, and express pickup.
import NishiCore
import SwiftUI

public struct ServicesEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var waterDevices: [WaterDevice] = []
    @State private var washDevices: [WashDevice] = []
    @State private var washBalance: String?
    @State private var washSummaryRequest = UUID()
    @State private var isRefreshing = false
    @State private var statusMessage: String?

    public init() {}

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    electricityCard
                    waterCard
                    washCard
                    pickupCard
                    if let statusMessage {
                        NishiBanner(text: statusMessage, tint: NishiTheme.inkSecondary)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(NishiTheme.canvasBackground)
            .refreshable {
                await refreshSummaries()
            }
            .navigationTitle("校园服务")
            .toolbar {
                if env.isDemoMode {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Text("演示")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(NishiTheme.signalIndigo)
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        Task { await refreshSummaries() }
                    } label: {
                        if isRefreshing {
                            ProgressView()
                        } else {
                            Image(systemName: "arrow.clockwise")
                        }
                    }
                    .accessibilityLabel("刷新校园服务")
                }
            }
            .task(id: env.sessionEpoch) {
                await refreshSummaries()
            }
            .onChange(of: env.washScope) { previous, current in
                washDevices = []
                washBalance = nil
                if statusMessage?.hasPrefix("洗衣：") == true { statusMessage = nil }
                if previous.appEpoch == current.appEpoch {
                    Task { await refreshWash() }
                }
            }
        }
    }

    private var electricityCard: some View {
        let room = env.electricitySnapshot?.rooms.first
        return NavigationLink {
            ElectricityBindView()
        } label: {
            ServiceHubCard(
                systemName: "bolt.fill",
                tint: NishiTheme.signalOrange,
                title: "宿舍电费",
                subtitle: room == nil ? "搜索楼栋并绑定房间" : "宿舍余电",
                primary: room.map { campusServiceRoomTitle($0.roomName) } ?? "尚未绑定宿舍",
                value: room.map { "\(NishiFormat.score($0.remainingKwh)) 度" },
                capsule: room == nil ? "去绑定" : (room?.isPoweredOn == true ? "供电" : "断电"),
                capsuleTint: room == nil ? NishiTheme.inkTertiary : (room?.isPoweredOn == true ? NishiTheme.signalGreen : NishiTheme.signalRed)
            )
        }
        .buttonStyle(.plain)
    }

    private var waterCard: some View {
        let device = waterDevices.first
        return NavigationLink {
            WaterControlView()
        } label: {
            ServiceHubCard(
                systemName: "drop.fill",
                tint: NishiTheme.signalTeal,
                title: "校园饮水",
                subtitle: device == nil ? "短信登录后绑定饮水机" : "常用饮水设备",
                primary: device?.name ?? "尚未绑定饮水机",
                value: nil,
                capsule: device == nil ? "去绑定" : "可用",
                capsuleTint: device == nil ? NishiTheme.inkTertiary : NishiTheme.signalGreen
            )
        }
        .buttonStyle(.plain)
    }

    private var washCard: some View {
        let device = washDevices.first
        let capsule: String
        let capsuleTint: Color
        if let device {
            capsule = device.isIdle ? "空闲" : "使用中"
            capsuleTint = device.isIdle ? NishiTheme.signalGreen : NishiTheme.signalOrange
        } else {
            capsule = "去登录"
            capsuleTint = NishiTheme.signalIndigo
        }
        return NavigationLink {
            WashServiceView()
        } label: {
            ServiceHubCard(
                systemName: "washer.fill",
                tint: NishiTheme.accentBlue,
                title: "校园洗衣",
                subtitle: washSubtitle(hasDevice: device != nil),
                primary: device?.goodsName ?? "尚未登录洗衣账户",
                value: nil,
                capsule: capsule,
                capsuleTint: capsuleTint
            )
        }
        .buttonStyle(.plain)
    }

    private var pickupCard: some View {
        let graph = env.pickupGraph
        let connected = pickupPlatformOrder.filter { graph.session.credential(for: $0) != nil }
        let localWaitCount = graph.localStore.messages().filter { !graph.localStore.pickedIds().contains($0.id) }.count
        let cachedWaitCount = graph.localStore.loadCachedPackages().filter { $0.status == .waitPickup }.count
        let pendingCount = env.isDemoMode ? 3 : (cachedWaitCount + localWaitCount)

        let subtitle: String
        if connected.isEmpty {
            subtitle = "顺丰、淘宝/菜鸟、拼多多"
        } else {
            subtitle = "已连 " + connected.map(\.label).joined(separator: "、")
        }
        let primary: String
        if pendingCount > 0 {
            primary = "当前有 \(pendingCount) 件待取包裹"
        } else if !connected.isEmpty {
            primary = "包裹查询与原生身份码"
        } else {
            primary = "取件码和快递列表"
        }

        return NavigationLink {
            PickupServiceView()
        } label: {
            ServiceHubCard(
                systemName: "shippingbox.fill",
                tint: NishiTheme.signalIndigo,
                title: "快递取件",
                subtitle: subtitle,
                primary: primary,
                value: nil,
                capsule: pendingCount > 0 ? "\(pendingCount) 待取" : "去取件",
                capsuleTint: pendingCount > 0 ? NishiTheme.accentBlue : NishiTheme.signalIndigo
            )
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("services.pickup")
    }

    private func washSubtitle(hasDevice: Bool) -> String {
        if let washBalance, !washBalance.isEmpty {
            return "余额 \(washBalance) 元"
        }
        return hasDevice ? "最近使用的洗衣机" : "短信登录后扫码洗衣"
    }

    private func refreshSummaries() async {
        isRefreshing = true
        defer { isRefreshing = false }
        await refreshElectricity()
        await refreshWater()
        await refreshWash()
    }

    private func refreshElectricity() async {
        let epoch = env.sessionEpoch
        let stored = env.keychain.loadString(forKey: KeychainKey.electricityAccount) ?? ""
        let account = stored.isEmpty ? (env.schedule?.student.studentId ?? "") : stored
        let normalized = ElectricityAccount.normalize(account)
        let watched = env.isDemoMode ? [] : WatchedElectricityStore.all()
        guard !normalized.isEmpty || !watched.isEmpty else { return }
        guard let merged = await ElectricityRoomRefresh.merged(
            service: env.electricityService,
            account: normalized,
            previous: env.electricitySnapshot?.rooms ?? [],
            watched: watched,
            queryServer: !normalized.isEmpty,
            stillCurrent: { epoch == env.sessionEpoch && !Task.isCancelled }
        ) else { return }
        NishiFeatureStore.saveElectricity(
            env,
            ElectricitySnapshot(rooms: merged.rooms, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
        )
        if !env.isDemoMode, !normalized.isEmpty, let warning = NishiKeychainWrite.save(env, normalized, forKey: KeychainKey.electricityAccount) {
            statusMessage = warning
        } else if merged.server == nil, let text = merged.serverError, merged.rooms.isEmpty {
            statusMessage = text
        }
    }

    private func refreshWater() async {
        let epoch = env.sessionEpoch
        do {
            let token: String
            if env.isDemoMode {
                token = try await env.waterService.login(phone: "13800001234", code: "000000")
            } else if let saved = env.keychain.loadString(forKey: KeychainKey.waterToken), !saved.isEmpty {
                token = saved
            } else {
                waterDevices = []
                return
            }
            let devices = try await env.waterService.fetchDevices(token: token)
            guard epoch == env.sessionEpoch else { return }
            waterDevices = devices
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error), !env.isDemoMode {
                env.keychain.delete(forKey: KeychainKey.waterToken)
                waterDevices = []
            }
            if waterDevices.isEmpty {
                statusMessage = "饮水：\(error.localizedDescription)"
            }
        }
    }

    private func refreshWash() async {
        guard !Task.isCancelled else { return }
        let scope = env.washScope
        let request = UUID()
        washSummaryRequest = request
        func active() -> Bool {
            scope == env.washScope && request == washSummaryRequest && !Task.isCancelled
        }
        do {
            let token: String
            if env.isDemoMode {
                token = try await env.washService.login(phone: "13800001234", code: "000000")
                guard active() else { return }
            } else if let saved = env.keychain.loadString(forKey: KeychainKey.washToken), !saved.isEmpty {
                token = saved
            } else {
                washDevices = []
                washBalance = nil
                return
            }
            let info: WashUserInfo?
            do {
                info = try await env.washService.validateSession(token: token)
            } catch {
                // A transient balance error need not hide devices. An expired
                // session, however, must not issue a second authenticated request.
                if nishiIsCancellation(error) || nishiIsSessionExpired(error) { throw error }
                info = nil
            }
            guard active() else { return }
            washBalance = info?.balance
            let devices = try await env.washService.latestUsed(token: token)
            guard active() else { return }
            washDevices = devices
        } catch {
            guard active(), !nishiIsCancellation(error) else { return }
            if nishiIsSessionExpired(error), !env.isDemoMode {
                env.keychain.delete(forKey: KeychainKey.washToken)
                env.advanceWashSession()
                washDevices = []
                washBalance = nil
            }
            if washDevices.isEmpty {
                statusMessage = "洗衣：\(error.localizedDescription)"
            }
        }
    }
}

private struct ServiceHubCard: View {
    let systemName: String
    let tint: Color
    let title: String
    let subtitle: String
    let primary: String
    let value: String?
    let capsule: String
    let capsuleTint: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                NishiIconBadge(systemName: systemName, tint: tint, size: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .lineLimit(1)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
                    .padding(.top, 4)
            }
            Divider().opacity(0.35)
            HStack(alignment: .center, spacing: 8) {
                Text(primary)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkPrimary)
                    .lineLimit(1)
                Spacer(minLength: 8)
                if let value {
                    Text(value)
                        .font(.headline.weight(.bold))
                        .monospacedDigit()
                        .foregroundStyle(tint)
                        .lineLimit(1)
                }
                NishiStatusPill(text: capsule, tint: capsuleTint)
            }
            .frame(height: 36)
        }
        .padding(18)
        .frame(maxWidth: .infinity, minHeight: 124, alignment: .topLeading)
        .nishiCard(cornerRadius: 20)
    }
}

fileprivate func campusServiceRoomTitle(_ raw: String) -> String {
    var parts = raw
        .split(separator: "_", omittingEmptySubsequences: true)
        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty }
    guard !parts.isEmpty else { return raw }
    if var last = parts.last, last.hasSuffix("房间") {
        last = String(last.dropLast(2)).trimmingCharacters(in: .whitespacesAndNewlines)
        if last.isEmpty {
            parts.removeLast()
        } else {
            parts[parts.count - 1] = last
        }
    }
    return parts.joined(separator: " · ")
}
