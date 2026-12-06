// CURSOR-OWNED: drinking-water captcha, SMS login, device bind, and start.
import NishiCore
import SwiftUI
import UIKit

struct WaterControlView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var phone = ""
    @State private var graphCode = ""
    @State private var smsCode = ""
    @State private var captchaKey = ""
    @State private var captchaData: Data?
    @State private var token = ""
    @State private var devices: [WaterDevice] = []
    @State private var statuses: [String: WaterDeviceStatus] = [:]
    @State private var bindText = ""
    @State private var smsSeconds = 0
    @State private var startSeconds = 0
    @State private var isBusy = false
    @State private var message: String?
    @State private var messageIsError = false

    var body: some View {
        List {
            if let message {
                Section {
                    NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                }
            }
            if token.isEmpty {
                loginSection
            } else {
                deviceSection
                bindSection
                Section {
                    Button("退出饮水账号", role: .destructive) {
                        logout()
                    }
                }
            }
        }
        .navigationTitle("校园饮水")
        .navigationBarTitleDisplayMode(.inline)
        .task { await restore() }
    }

    private var loginSection: some View {
        Section("短信登录") {
            TextField("手机号", text: $phone)
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
            captchaRow
            TextField("图形验证码", text: $graphCode)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(smsSeconds > 0 ? "\(smsSeconds) 秒后可重发" : "获取短信验证码") {
                Task { await sendSMS() }
            }
            .disabled(!canSendSMS)
            TextField("短信验证码", text: $smsCode)
                .keyboardType(.numberPad)
            Button(isBusy ? "正在登录" : "登录") {
                Task { await login() }
            }
            .disabled(isBusy || !phoneOK || smsCode.isEmpty)
            if env.isDemoMode {
                Button("使用演示账号") {
                    phone = "13800001234"
                    graphCode = "0000"
                    smsCode = "000000"
                    Task { await login() }
                }
            }
        }
    }

    private var captchaRow: some View {
        Button {
            Task { await loadCaptcha() }
        } label: {
            HStack(spacing: 12) {
                captchaImage
                    .frame(width: 120, height: 44)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(captchaData == nil ? "获取图形验证码" : "看不清？点击刷新")
                        .font(.subheadline.weight(.medium))
                    Text(env.isDemoMode ? "演示模式可任意填写" : "验证码与这次刷新绑定")
                        .font(.caption2)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer()
            }
        }
        .buttonStyle(.plain)
        .disabled(!phoneOK || isBusy)
    }

    @ViewBuilder
    private var captchaImage: some View {
        if let captchaData, let image = UIImage(data: captchaData) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
        } else {
            Image(systemName: "photo")
                .foregroundStyle(NishiTheme.inkTertiary)
        }
    }

    private var deviceSection: some View {
        Section(devices.isEmpty ? "设备" : "常用设备 \(devices.count)") {
            if devices.isEmpty {
                Text("登录后还没有常用饮水机，可以在下面绑定设备编号。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            ForEach(devices) { device in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(device.name)
                                .font(.body.weight(.semibold))
                            Text(statusLine(device.id))
                                .font(.caption)
                                .foregroundStyle(NishiTheme.inkSecondary)
                        }
                        Spacer()
                        if env.settings.waterSelectedId == device.id {
                            NishiStatusPill(text: "默认", tint: NishiTheme.signalTeal)
                        }
                    }
                    HStack {
                        Button("刷新状态") {
                            Task { await refreshStatus(device) }
                        }
                        .buttonStyle(.bordered)
                        Button(startSeconds > 0 && env.settings.waterSelectedId == device.id ? "已发送 \(startSeconds)s" : "启动取水") {
                            Task { await start(device) }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(isBusy || !canStart(device))
                        Button("设为默认") {
                            NishiFeatureStore.updateSettings(env) { settings in
                                settings.waterSelectedId = device.id
                            }
                        }
                        .buttonStyle(.borderless)
                    }
                    .font(.caption)
                }
                .padding(.vertical, 4)
            }
        }
    }

    private var bindSection: some View {
        Section("扫码或编号绑定") {
            TextField("设备编号或二维码内容", text: $bindText)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(isBusy ? "正在绑定" : "绑定设备") {
                Task { await bindDevice() }
            }
            .disabled(isBusy || bindText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    private var phoneOK: Bool {
        phone.count == 11 && phone.hasPrefix("1") && phone.allSatisfy(\.isNumber)
    }

    private var canSendSMS: Bool {
        phoneOK && !captchaKey.isEmpty && !graphCode.trimmingCharacters(in: .whitespaces).isEmpty && smsSeconds == 0 && !isBusy
    }

    private func canStart(_ device: WaterDevice) -> Bool {
        guard startSeconds == 0 else { return false }
        guard let status = statuses[device.id] else { return true }
        return !status.offline && !status.disabled
    }

    private func statusLine(_ id: String) -> String {
        guard let status = statuses[id] else { return "尚未读取状态" }
        if status.offline { return "设备离线" }
        if status.disabled { return "设备已停用" }
        if status.available { return "可取水" }
        return "状态 \(status.gene)"
    }

    private func restore() async {
        if phone.isEmpty {
            phone = env.keychain.loadString(forKey: KeychainKey.waterPhone) ?? ""
        }
        if env.isDemoMode {
            if token.isEmpty {
                await loginDemo()
            }
            return
        }
        if token.isEmpty, let saved = env.keychain.loadString(forKey: KeychainKey.waterToken), !saved.isEmpty {
            token = saved
            await loadDevices()
        }
    }

    private func loginDemo() async {
        isBusy = true
        defer { isBusy = false }
        do {
            token = try await env.waterService.login(phone: "13800001234", code: "000000")
            await loadDevices()
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func loadCaptcha() async {
        guard phoneOK else {
            show("请输入 11 位手机号", error: true)
            return
        }
        isBusy = true
        defer { isBusy = false }
        let key = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(10))
        do {
            let data = try await env.waterService.fetchCaptcha(key: key)
            captchaKey = key
            captchaData = data.isEmpty ? nil : data
            graphCode = ""
            show(data.isEmpty ? "演示模式无需识别图形码，任意填写即可" : "图形验证码已刷新", error: false)
        } catch {
            captchaKey = ""
            captchaData = nil
            show(error.localizedDescription, error: true)
        }
    }

    private func sendSMS() async {
        guard canSendSMS else { return }
        isBusy = true
        do {
            try await env.waterService.sendSmsCode(phone: phone, captcha: graphCode.trimmingCharacters(in: .whitespacesAndNewlines), key: captchaKey)
        } catch {
            isBusy = false
            show(error.localizedDescription, error: true)
            return
        }
        isBusy = false
        show("短信已发送", error: false)
        await countdown(60) { smsSeconds = $0 }
    }

    private func login() async {
        guard phoneOK, !smsCode.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            let newToken = try await env.waterService.login(phone: phone, code: smsCode.trimmingCharacters(in: .whitespacesAndNewlines))
            token = newToken
            if !env.isDemoMode {
                try? env.keychain.saveString(newToken, forKey: KeychainKey.waterToken)
                try? env.keychain.saveString(phone, forKey: KeychainKey.waterPhone)
            }
            show("饮水账号已登录", error: false)
            await loadDevices()
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func loadDevices() async {
        guard !token.isEmpty else { return }
        do {
            devices = try await env.waterService.fetchDevices(token: token)
            for device in devices {
                statuses[device.id] = try? await env.waterService.deviceStatus(token: token, id: device.id)
            }
            if env.settings.waterSelectedId.isEmpty, let first = devices.first {
                NishiFeatureStore.updateSettings(env) { settings in
                    settings.waterSelectedId = first.id
                }
            }
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func refreshStatus(_ device: WaterDevice) async {
        do {
            statuses[device.id] = try await env.waterService.deviceStatus(token: token, id: device.id)
            show("已更新「\(device.name)」的状态", error: false)
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func start(_ device: WaterDevice) async {
        guard canStart(device) else {
            show(statusLine(device.id), error: true)
            return
        }
        isBusy = true
        do {
            try await startDevice(id: device.id, payType: 91)
        } catch {
            isBusy = false
            show(error.localizedDescription, error: true)
            return
        }
        NishiFeatureStore.updateSettings(env) { settings in
            settings.waterSelectedId = device.id
        }
        isBusy = false
        show("设备已启动，请在饮水机上选择水温并接水", error: false)
        await countdown(10) { startSeconds = $0 }
        statuses[device.id] = try? await env.waterService.deviceStatus(token: token, id: device.id)
    }

    private func startDevice(id: String, payType: Int) async throws {
        do {
            try await env.waterService.startDevice(token: token, id: id, payType: payType)
        } catch {
            let text = error.localizedDescription
            guard payType == 91, text.contains("支付") || text.contains("免密") else { throw error }
            try await env.waterService.startDevice(token: token, id: id, payType: 21)
        }
    }

    private func bindDevice() async {
        let raw = bindText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await env.waterService.bindDevice(token: token, rawId: raw)
            bindText = ""
            show("设备已绑定", error: false)
            await loadDevices()
        } catch {
            show(error.localizedDescription, error: true)
        }
    }

    private func logout() {
        token = ""
        devices = []
        statuses = [:]
        captchaKey = ""
        captchaData = nil
        smsCode = ""
        graphCode = ""
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.waterToken)
        }
        show("已退出饮水账号", error: false)
    }

    private func countdown(_ seconds: Int, apply: @escaping (Int) -> Void) async {
        apply(seconds)
        for remaining in stride(from: seconds - 1, through: 0, by: -1) {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            if Task.isCancelled { return }
            apply(remaining)
        }
    }

    private func show(_ text: String, error: Bool) {
        message = text
        messageIsError = error
    }
}
