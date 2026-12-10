import NishiCore
import SwiftUI

struct PocketStaffScanView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var events: [PocketActivity] = []
    @State private var scanned: PocketQrCode?
    @State private var signOut = false
    @State private var chosen: Int64?
    @State private var status = "扫同学的 PU 口袋二维码，签到员可以帮对方签到或签退。"
    @State private var lastUid = ""
    @State private var showScanner = false
    @State private var busy = false

    var body: some View {
        List {
            Section {
                Text(status)
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                Button(scanned == nil ? "开始扫码" : "再扫一次") {
                    NishiHaptics.selection()
                    showScanner = true
                }
                .disabled(busy)
            }
            if let code = scanned {
                Section("识别结果") {
                    Text(code.raw)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    if code.kind == "user" {
                        Text("\(code.name.isEmpty ? "同学" : code.name) · UID \(code.uid)")
                            .foregroundStyle(NishiTheme.inkPrimary)
                        if events.isEmpty {
                            Text("当前账号没有可代签的活动。")
                                .font(.subheadline)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        } else {
                            Picker("活动", selection: $chosen) {
                                ForEach(events) { event in
                                    Text(event.name).tag(Optional(event.id))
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
                    if code.kind == "activity", let id = code.activityId {
                        NavigationLink("打开活动", value: PocketRoute.detail(id))
                    }
                    if code.kind == "url" {
                        NavigationLink("打开网页", value: PocketRoute.web("网页", code.url))
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(NishiTheme.canvasBackground)
        .navigationTitle("扫码签到")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showScanner) {
            DeviceQrScanSheet(
                deniedMessage: "需要相机权限才能扫描 PU 口袋二维码",
                unavailableMessage: "这台设备无法打开相机",
                onCode: { raw in
                    scanned = pocketParseQr(raw)
                    status = "已识别"
                },
                onFailure: { text in
                    status = text
                }
            )
        }
        .task {
            events = (try? await env.pocketService.canSign()) ?? []
            if chosen == nil { chosen = events.first?.id }
        }
    }

    private func submit(_ code: PocketQrCode) async {
        guard let id = chosen else { return }
        let now = Int64(Date().timeIntervalSince1970)
        if !pocketQrFresh(timestamp: code.timestamp, nowSeconds: now, limitSeconds: 30) {
            status = "二维码已超过 30 秒，请让同学刷新后再扫"
            return
        }
        if lastUid == code.uid {
            status = "这位同学刚刚已经处理过"
            return
        }
        busy = true
        defer { busy = false }
        do {
            status = try await env.pocketService.scanSign(activityId: id, mid: code.uid, signOut: signOut)
            lastUid = code.uid
            NishiHaptics.notify(.success)
        } catch {
            status = error.localizedDescription
            NishiHaptics.notify(.error)
        }
    }
}
