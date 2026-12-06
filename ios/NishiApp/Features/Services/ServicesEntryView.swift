// CURSOR-OWNED: campus services hub for electricity, drinking water, and laundry.
import NishiCore
import SwiftUI

public struct ServicesEntryView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var waterDevices: [WaterDevice] = []
    @State private var washDevices: [WashDevice] = []
    @State private var washBalance: String?
    @State private var isRefreshing = false
    @State private var statusMessage: String?

    public init() {}

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if env.isDemoMode {
                        HStack {
                            Spacer()
                            NishiStatusPill(text: "离线演示", tint: NishiTheme.signalIndigo)
                        }
                    }
                    electricityCard
                    waterCard
                    washCard
                    if let statusMessage {
                        NishiBanner(text: statusMessage, tint: NishiTheme.inkSecondary)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(NishiTheme.canvasBackground)
            .navigationTitle("校园服务")
            .toolbar {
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
        }
    }

    private var electricityCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                NishiIconBadge(systemName: "bolt.fill", tint: NishiTheme.signalOrange)
                VStack(alignment: .leading, spacing: 2) {
                    Text("宿舍电费")
                        .font(.headline)
                    Text(electricitySubtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer()
            }

            if let rooms = env.electricitySnapshot?.rooms, !rooms.isEmpty {
                ForEach(rooms) { room in
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(room.roomName)
                                .font(.body.weight(.semibold))
                            Text(room.isPoweredOn ? "供电正常 · 已用 \(NishiFormat.score(room.usedKwh)) 度" : "已断电")
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 4) {
                            Text("\(NishiFormat.score(room.remainingKwh)) 度")
                                .font(.title3.weight(.bold))
                                .monospacedDigit()
                                .foregroundStyle(electricityTint(room))
                            NishiStatusPill(text: room.isPoweredOn ? "供电" : "断电", tint: room.isPoweredOn ? NishiTheme.signalGreen : NishiTheme.signalRed)
                        }
                    }
                }
                if let fetched = env.electricitySnapshot?.fetchedAt, fetched > 0 {
                    Text("更新于 \(NishiFormat.dateTime(millis: fetched))")
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
            } else {
                Text("还没有绑定宿舍。搜索楼栋后可以选择房间。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }

            NavigationLink {
                ElectricityBindView()
            } label: {
                Text(env.electricitySnapshot?.rooms.isEmpty == false ? "楼栋搜索与重新绑定" : "绑定宿舍电费")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(NishiTheme.signalOrange)
        }
        .padding(16)
        .nishiCard()
    }

    private var waterCard: some View {
        NavigationLink {
            WaterControlView()
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    NishiIconBadge(systemName: "drop.fill", tint: NishiTheme.signalTeal)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("校园饮水")
                            .font(.headline)
                            .foregroundStyle(NishiTheme.inkPrimary)
                        Text(waterSubtitle)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                ForEach(waterDevices.prefix(2)) { device in
                    Text(device.name)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            .padding(16)
            .nishiCard()
        }
        .buttonStyle(.plain)
    }

    private var washCard: some View {
        NavigationLink {
            WashServiceView()
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    NishiIconBadge(systemName: "washer.fill", tint: NishiTheme.accentBlue)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("校园洗衣")
                            .font(.headline)
                            .foregroundStyle(NishiTheme.inkPrimary)
                        Text(washSubtitle)
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkTertiary)
                }
                ForEach(washDevices.prefix(3)) { device in
                    HStack {
                        Text(device.goodsName ?? "洗衣设备")
                            .lineLimit(1)
                        Spacer()
                        NishiStatusPill(
                            text: device.isIdle ? "空闲" : "使用中",
                            tint: device.isIdle ? NishiTheme.signalGreen : NishiTheme.signalOrange
                        )
                    }
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
                }
            }
            .padding(16)
            .nishiCard()
        }
        .buttonStyle(.plain)
    }

    private var electricitySubtitle: String {
        let count = env.electricitySnapshot?.rooms.count ?? 0
        if count == 0 { return "查询余电、搜索楼栋并绑定房间" }
        return "\(count) 间宿舍"
    }

    private var waterSubtitle: String {
        if waterDevices.isEmpty {
            return "图形验证码 + 短信登录，绑定后可启动取水"
        }
        return "\(waterDevices.count) 台常用设备"
    }

    private var washSubtitle: String {
        if washDevices.isEmpty {
            return washBalance.map { "余额 \($0) 元 · 查看设备、套餐和订单" } ?? "短信登录后查看设备、套餐和订单"
        }
        let idle = washDevices.filter(\.isIdle).count
        let balance = washBalance.map { " · 余额 \($0) 元" } ?? ""
        return "\(washDevices.count) 台设备 · \(idle) 台空闲\(balance)"
    }

    private func electricityTint(_ room: ElectricityRoom) -> Color {
        if !room.isPoweredOn || room.remainingKwh < 10 { return NishiTheme.signalRed }
        if room.remainingKwh < 30 { return NishiTheme.signalOrange }
        return NishiTheme.signalGreen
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
        let epoch = env.sessionEpoch
        do {
            let token: String
            if env.isDemoMode {
                token = try await env.washService.login(phone: "13800001234", code: "000000")
            } else if let saved = env.keychain.loadString(forKey: KeychainKey.washToken), !saved.isEmpty {
                token = saved
            } else {
                washDevices = []
                return
            }
            if let user = try? await env.washService.validateSession(token: token) {
                guard epoch == env.sessionEpoch else { return }
                washBalance = user.balance
            }
            let devices = try await env.washService.latestUsed(token: token)
            guard epoch == env.sessionEpoch else { return }
            washDevices = devices
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error), !env.isDemoMode {
                env.keychain.delete(forKey: KeychainKey.washToken)
                washDevices = []
                washBalance = nil
            }
            if washDevices.isEmpty {
                statusMessage = "洗衣：\(error.localizedDescription)"
            }
        }
    }
}
