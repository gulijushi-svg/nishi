import NishiCore
import SwiftUI

struct PocketStaffScanView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.openURL) private var openURL
    @State private var events: [PocketActivity] = []
    @State private var scanned: PocketQrCode?
    @State private var signOut = false
    @State private var chosen: Int64?
    @State private var status = "扫同学的 PU 口袋二维码，签到员可以帮对方签到或签退。"
    @State private var statusIsError = false
    @State private var loadError: String?
    @State private var loadingEvents = false
    @State private var lastSignedKey = ""
    @State private var showScanner = false
    @State private var busy = false

    var body: some View {
        List {
            Section {
                Text(status)
                    .font(.subheadline)
                    .foregroundStyle(statusIsError ? NishiTheme.signalRed : NishiTheme.inkSecondary)
                Button(scanned == nil ? "开始扫码" : "再扫一次") {
                    NishiHaptics.selection()
                    showScanner = true
                }
                .disabled(busy)
            }
            if let loadError {
                Section {
                    NishiBanner(text: loadError, tint: NishiTheme.signalRed)
                    Button("重新加载可代签活动") { Task { await loadEvents() } }
                        .disabled(loadingEvents)
                }
            }
            if let code = scanned {
                Section("识别结果") {
                    Text(code.raw)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    if code.kind == "user" {
                        Text("\(code.name.isEmpty ? "同学" : code.name) · UID \(code.uid)")
                            .foregroundStyle(NishiTheme.inkPrimary)
                        if loadingEvents {
                            ProgressView()
                        } else if events.isEmpty {
                            Text("当前账号没有可代签的活动。")
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        } else {
                            Picker("活动", selection: $chosen) {
                                ForEach(events) { event in
                                    Text(event.name).tag(event.id as Int64?)
                                }
                            }
                            Picker("环节", selection: $signOut) {
                                Text("签到").tag(false)
                                Text("签退").tag(true)
                            }
                            .pickerStyle(.segmented)
                            Button(signOut ? "确认签退" : "确认签到") {
                                Task { await submit(code) }
                            }
                            .disabled(busy || chosen == nil || code.uid.isEmpty)
                        }
                    }
                    if code.opensActivity, let id = code.activityId {
                        NavigationLink("打开活动", value: PocketRoute.detail(id))
                    }
                    if code.kind == "url" {
                        if PocketLinks.isTrustedWebUrl(code.url) {
                            NavigationLink("在应用内打开", value: PocketRoute.web("PU 口袋网页", code.url))
                        } else if let target = URL(string: code.url) {
                            Button("在 Safari 中打开") { openURL(target) }
                        }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("扫码签到")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Task { await loadEvents() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .disabled(loadingEvents)
                .accessibilityLabel("刷新可代签活动")
            }
        }
        .sheet(isPresented: $showScanner) {
            DeviceQrScanSheet(
                deniedMessage: "需要相机权限才能扫描 PU 口袋二维码",
                unavailableMessage: "这台设备无法打开相机",
                onCode: { raw in
                    scanned = pocketParseQr(raw)
                    status = "已识别二维码"
                    statusIsError = false
                },
                onFailure: { text in
                    status = text
                    statusIsError = true
                }
            )
        }
        .task { await loadEvents() }
    }

    private func loadEvents() async {
        loadingEvents = true
        defer { loadingEvents = false }
        do {
            events = pocketMergeUnique([], with: try await env.pocketService.canSign(), by: \.id)
            loadError = nil
            if chosen == nil || !events.contains(where: { $0.id == chosen }) {
                chosen = events.first?.id
            }
        } catch is CancellationError {
            return
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func submit(_ code: PocketQrCode) async {
        guard let id = chosen else { return }
        let now = Int64(Date().timeIntervalSince1970)
        if !pocketQrFresh(timestamp: code.timestamp, nowSeconds: now, limitSeconds: 30) {
            status = "二维码已超过 30 秒，请让同学刷新后再扫"
            statusIsError = true
            return
        }
        let signKey = "\(id):\(code.uid):\(signOut)"
        if lastSignedKey == signKey {
            status = "这位同学当前环节刚刚已经提交过"
            statusIsError = false
            return
        }
        busy = true
        defer { busy = false }
        do {
            status = try await env.pocketService.scanSign(activityId: id, mid: code.uid, signOut: signOut)
            statusIsError = false
            lastSignedKey = signKey
            NishiHaptics.notify(.success)
        } catch is CancellationError {
            return
        } catch {
            status = error.localizedDescription
            statusIsError = true
            NishiHaptics.notify(.error)
        }
    }
}
