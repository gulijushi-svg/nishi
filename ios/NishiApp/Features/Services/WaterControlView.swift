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
    @State private var smsPhone = ""
    @State private var token = ""
    @State private var devices: [WaterDevice] = []
    @State private var statuses: [String: WaterDeviceStatus] = [:]
    @State private var bindText = ""
    @State private var smsSeconds = 0
    @State private var startSeconds = 0
    @State private var isBusy = false
    @State private var message: String?
    @State private var messageIsError = false
    @State private var messageToken = 0
    @State private var showScanner = false
    @State private var showManual = false

    private var selectedDevice: WaterDevice? {
        if let match = devices.first(where: { $0.id == env.settings.waterSelectedId }) {
            return match
        }
        return devices.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let message {
                    Button {
                        self.message = nil
                    } label: {
                        NishiBanner(text: message, tint: messageIsError ? NishiTheme.signalRed : NishiTheme.signalGreen)
                    }
                    .buttonStyle(.plain)
                }
                if token.isEmpty {
                    loginCard
                } else {
                    heroCard
                    actionRows
                    if devices.count > 1 {
                        devicePicker
                    }
                    Button("退出饮水账号", role: .destructive) { logout() }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 4)
                }
            }
            .padding(16)
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("喝水")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: phone) { _, _ in
            captchaKey = ""
            captchaData = nil
            graphCode = ""
            smsCode = ""
            smsPhone = ""
        }
        .sheet(isPresented: $showScanner) {
            DeviceQrScanSheet(
                onCode: { code in
                    bindText = code
                    Task { await bindDevice() }
                },
                onFailure: { text in show(text, error: true) }
            )
        }
        .sheet(isPresented: $showManual) {
            WaterManualSheet(text: $bindText, isBusy: isBusy) {
                Task { await bindDevice() }
            }
        }
        .task { await restore() }
        .task { await restoreCooldown() }
    }

    private var loginCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text("登录喝水账户")
                    .font(.title2.weight(.bold))
                Text("首次使用完成登录，之后即可直接接水")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
            serviceField("手机号", text: $phone, keyboard: .phonePad, content: .telephoneNumber)
            HStack(alignment: .center, spacing: 10) {
                serviceField("图形验证码", text: $graphCode, capitalization: .never)
                Button {
                    Task { await loadCaptcha() }
                } label: {
                    captchaImage
                        .frame(width: 112, height: 52)
                        .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(!phoneOK || isBusy)
                .accessibilityLabel(captchaData == nil ? "获取图形验证码" : "刷新图形验证码")
            }
            HStack(alignment: .center, spacing: 10) {
                serviceField("短信验证码", text: $smsCode, keyboard: .numberPad)
                Button(smsSeconds > 0 ? "\(smsSeconds)s 后重发" : "发送验证码") {
                    Task { await sendSMS() }
                }
                .font(.subheadline.weight(.semibold))
                .frame(width: 112)
                .disabled(!canSendSMS)
            }
            Button(isBusy ? "正在登录" : "登录喝水账户") {
                Task { await login() }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .frame(maxWidth: .infinity)
            .disabled(isBusy || !phoneOK || smsCode.isEmpty)
            if env.isDemoMode {
                Button("使用演示账号") {
                    Task { await loginDemo() }
                }
                .frame(maxWidth: .infinity)
            }
            Text(env.isDemoMode ? "演示模式可任意填写图形码" : "登录信息加密保存在本机")
                .font(.caption)
                .foregroundStyle(NishiTheme.inkTertiary)
        }
        .padding(20)
        .nishiCard(cornerRadius: 22)
    }

    @ViewBuilder
    private var captchaImage: some View {
        if let captchaData, let image = UIImage(data: captchaData) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
        } else {
            Text(phoneOK ? "获取图形码" : "先填手机号")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(NishiTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 6)
        }
    }

    private var heroCard: some View {
        let device = selectedDevice
        return VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top, spacing: 14) {
                NishiIconBadge(systemName: "drop.fill", tint: Color(uiColor: .systemBlue), size: 64)
                VStack(alignment: .leading, spacing: 6) {
                    Text("校园饮水机")
                        .font(.subheadline)
                        .foregroundStyle(NishiTheme.inkSecondary)
                    Text(device?.name ?? "添加饮水设备")
                        .font(.title2.weight(.bold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                    if let device {
                        Text(statusLine(device.id))
                            .font(.subheadline)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }
            }
            if let device {
                HStack(spacing: 10) {
                    Button {
                        Task { await start(device) }
                    } label: {
                        Label(
                            startSeconds > 0 ? "已发送启动指令 \(startSeconds)s" : "启动饮水设备",
                            systemImage: "power"
                        )
                        .font(.body.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(isBusy || !canStart(device))
                    Button {
                        Task { await refreshStatus(device) }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                            .font(.body.weight(.semibold))
                            .frame(width: 52, height: 48)
                    }
                    .buttonStyle(.bordered)
                    .disabled(isBusy)
                    .accessibilityLabel("刷新饮水设备")
                }
                Text("启动后，在设备上选择水温并接水")
                    .font(.footnote)
                    .foregroundStyle(NishiTheme.inkSecondary)
            } else {
                Text("扫描机身二维码，或输入设备编号")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 24)
    }

    private var actionRows: some View {
        VStack(spacing: 10) {
            serviceAction(icon: "qrcode.viewfinder", title: "扫码绑定", subtitle: "扫描饮水机二维码") {
                showScanner = true
            }
            serviceAction(icon: "pencil", title: "手动输入设备编号", subtitle: "输入设备编号或二维码内容") {
                showManual = true
            }
        }
    }

    private var devicePicker: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("我的设备")
                .font(.title3.weight(.bold))
            VStack(spacing: 0) {
                ForEach(devices) { device in
                    Button {
                        NishiFeatureStore.updateSettings(env) { settings in
                            settings.waterSelectedId = device.id
                        }
                    } label: {
                        HStack(spacing: 12) {
                            NishiIconBadge(systemName: "drop.fill", tint: Color(uiColor: .systemBlue), size: 36)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(device.name)
                                    .font(.body.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkPrimary)
                                Text(statusLine(device.id))
                                    .font(.caption)
                                    .foregroundStyle(NishiTheme.inkSecondary)
                            }
                            Spacer()
                            if selectedDevice?.id == device.id {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundStyle(Color(uiColor: .systemBlue))
                            }
                        }
                        .padding(14)
                    }
                    .buttonStyle(.plain)
                    if device.id != devices.last?.id {
                        Divider().padding(.leading, 62)
                    }
                }
            }
            .nishiCard(cornerRadius: 18)
        }
    }

    private func serviceField(
        _ title: String,
        text: Binding<String>,
        keyboard: UIKeyboardType = .default,
        content: UITextContentType? = nil,
        capitalization: TextInputAutocapitalization = .sentences
    ) -> some View {
        TextField(title, text: text)
            .keyboardType(keyboard)
            .textContentType(content)
            .textInputAutocapitalization(capitalization)
            .autocorrectionDisabled()
            .padding(.horizontal, 14)
            .padding(.vertical, 14)
            .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func serviceAction(icon: String, title: String, subtitle: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Color(uiColor: .systemBlue))
                    .frame(width: 28)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(NishiTheme.inkPrimary)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(NishiTheme.inkTertiary)
            }
            .padding(16)
            .nishiCard(cornerRadius: 18)
        }
        .buttonStyle(.plain)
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
        return "设备忙或状态未知，请刷新后再试"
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

    private func restoreCooldown() async {
        let left = WaterControlCooldown.remaining()
        guard left > 0 else { return }
        await countdown(left) { startSeconds = $0 }
    }

    private func loginDemo() async {
        let epoch = env.sessionEpoch
        phone = "13800001234"
        isBusy = true
        defer { isBusy = false }
        do {
            let newToken = try await env.waterService.login(phone: "13800001234", code: "000000")
            guard epoch == env.sessionEpoch else { return }
            token = newToken
            await loadDevices()
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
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
            if data.isEmpty {
                show("演示模式无需识别图形码，任意填写即可", error: false)
            }
        } catch {
            captchaKey = ""
            captchaData = nil
            show(error.localizedDescription, error: true)
        }
    }

    private func sendSMS() async {
        guard canSendSMS else { return }
        let epoch = env.sessionEpoch
        let target = phone
        let key = captchaKey
        let code = graphCode.trimmingCharacters(in: .whitespacesAndNewlines)
        isBusy = true
        do {
            try await env.waterService.sendSmsCode(phone: target, captcha: code, key: key)
        } catch {
            isBusy = false
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            show(error.localizedDescription, error: true)
            return
        }
        isBusy = false
        guard epoch == env.sessionEpoch, phone == target else {
            show("手机号已更改，请重新获取验证码", error: true)
            return
        }
        smsPhone = target
        show("短信已发送，请查收", error: false)
        await countdown(60) { smsSeconds = $0 }
    }

    private func login() async {
        guard phoneOK, !smsCode.isEmpty else { return }
        guard smsPhone == phone else {
            show("请先获取短信验证码", error: true)
            return
        }
        let epoch = env.sessionEpoch
        let target = phone
        isBusy = true
        defer { isBusy = false }
        do {
            let newToken = try await env.waterService.login(phone: target, code: smsCode.trimmingCharacters(in: .whitespacesAndNewlines))
            guard epoch == env.sessionEpoch, phone == target else { return }
            token = newToken
            var warning: String?
            if !env.isDemoMode {
                warning = NishiKeychainWrite.save(env, newToken, forKey: KeychainKey.waterToken)
                    ?? NishiKeychainWrite.save(env, target, forKey: KeychainKey.waterPhone)
            }
            if let warning {
                show(warning, error: true)
            } else {
                message = nil
            }
            await loadDevices()
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWaterSession() }
            show(error.localizedDescription, error: true)
        }
    }

    private func loadDevices() async {
        let epoch = env.sessionEpoch
        guard !token.isEmpty else { return }
        do {
            let fetched = try await env.waterService.fetchDevices(token: token)
            guard epoch == env.sessionEpoch else { return }
            var nextStatuses: [String: WaterDeviceStatus] = [:]
            for device in fetched {
                if let status = try? await env.waterService.deviceStatus(token: token, id: device.id) {
                    nextStatuses[device.id] = status
                }
                guard epoch == env.sessionEpoch else { return }
            }
            devices = fetched
            statuses = nextStatuses
            if env.settings.waterSelectedId.isEmpty, let first = fetched.first {
                NishiFeatureStore.updateSettings(env) { settings in
                    settings.waterSelectedId = first.id
                }
            }
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
            if nishiIsSessionExpired(error) { expireWaterSession() }
            show(error.localizedDescription, error: true)
        }
    }

    private func refreshStatus(_ device: WaterDevice) async {
        let epoch = env.sessionEpoch
        isBusy = true
        defer { isBusy = false }
        do {
            let status = try await env.waterService.deviceStatus(token: token, id: device.id)
            guard epoch == env.sessionEpoch else { return }
            statuses[device.id] = status
            show("已更新「\(device.name)」的状态", error: false)
        } catch {
            if epoch != env.sessionEpoch { return }
            show(error.localizedDescription, error: true)
        }
    }

    private func start(_ device: WaterDevice) async {
        guard !isBusy, !token.isEmpty, device.id == selectedDevice?.id else { return }
        let account = token
        let epoch = env.sessionEpoch
        if WaterControlCooldown.remaining() > 0 {
            show("刚发送过启动请求，请先确认设备状态", error: true)
            return
        }
        guard canStart(device) else {
            show(statusLine(device.id), error: true)
            return
        }
        isBusy = true
        do {
            let status = try await env.waterService.deviceStatus(token: account, id: device.id)
            guard epoch == env.sessionEpoch, account == token, selectedDevice?.id == device.id, !Task.isCancelled else {
                isBusy = false
                return
            }
            statuses[device.id] = status
            guard status.available else {
                isBusy = false
                show(statusLine(device.id) + "，本次未启动", error: true)
                return
            }
        } catch {
            isBusy = false
            if nishiIsCancellation(error) || epoch != env.sessionEpoch || account != token { return }
            if nishiIsSessionExpired(error) {
                expireWaterSession()
                show(error.localizedDescription, error: true)
            } else {
                statuses[device.id] = nil
                show("无法确认饮水机状态，本次未启动，请稍后刷新", error: true)
            }
            return
        }
        WaterControlCooldown.mark()
        do {
            try await env.waterService.startDevice(token: token, id: device.id, payType: 91)
        } catch {
            if nishiIsCancellation(error) || epoch != env.sessionEpoch {
                isBusy = false
                return
            }
            if nishiIsTimeout(error) {
                isBusy = false
                show("启动结果未确认，请先查看设备状态，避免重复启动", error: true)
                return
            }
            guard waterPaymentFallback(error) else {
                isBusy = false
                if nishiIsSessionExpired(error) { expireWaterSession() }
                show(error.localizedDescription, error: true)
                return
            }
            let original = error.localizedDescription
            do {
                try await env.waterService.startDevice(token: token, id: device.id, payType: 21)
            } catch {
                isBusy = false
                if nishiIsCancellation(error) || epoch != env.sessionEpoch { return }
                if nishiIsTimeout(error) {
                    show("启动结果未确认，请先查看设备状态，避免重复启动", error: true)
                } else if isWaterBusinessFailure(error) {
                    show(original, error: true)
                } else {
                    show(error.localizedDescription, error: true)
                }
                return
            }
        }
        guard epoch == env.sessionEpoch else {
            isBusy = false
            return
        }
        NishiFeatureStore.updateSettings(env) { settings in
            settings.waterSelectedId = device.id
        }
        isBusy = false
        show("设备已启动，请在饮水机上选择水温并接水", error: false)
        await countdown(10) { startSeconds = $0 }
        if epoch == env.sessionEpoch, let status = try? await env.waterService.deviceStatus(token: token, id: device.id) {
            statuses[device.id] = status
        }
    }

    private func waterPaymentFallback(_ error: Error) -> Bool {
        guard case NishiError.server(let message) = error else { return false }
        return WaterPaymentFallback.messages.contains(message)
    }

    private func isWaterBusinessFailure(_ error: Error) -> Bool {
        if case NishiError.server = error { return true }
        return false
    }

    private func bindDevice() async {
        let raw = bindText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }
        do {
            try await env.waterService.bindDevice(token: token, rawId: raw)
            bindText = ""
            showManual = false
            show("设备已绑定", error: false)
            await loadDevices()
        } catch {
            showManual = false
            show(error.localizedDescription, error: true)
        }
    }

    private func logout() {
        token = ""
        phone = ""
        smsPhone = ""
        devices = []
        statuses = [:]
        captchaKey = ""
        captchaData = nil
        smsCode = ""
        graphCode = ""
        NishiFeatureStore.updateSettings(env) { settings in
            settings.waterSelectedId = ""
        }
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.waterToken)
            env.keychain.delete(forKey: KeychainKey.waterPhone)
        }
        show("已退出饮水账号", error: false)
    }

    private func expireWaterSession() {
        token = ""
        devices = []
        statuses = [:]
        if !env.isDemoMode {
            env.keychain.delete(forKey: KeychainKey.waterToken)
        }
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
        messageToken += 1
        let token = messageToken
        message = text
        messageIsError = error
        guard !error else { return }
        Task {
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if messageToken == token {
                message = nil
            }
        }
    }
}

