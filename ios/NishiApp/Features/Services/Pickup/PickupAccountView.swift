import NishiCore
import SwiftUI

/// Multi-platform pickup account management screen (1:1 port of Android `PickupAccountScreen.kt`).
struct PickupAccountView: View {
    @Environment(AppEnvironment.self) private var env
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dismiss) private var dismiss

    let initialPlatform: PickupPlatform
    let onShowCainiao: (@MainActor () -> Void)?

    @State private var vm: PickupAccountViewModel?
    @State private var expanded: PickupPlatform
    @State private var showIdentityChoice = false
    @State private var showStationWeb = false
    @State private var showConfirmTaobaoLogout = false

    // Local transient form inputs (never persisted outside active form)
    @State private var taobaoPhone = ""
    @State private var taobaoSmsCode = ""
    @State private var useTaobaoSms = false
    @State private var sfPhone = ""
    @State private var sfSmsCode = ""
    @State private var sfToken = ""
    @State private var showSfPaste = false
    @State private var pddPhone = ""
    @State private var pddSmsCode = ""
    @State private var showPddFallback = false

    init(
        initialPlatform: PickupPlatform = .taobao,
        onShowCainiao: (@MainActor () -> Void)? = nil
    ) {
        self.initialPlatform = initialPlatform
        self.onShowCainiao = onShowCainiao
        _expanded = State(initialValue: initialPlatform)
    }

    var body: some View {
        applyWebAndPickerSheets(
            to: applyPrimarySheets(to: baseScrollView)
        )
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("pickup.accounts.screen")
    }

    private var baseScrollView: some View {
        ScrollView {
            if let vm {
                accountContent(vm)
                    .padding(16)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 200)
            }
        }
        .background(NishiTheme.canvasBackground)
        .navigationTitle("管理快递账号")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            ensureViewModel()
        }
        .onChange(of: env.sessionEpoch) { _, _ in
            vm = nil
            ensureViewModel()
        }
    }

    private func applyPrimarySheets<Content: View>(to content: Content) -> some View {
        content
            .sheet(isPresented: $showIdentityChoice) {
                IdentityChoiceSheet(model: env.pickupIdentity, isDemoMode: env.isDemoMode)
            }
            .sheet(isPresented: $showStationWeb) {
                let recheck: (@MainActor () -> Void)? = onShowCainiao != nil ? { @MainActor in
                    showStationWeb = false
                    onShowCainiao?()
                    dismiss()
                } : nil
                PickupStationWebSheet(
                    onClose: { showStationWeb = false },
                    onRecheckNative: recheck
                )
            }
            .sheet(isPresented: Binding(
                get: { vm?.state.sfGeetestOpen == true },
                set: { open in if !open { vm?.sfDismissCaptcha() } }
            )) {
                PickupCaptchaSheet(
                    onResult: { json in
                        vm?.sfOnCaptchaResult(json)
                    },
                    onCancel: {
                        vm?.sfDismissCaptcha()
                    }
                )
            }
            .sheet(isPresented: Binding(
                get: { vm?.state.pddQrOpen == true },
                set: { open in if !open { vm?.dismissPddQr() } }
            )) {
                if let vm {
                    PddQrLoginSheet(
                        qrContent: vm.state.pddQrContent,
                        hint: vm.state.pddQrHint,
                        smsVerifySent: vm.state.pddSmsVerifySent,
                        quiz: vm.state.pddQuiz,
                        quizMessage: vm.state.pddQuizMsg,
                        busy: vm.state.busy,
                        onVerifySms: { vm.pddVerifySms($0) },
                        onAnswerQuiz: { vm.pddAnswerQuiz($0) },
                        onDismiss: { vm.dismissPddQr() }
                    )
                }
            }
    }

    private func applyWebAndPickerSheets<Content: View>(to content: Content) -> some View {
        content
            .sheet(isPresented: Binding(
                get: { vm?.state.tbRiskUrl != nil },
                set: { open in if !open { vm?.tbDismissRiskCheck() } }
            )) {
                if let vm, let url = vm.state.tbRiskUrl {
                    PickupWebLoginSheet(
                        platform: .taobao,
                        loginUrl: url,
                        isFullLogin: vm.state.tbRiskIsFullLogin,
                        presetCookies: vm.state.tbWebviewCookies,
                        busy: vm.state.busy,
                        stationLease: vm.state.tbRiskIsFullLogin
                            ? StationLease.fresh(previous: StationLease.current(env.pickupGraph.session.credential(for: .taobao)))
                            : nil,
                        detectPddLogin: { vm.pddDetectLogin(cookies: $0) },
                        onTaobaoPassed: { header, lease in
                            vm.tbRiskCheckPassed(webviewCookieHeader: header, candidate: lease)
                        },
                        onPddCredential: { _ in },
                        onSwitchToFullTaobao: { vm.openTaobaoWebLogin() },
                        onPddManualFinish: {},
                        onDismiss: { vm.tbDismissRiskCheck() }
                    )
                }
            }
            .sheet(isPresented: Binding(
                get: { vm?.state.pddVerifyUrl != nil },
                set: { open in if !open { vm?.pddDismissVerifyUrl() } }
            )) {
                if let vm, let url = vm.state.pddVerifyUrl {
                    PickupWebLoginSheet(
                        platform: .pdd,
                        loginUrl: url,
                        isFullLogin: vm.state.pddWebIsFullLogin,
                        busy: vm.state.busy,
                        detectPddLogin: { vm.pddDetectLogin(cookies: $0) },
                        onTaobaoPassed: { _, _ in },
                        onPddCredential: { cred in vm.onPddWebViewCredential(cred) },
                        onSwitchToFullTaobao: {},
                        onPddManualFinish: { vm.pddManualFinishVerify() },
                        onDismiss: { vm.pddDismissVerifyUrl() }
                    )
                }
            }
            .sheet(isPresented: Binding(
                get: { !(vm?.state.tbAccounts.isEmpty ?? true) },
                set: { open in if !open { vm?.tbDismissAccountSelect() } }
            )) {
                if let vm {
                    TaobaoAccountPickerSheet(
                        accounts: vm.state.tbAccounts,
                        busy: vm.state.busy,
                        onSelect: { vm.tbSelectAccount(uniqId: $0) },
                        onDismiss: { vm.tbDismissAccountSelect() }
                    )
                }
            }
            .alert("退出淘宝账号？", isPresented: $showConfirmTaobaoLogout) {
                Button("确认退出", role: .destructive) {
                    vm?.logout(platform: .taobao)
                    taobaoPhone = ""
                    taobaoSmsCode = ""
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("淘宝和菜鸟共用这份登录。退出后需要重新登录，不会解除菜鸟官方绑定。")
            }
    }

    private func ensureViewModel() {
        if vm == nil {
            let model = PickupAccountViewModel(graph: env.pickupGraph)
            vm = model
            if sfPhone.isEmpty, !model.state.sfSavedMobile.isEmpty {
                sfPhone = model.state.sfSavedMobile
            }
        }
    }

    @ViewBuilder
    private func accountContent(_ vm: PickupAccountViewModel) -> some View {
        let state = vm.state
        VStack(alignment: .leading, spacing: 16) {
            if let warning = state.storageWarning {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(NishiTheme.signalOrange)
                    Text(warning)
                        .font(.footnote)
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        vm.dismissStorageWarning()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                    .buttonStyle(.plain)
                }
                .padding(14)
                .background(NishiTheme.signalOrange.opacity(0.14), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .accessibilityIdentifier("pickup.accounts.storageWarning")
            }

            if let message = state.message {
                HStack(spacing: 10) {
                    Text(message)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(NishiTheme.inkPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button("知道了") {
                        vm.consumeMessage()
                    }
                    .font(.caption.weight(.semibold))
                }
                .padding(12)
                .background(NishiTheme.accentBlue.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            identityDisplayCard
            platformSelectorRow(state: state)

            switch expanded {
            case .taobao:
                taobaoPanel(vm: vm, state: state)
            case .sf:
                sfPanel(vm: vm, state: state)
            case .pdd:
                pddPanel(vm: vm, state: state)
            }

            if state.loginStates.values.contains(where: { $0.loggedIn || $0.needRelogin }) {
                Button {
                    NishiHaptics.selection()
                    vm.refreshLoginStates(force: true)
                } label: {
                    Label("刷新登录状态", systemImage: "arrow.clockwise")
                        .frame(maxWidth: .infinity, minHeight: 40)
                }
                .buttonStyle(.bordered)
                .disabled(state.busy)
                .accessibilityIdentifier("pickup.accounts.refresh")
            }
        }
    }

    private var identityDisplayCard: some View {
        let shown = env.pickupIdentity.visibleEntries.map(\.label).joined(separator: "、")
        return VStack(alignment: .leading, spacing: 6) {
            Text("身份码显示平台")
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            Text("选择身份码页要显示的取件平台。至少保留 1 个，选择会保存在本机。")
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)
            Button("当前显示：\(shown)") {
                showIdentityChoice = true
            }
            .font(.subheadline.weight(.semibold))
            .padding(.top, 2)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 18)
    }

    private func platformSelectorRow(state: PickupAccountState) -> some View {
        HStack(spacing: 8) {
            ForEach(pickupPlatformOrder) { platform in
                let login = state.loginStates[platform]
                let selected = expanded == platform
                let loggedIn = login?.loggedIn == true && login?.needRelogin != true
                let needRelogin = login?.needRelogin == true
                let accent = PickupBrand.color(for: platform, dark: colorScheme == .dark)

                Button {
                    guard !state.busy else { return }
                    NishiHaptics.selection()
                    expanded = platform
                } label: {
                    VStack(spacing: 5) {
                        Circle()
                            .fill(accent)
                            .frame(width: 8, height: 8)
                        Text(platform.label)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(NishiTheme.inkPrimary)
                            .lineLimit(1)
                        Text(statusLabel(login))
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(
                                needRelogin ? NishiTheme.signalRed
                                    : (loggedIn ? NishiTheme.signalGreen : NishiTheme.inkSecondary)
                            )
                    }
                    .frame(maxWidth: .infinity, minHeight: 68)
                    .padding(.vertical, 8)
                    .background(
                        selected
                            ? NishiTheme.accentBlue.opacity(0.12)
                            : (needRelogin ? NishiTheme.signalRed.opacity(0.08) : NishiTheme.cardBackground),
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(
                                loggedIn
                                    ? NishiTheme.signalGreen
                                    : (selected ? NishiTheme.accentBlue : NishiTheme.hairline),
                                lineWidth: loggedIn ? 1.5 : 1
                            )
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("pickup.accounts.platform.\(platform.rawValue.lowercased())")
            }
        }
    }

    private func statusLabel(_ state: PlatformLoginState?) -> String {
        guard let state else { return "未检查" }
        if state.loggedIn && !state.needRelogin { return "已登录" }
        if state.needRelogin { return "需重登" }
        return "未登录"
    }

    // MARK: - Taobao / Cainiao Panel

    @ViewBuilder
    private func taobaoPanel(vm: PickupAccountViewModel, state: PickupAccountState) -> some View {
        let account = state.loginStates[.taobao]
        let connected = account?.loggedIn == true && account?.needRelogin != true

        VStack(alignment: .leading, spacing: 12) {
            Text("淘宝与菜鸟驿站")
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)

            if connected {
                let suffix = state.tbMobileSuffix.map { " · 登录手机尾号 \($0)" } ?? ""
                Text("淘宝已登录\(suffix)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(NishiTheme.signalGreen)
                Text("先查菜鸟出库码。需要开通或确认收件手机号时，可在泥石内使用官方网页。")
                    .font(.footnote)
                    .foregroundStyle(NishiTheme.inkSecondary)

                if let onShowCainiao {
                    Button {
                        onShowCainiao()
                        dismiss()
                    } label: {
                        Text("查看菜鸟出库码")
                            .frame(maxWidth: .infinity, minHeight: 38)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(state.busy)
                }

                Button {
                    showStationWeb = true
                } label: {
                    Text("在泥石内打开菜鸟网页")
                        .frame(maxWidth: .infinity, minHeight: 38)
                }
                .buttonStyle(.bordered)
                .disabled(state.busy)

                Divider()

                HStack {
                    Button("切换淘宝账号") {
                        vm.openTaobaoWebLogin()
                    }
                    .font(.subheadline.weight(.medium))
                    .disabled(state.busy)

                    Spacer()

                    Button("退出当前账号", role: .destructive) {
                        showConfirmTaobaoLogout = true
                    }
                    .font(.subheadline.weight(.medium))
                    .disabled(state.busy)
                }
            } else {
                Text(account?.needRelogin == true
                     ? "淘宝登录已失效，请重新登录收件账号。"
                     : "先登录平时收件的淘宝账号，再查看菜鸟出库码。")
                    .font(.subheadline)
                    .foregroundStyle(account?.needRelogin == true ? NishiTheme.signalRed : NishiTheme.inkSecondary)

                Text("用热点时，一键登录可能显示开热点的号码。号码不对请在淘宝页面换一种方式登录。")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.inkSecondary)

                Button {
                    useTaobaoSms = false
                    vm.openTaobaoWebLogin()
                } label: {
                    Text("使用淘宝网页登录")
                        .frame(maxWidth: .infinity, minHeight: 40)
                }
                .buttonStyle(.borderedProminent)
                .disabled(state.busy)

                if state.tbChecking {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("正在确认淘宝登录…")
                            .font(.caption)
                            .foregroundStyle(NishiTheme.inkSecondary)
                    }
                }

                if let err = state.tbError, (!useTaobaoSms || state.tbCheckOfficial) {
                    Text(err)
                        .font(.footnote)
                        .foregroundStyle(NishiTheme.signalRed)
                    if state.tbCheckOfficial {
                        Button("在泥石内打开菜鸟网页") {
                            showStationWeb = true
                        }
                        .buttonStyle(.bordered)
                    }
                }

                Button(useTaobaoSms ? "收起短信登录" : "使用短信验证码登录") {
                    useTaobaoSms.toggle()
                    taobaoSmsCode = ""
                }
                .font(.subheadline.weight(.medium))
                .disabled(state.busy)

                if useTaobaoSms {
                    taobaoSmsForm(vm: vm, state: state)
                }

                if account?.needRelogin == true {
                    Button("退出当前账号", role: .destructive) {
                        showConfirmTaobaoLogout = true
                    }
                    .font(.subheadline.weight(.medium))
                    .disabled(state.busy)
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 18)
    }

    @ViewBuilder
    private func taobaoSmsForm(vm: PickupAccountViewModel, state: PickupAccountState) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("手机号", text: Binding(
                get: { taobaoPhone },
                set: {
                    taobaoPhone = String($0.filter(\.isNumber).prefix(11))
                    taobaoSmsCode = ""
                }
            ))
            .keyboardType(.phonePad)
            .textFieldStyle(.roundedBorder)
            .disabled(state.busy)

            if let hint = state.taobaoSmsHint(for: taobaoPhone) {
                Text(hint)
                    .font(.caption)
                    .foregroundStyle(state.smsSentTo == taobaoPhone ? NishiTheme.inkSecondary : NishiTheme.signalRed)
            }

            HStack(spacing: 8) {
                SecureField("4 位验证码", text: Binding(
                    get: { taobaoSmsCode },
                    set: { taobaoSmsCode = String($0.filter(\.isNumber).prefix(4)) }
                ))
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)
                .disabled(state.busy)

                Button("获取验证码") {
                    taobaoSmsCode = ""
                    vm.sendTaobaoSms(phone: taobaoPhone)
                }
                .buttonStyle(.bordered)
                .disabled(state.busy)
            }

            if !taobaoSmsCode.isEmpty && !isValidTaobaoSmsCode(taobaoSmsCode) {
                Text("请输入 4 位数字")
                    .font(.caption)
                    .foregroundStyle(NishiTheme.signalRed)
            }

            if let err = state.tbError, !state.tbCheckOfficial {
                Text(err)
                    .font(.footnote)
                    .foregroundStyle(NishiTheme.signalRed)
            }

            Button {
                let code = taobaoSmsCode
                taobaoSmsCode = ""
                vm.loginTaobao(phone: taobaoPhone, smsCode: code)
            } label: {
                Text(state.busy ? "处理中…" : "短信登录")
                    .frame(maxWidth: .infinity, minHeight: 38)
            }
            .buttonStyle(.borderedProminent)
            .disabled(!state.canSubmitSms(platform: .taobao, phone: taobaoPhone, code: taobaoSmsCode))
        }
    }

    // MARK: - SF Panel

    private func sfPanel(vm: PickupAccountViewModel, state: PickupAccountState) -> some View {
        let login = state.loginStates[.sf]
        return VStack(alignment: .leading, spacing: 12) {
            Text("顺丰 · 短信验证码登录")
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            Text("完成滑块验证后接收短信，可查看校园待取件和身份码。")
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)

            TextField("手机号", text: Binding(
                get: { sfPhone.isEmpty ? state.sfSavedMobile : sfPhone },
                set: {
                    sfPhone = String($0.filter(\.isNumber).prefix(11))
                    sfSmsCode = ""
                }
            ))
            .keyboardType(.phonePad)
            .textFieldStyle(.roundedBorder)
            .disabled(state.busy)

            HStack(spacing: 8) {
                SecureField("验证码", text: Binding(
                    get: { sfSmsCode },
                    set: { sfSmsCode = $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                ))
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)
                .disabled(state.busy)

                Button("获取验证码") {
                    sfSmsCode = ""
                    let targetPhone = sfPhone.isEmpty ? state.sfSavedMobile : sfPhone
                    vm.sfStartCaptcha(phone: targetPhone)
                }
                .buttonStyle(.bordered)
                .disabled(state.busy)
            }

            let effectivePhone = sfPhone.isEmpty ? state.sfSavedMobile : sfPhone
            Button {
                vm.loginSfSms(phone: effectivePhone, smsCode: sfSmsCode)
            } label: {
                Text(state.busy ? "处理中…" : "登录")
                    .frame(maxWidth: .infinity, minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .disabled(!state.canSubmitSms(platform: .sf, phone: effectivePhone, code: sfSmsCode))

            Button(showSfPaste ? "收起粘贴登录" : "其他登录方式") {
                showSfPaste.toggle()
            }
            .font(.subheadline.weight(.medium))

            if showSfPaste {
                SecureField("粘贴 YJY-Auth Token", text: $sfToken)
                    .textFieldStyle(.roundedBorder)
                Button {
                    let tok = sfToken
                    sfToken = ""
                    vm.loginSf(token: tok)
                } label: {
                    Text("保存凭据")
                        .frame(maxWidth: .infinity, minHeight: 36)
                }
                .buttonStyle(.bordered)
                .disabled(state.busy)
            }

            if login?.loggedIn == true || login?.needRelogin == true {
                Divider()
                Button("退出当前账号", role: .destructive) {
                    vm.logout(platform: .sf)
                    sfPhone = ""
                    sfSmsCode = ""
                    sfToken = ""
                }
                .font(.subheadline.weight(.medium))
                .disabled(state.busy)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 18)
    }

    // MARK: - PDD Panel

    private func pddPanel(vm: PickupAccountViewModel, state: PickupAccountState) -> some View {
        let login = state.loginStates[.pdd]
        return VStack(alignment: .leading, spacing: 12) {
            Text("拼多多（多多驿站）· 扫码登录")
                .font(.headline)
                .foregroundStyle(NishiTheme.inkPrimary)
            Text("在自己的另一台设备上展示二维码，用拼多多 App 扫码确认，不会挤掉主设备登录。请勿向他人发送登录二维码。")
                .font(.footnote)
                .foregroundStyle(NishiTheme.inkSecondary)

            Button {
                vm.startPddQrLogin()
            } label: {
                Label("扫码登录", systemImage: "qrcode")
                    .frame(maxWidth: .infinity, minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .disabled(state.busy)

            Button(showPddFallback ? "收起其他登录方式" : "其他登录方式（短信 / 网页）") {
                showPddFallback.toggle()
            }
            .font(.subheadline.weight(.medium))

            if showPddFallback {
                VStack(alignment: .leading, spacing: 10) {
                    TextField("手机号", text: Binding(
                        get: { pddPhone },
                        set: {
                            pddPhone = String($0.filter(\.isNumber).prefix(11))
                            pddSmsCode = ""
                        }
                    ))
                    .keyboardType(.phonePad)
                    .textFieldStyle(.roundedBorder)
                    .disabled(state.busy)

                    HStack(spacing: 8) {
                        SecureField("短信验证码", text: Binding(
                            get: { pddSmsCode },
                            set: { pddSmsCode = $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                        ))
                        .keyboardType(.numberPad)
                        .textFieldStyle(.roundedBorder)
                        .disabled(state.busy)

                        Button("获取验证码") {
                            pddSmsCode = ""
                            vm.sendPddSms(phone: pddPhone)
                        }
                        .buttonStyle(.bordered)
                        .disabled(state.busy)
                    }

                    Button {
                        vm.loginPddSms(phone: pddPhone, smsCode: pddSmsCode)
                    } label: {
                        Text(state.busy ? "处理中…" : "短信登录")
                            .frame(maxWidth: .infinity, minHeight: 36)
                    }
                    .buttonStyle(.bordered)
                    .disabled(!state.canSubmitSms(platform: .pdd, phone: pddPhone, code: pddSmsCode))

                    Button {
                        vm.openPddWebLogin()
                    } label: {
                        Text("使用拼多多网页登录")
                            .frame(maxWidth: .infinity, minHeight: 36)
                    }
                    .buttonStyle(.bordered)
                    .disabled(state.busy)
                }
            }

            if login?.loggedIn == true || login?.needRelogin == true {
                Divider()
                Button("退出当前账号", role: .destructive) {
                    vm.logout(platform: .pdd)
                    pddPhone = ""
                    pddSmsCode = ""
                }
                .font(.subheadline.weight(.medium))
                .disabled(state.busy)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .nishiCard(cornerRadius: 18)
    }
}

private struct TaobaoAccountPickerSheet: View {
    let accounts: [TbAccountOption]
    let busy: Bool
    let onSelect: @MainActor (String) -> Void
    let onDismiss: @MainActor () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("该手机号绑定了多个淘宝账号，请选择要登录的收件账号。")
                        .font(.footnote)
                        .foregroundStyle(NishiTheme.inkSecondary)
                }
                Section {
                    ForEach(accounts) { account in
                        Button {
                            onSelect(account.uniqId)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(account.nick.isEmpty ? "淘宝账号" : account.nick)
                                        .font(.body.weight(.semibold))
                                        .foregroundStyle(NishiTheme.inkPrimary)
                                    if account.mostFrequent {
                                        Text("登录次数最多")
                                            .font(.caption)
                                            .foregroundStyle(NishiTheme.accentBlue)
                                    } else if !account.lastActiveTime.isEmpty {
                                        Text("最近活跃 \(account.lastActiveTime)")
                                            .font(.caption)
                                            .foregroundStyle(NishiTheme.inkSecondary)
                                    }
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(NishiTheme.inkTertiary)
                            }
                        }
                        .disabled(busy)
                    }
                }
            }
            .navigationTitle("选择淘宝账号")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消", action: onDismiss)
                }
            }
        }
        .presentationDetents([.medium])
    }
}