private struct WaterManualSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var text: String
    var isBusy: Bool
    var submit: () -> Void

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                Text("输入饮水机上的设备编号，或粘贴二维码里的内容。")
                    .font(.subheadline)
                    .foregroundStyle(NishiTheme.inkSecondary)
                TextField("设备编号或二维码内容", text: $text)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(14)
                    .background(NishiTheme.secondarySurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                Button(isBusy ? "正在绑定" : "绑定设备") {
                    submit()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(isBusy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                Spacer()
            }
            .padding(20)
            .navigationTitle("手动输入")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium])
    }
}

private enum WaterPaymentFallback {
    /// Messages produced for business codes -82, -88, and -20.
    static let messages: Set<String> = [
        "请先在慧生活798完成支付",
        "请先在慧生活798完成代扣签约",
        "请先在慧生活798绑定一卡通账户",
    ]
}

private enum WaterControlCooldown {
    private static let key = "nishi.water.lastControlAttempt"
    private static let window: TimeInterval = 10

    static func mark() {
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: key)
    }

    static func remaining() -> Int {
        let last = UserDefaults.standard.double(forKey: key)
        guard last > 0 else { return 0 }
        let left = window - (Date().timeIntervalSince1970 - last)
        guard left > 0 else { return 0 }
        return Int(ceil(left))
    }
}
