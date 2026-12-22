import Foundation
import NishiCore
import Observation

let pickupPlatformOrder: [PickupPlatform] = [.sf, .taobao, .pdd]

func isValidPickupMobile(_ phone: String) -> Bool {
    phone.count == 11 && phone.hasPrefix("1") && phone.allSatisfy { $0.isASCII && $0.isNumber }
}

func isValidTaobaoSmsCode(_ code: String) -> Bool {
    code.count == 4 && code.allSatisfy { $0.isASCII && $0.isNumber }
}

func taobaoMobileSuffix(from phone: String?) -> String? {
    guard let trimmed = phone?.trimmingCharacters(in: .whitespacesAndNewlines),
          isValidPickupMobile(trimmed) else {
        return nil
    }
    return String(trimmed.suffix(4))
}

struct PickupWebCookiePreset: Equatable, Sendable {
    let origin: String
    let cookie: String
}

/// Pure value snapshot mirroring Android `MineUiState` for clean testing and UI binding.
struct PickupAccountState: Equatable {
    var loginStates: [PickupPlatform: PlatformLoginState] = [:]
    var message: String?
    var storageWarning: String?
    var smsSentTo: String = ""
    var busy: Bool = false

    // SF SMS + GeeTest
    var sfSmsSentTo: String = ""
    var sfGeetestOpen: Bool = false
    var sfSavedMobile: String = ""

    // PDD QR + secondary verification + optional SMS/WebView
    var pddQrOpen: Bool = false
    var pddQrContent: String?
    var pddQrHint: String?
    var pddSmsVerifySent: Bool = false
    var pddVerifyUrl: String?
    var pddWebIsFullLogin: Bool = false
    var pddSmsSentTo: String = ""
    var pddQuiz: PddQrClient.QuizQuestion?
    var pddQuizOrder: Int = 1
    var pddQuizMsg: String?

    // Taobao multi-account & risk check / full web login
    var tbAccounts: [TbAccountOption] = []
    var tbError: String?
    var tbCheckOfficial: Bool = false
    var tbMobileSuffix: String?
    var tbChecking: Bool = false
    var tbRiskUrl: String?
    var tbRiskIsFullLogin: Bool = false
    var tbWebviewCookies: [PickupWebCookiePreset] = []

    func taobaoSmsHint(for phone: String) -> String? {
        guard let suffix = taobaoMobileSuffix(from: smsSentTo) else { return nil }
        if smsSentTo == phone {
            return "验证码已发至尾号 \(suffix)，请填写最新的 4 位验证码"
        }
        return "手机号已更改，请重新获取验证码"
    }

    func canSubmitSms(platform: PickupPlatform, phone: String, code: String) -> Bool {
        let trimmedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !busy, isValidPickupMobile(phone), !trimmedCode.isEmpty else { return false }
        switch platform {
        case .taobao:
            return phone == smsSentTo && isValidTaobaoSmsCode(trimmedCode)
        case .sf:
            return phone == sfSmsSentTo
        case .pdd:
            return phone == pddSmsSentTo
        }
    }
}

/// Account management ViewModel replicating Android `PickupAccountViewModel.kt` 1:1.
@MainActor
@Observable
final class PickupAccountViewModel {
    private(set) var state = PickupAccountState()

    @ObservationIgnored private let registry: PickupPlatformRegistry
    @ObservationIgnored private let session: PickupSessionRepository
    @ObservationIgnored private let pddQrClient: PddQrClient
    @ObservationIgnored private let nowMs: @MainActor () -> Int64
    @ObservationIgnored private let clearWebSession: @MainActor (PickupPlatform) async -> Void
    @ObservationIgnored private let clearBarcodeCache: @MainActor () -> Void

    @ObservationIgnored private nonisolated let tasks = PickupTaskBag()

    private var streamTask: Task<Void, Never>? {
        get { tasks.task(forKey: "stream") }
        set { tasks.set(newValue, forKey: "stream") }
    }
    private var pddQrTask: Task<Void, Never>? {
        get { tasks.task(forKey: "pddQr") }
        set { tasks.set(newValue, forKey: "pddQr") }
    }
    private var activeTask: Task<Void, Never>? {
        get { tasks.task(forKey: "active") }
        set { tasks.set(newValue, forKey: "active") }
    }

    @ObservationIgnored private var captchaPhone: String = ""
    @ObservationIgnored private var lastTbUniqId: String = ""
    @ObservationIgnored private var pddSecretKey: String = ""
    @ObservationIgnored private var pddTicket: String = ""
    @ObservationIgnored private var pddVat: String = ""
    @ObservationIgnored private var pddSalt: String = ""

    var stationAccount: Int64? {
        session.credential(for: .taobao)?.capturedAt
    }

    init(
        registry: PickupPlatformRegistry,
        session: PickupSessionRepository,
        pddQrClient: PddQrClient,
        nowMs: (@MainActor () -> Int64)? = nil,
        clearWebSession: (@MainActor (PickupPlatform) async -> Void)? = nil,
        clearBarcodeCache: (@MainActor () -> Void)? = nil,
        autoVerify: Bool = true
    ) {
        self.registry = registry
        self.session = session
        self.pddQrClient = pddQrClient
        self.nowMs = nowMs ?? { PickupClock.nowMs() }
        self.clearWebSession = clearWebSession ?? { platform in
            switch platform {
            case .taobao:
                await PickupWebSession.session(for: .taobao)?.clearLogin()
            case .pdd:
                await PickupWebSession.session(for: .pdd)?.clearLogin()
            case .sf:
                break
            }
        }
        self.clearBarcodeCache = clearBarcodeCache ?? { PickupBarcodeCache.shared.clear() }

        applySnapshot(session.snapshot)
        if let warning = session.consumeStorageWarning() {
            state.storageWarning = warning
        }
        startObservingSession()
        if autoVerify {
            refreshLoginStates(force: false)
        }
    }

    convenience init(graph: PickupGraph, autoVerify: Bool = true) {
        self.init(
            registry: graph.registry,
            session: graph.session,
            pddQrClient: graph.pddQrClient,
            autoVerify: autoVerify && !graph.isDemo
        )
    }

    deinit {
        tasks.cancelAll()
    }

    func refreshLoginStates(force: Bool = false) {
        session.verifyAll(adapters: registry.adapters, force: force)
    }

    func consumeMessage() {
        state.message = nil
    }

    func dismissStorageWarning() {
        state.storageWarning = nil
    }

    func pddDetectLogin(cookies: [String: String]) -> PickupCredential? {
        registry.adapter(for: .pdd)?.detectLoginSuccess(
            req: CapturedRequest(url: "", method: "GET", headers: [:]),
            cookies: cookies
        )
    }

    // MARK: - Taobao Login

    func sendTaobaoSms(phone: String) {
        guard !state.busy else { return }
        guard isValidPickupMobile(phone) else {
            state.message = "请输入 11 位手机号"
            return
        }
        state.smsSentTo = ""
        state.tbCheckOfficial = false
        state.busy = true
        state.tbError = nil
        state.message = nil

        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let adapter = self.registry.adapter(for: .taobao) else {
                    throw TaobaoLoginException(issue: .unsupportedResponse)
                }
                try await adapter.sendSmsCode(phone: phone)
                guard !Task.isCancelled else { return }
                self.state.busy = false
                self.state.smsSentTo = phone
                self.state.message = "验证码已发送"
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.showTaobaoError(error, fallback: "未能发出短信，请尝试淘宝网页登录")
            }
        }
    }

    func loginTaobao(phone: String, smsCode: String) {
        guard state.canSubmitSms(platform: .taobao, phone: phone, code: smsCode) else {
            state.message = "请先获取验证码"
            return
        }
        state.busy = true
        state.tbError = nil
        state.message = nil

        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                if let tb = self.registry.adapter(for: .taobao) as? TaobaoAdapter {
                    switch try await tb.smsLogin(phone: phone, smsCode: smsCode) {
                    case .done(let cred):
                        try self.saveTaobao(cred)
                    case .needSelect(let accounts):
                        self.state.busy = false
                        self.state.tbAccounts = accounts
                    case .riskCheck(let url):
                        self.enterTbRiskCheck(url: url, cookieHeader: tb.loginCookieHeader)
                    }
                } else if let adapter = self.registry.adapter(for: .taobao) {
                    let cred = try await adapter.loginWithSmsCode(phone: phone, smsCode: smsCode)
                    try self.saveTaobao(cred)
                }
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.showTaobaoError(error, fallback: "未能完成短信登录，请使用淘宝网页登录")
            }
        }
    }

    func tbSelectAccount(uniqId: String) {
        guard !state.busy, state.tbAccounts.contains(where: { $0.uniqId == uniqId }) else { return }
        lastTbUniqId = uniqId
        state.busy = true
        state.tbError = nil
        state.message = nil

        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let tb = self.registry.adapter(for: .taobao) as? TaobaoAdapter else {
                    throw TaobaoLoginException(issue: .accountSelection)
                }
                switch try await tb.selectAccount(uniqId: uniqId) {
                case .done(let cred):
                    try self.saveTaobao(cred)
                case .riskCheck(let url):
                    self.enterTbRiskCheck(url: url, cookieHeader: tb.loginCookieHeader)
                }
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.showTaobaoError(error, fallback: "未能登录所选账号，请使用淘宝网页登录")
            }
        }
    }

    func openTaobaoWebLogin() {
        guard !state.busy else { return }
        (registry.adapter(for: .taobao) as? TaobaoAdapter)?.discardPendingLogin()
        lastTbUniqId = ""
        state.busy = false
        state.tbAccounts = []
        state.tbError = nil
        state.tbCheckOfficial = false
        state.smsSentTo = ""
        state.tbRiskUrl = registry.adapter(for: .taobao)?.loginUrl() ?? "https://login.m.taobao.com/login.htm"
        state.tbRiskIsFullLogin = true
        state.tbWebviewCookies = []
        state.message = nil
    }

    func tbRiskCheckPassed(webviewCookieHeader: String, candidate: StationLease? = nil) {
        let fullLogin = state.tbRiskIsFullLogin
        guard let currentUrl = state.tbRiskUrl, !currentUrl.isEmpty else { return }
        state.tbRiskUrl = nil
        state.tbRiskIsFullLogin = false
        state.tbChecking = true
        state.busy = true
        state.tbError = nil
        state.message = nil

        let before = stationAccount
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let tb = self.registry.adapter(for: .taobao) as? TaobaoAdapter else {
                    throw TaobaoLoginException(issue: .unsupportedResponse)
                }
                let cred = fullLogin
                    ? try await tb.completeWebViewLogin(webviewCookieHeader: webviewCookieHeader)
                    : try await tb.completeRiskCheck(webviewCookieHeader: webviewCookieHeader)
                guard !Task.isCancelled, self.stationAccount == before else {
                    self.state.busy = false
                    self.state.tbChecking = false
                    return
                }
                try self.saveTaobao(cred, candidate: fullLogin ? candidate : nil)
            } catch is CancellationError {
                self.state.busy = false
                self.state.tbChecking = false
            } catch {
                self.showTaobaoError(error, fallback: "淘宝未确认网页登录，请在官方页面完成验证后重试")
            }
        }
    }

    func tbDismissRiskCheck() {
        guard state.tbRiskUrl != nil else { return }
        (registry.adapter(for: .taobao) as? TaobaoAdapter)?.discardPendingLogin()
        lastTbUniqId = ""
        state.smsSentTo = ""
        state.tbRiskUrl = nil
        state.tbRiskIsFullLogin = false
        state.tbWebviewCookies = []
        state.message = "已取消本次淘宝登录"
    }

    func tbDismissAccountSelect() {
        guard !state.busy else { return }
        (registry.adapter(for: .taobao) as? TaobaoAdapter)?.discardPendingLogin()
        lastTbUniqId = ""
        state.smsSentTo = ""
        state.tbAccounts = []
        state.message = "已取消，可重新发送验证码"
    }

    // MARK: - SF Login (GeeTest + SMS + YJY-Auth Fallback)

    func sfStartCaptcha(phone: String) {
        guard !state.busy else { return }
        guard isValidPickupMobile(phone) else {
            state.message = "请输入 11 位手机号"
            return
        }
        captchaPhone = phone
        state.message = nil
        state.sfSmsSentTo = ""
        state.sfGeetestOpen = true
    }

    func sfCaptchaLaunched() {
        state.sfGeetestOpen = false
    }

    func sfDismissCaptcha() {
        captchaPhone = ""
        state.sfGeetestOpen = false
    }

    func sfOnCaptchaResult(_ dataJson: String) {
        let phone = captchaPhone
        captchaPhone = ""
        state.sfGeetestOpen = false
        guard isValidPickupMobile(phone), !state.busy else {
            state.message = "请重新获取验证码"
            return
        }
        state.busy = true
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let obj = try PickupJSON.parseObject(dataJson)
                let gt: [String: String] = [
                    "lot_number": obj.optStr("lot_number") ?? "",
                    "captcha_output": obj.optStr("captcha_output") ?? "",
                    "pass_token": obj.optStr("pass_token") ?? "",
                    "gen_time": obj.optStr("gen_time") ?? "",
                ]
                if gt.values.contains(where: \.isEmpty) {
                    self.state.busy = false
                    self.state.message = "验证未通过，请重试"
                    return
                }
                if let sf = self.registry.adapter(for: .sf) as? SfAdapter {
                    try await sf.sendSmsCode(phone: phone, gt: gt)
                } else if let adapter = self.registry.adapter(for: .sf) {
                    try await adapter.sendSmsCode(phone: phone)
                }
                guard !Task.isCancelled else { return }
                self.state.busy = false
                self.state.sfSmsSentTo = phone
                self.state.message = "验证码已发送"
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "发送失败，请检查网络后重试"
            }
        }
    }

    func loginSfSms(phone: String, smsCode: String) {
        guard state.canSubmitSms(platform: .sf, phone: phone, code: smsCode) else {
            state.message = "请先获取验证码"
            return
        }
        state.busy = true
        state.message = nil
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let adapter = self.registry.adapter(for: .sf) else {
                    throw PickupTransportError("顺丰适配器未初始化")
                }
                let cred = try await adapter.loginWithSmsCode(phone: phone, smsCode: smsCode)
                try self.session.upsert(cred)
                self.state.busy = false
                self.state.sfSmsSentTo = ""
                self.state.message = "顺丰登录成功"
                self.refreshLoginStates()
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "登录失败，请核对登录信息后重试"
            }
        }
    }

    func loginSf(token: String) {
        guard !state.busy else { return }
        let trimmed = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            state.message = "请粘贴 YJY-Auth token"
            return
        }
        do {
            var extra: [String: String] = [:]
            if let exp = SfCrypto.parseJwtExp(trimmed) {
                extra["exp"] = String(exp)
            }
            let cred = PickupCredential(
                platform: .sf,
                token: trimmed,
                extra: extra,
                capturedAt: nowMs()
            )
            try session.upsert(cred)
            state.sfSmsSentTo = ""
            state.message = "顺丰凭据已保存"
            refreshLoginStates()
        } catch {
            state.message = "保存失败，请稍后重试"
        }
    }

    // MARK: - PDD QR Login + Secondary Verify + SMS / WebView Fallbacks

    func startPddQrLogin() {
        guard !state.busy else { return }
        dismissPddQr()
        state.pddQrOpen = true
        state.pddQrContent = nil
        state.pddQrHint = "正在生成二维码…"
        state.pddSmsVerifySent = false
        state.pddVerifyUrl = nil
        state.pddWebIsFullLogin = false

        pddQrTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                while !Task.isCancelled && self.state.pddQrOpen {
                    let qr = try await self.pddQrClient.genQr()
                    guard !Task.isCancelled && self.state.pddQrOpen else { return }
                    self.pddSecretKey = qr.secretKey
                    self.state.pddQrContent = qr.qrContent
                    self.state.pddQrHint = "请用拼多多 App 扫码确认。仅在自己的设备上展示此码。"

                    guard let ticket = try await self.pollPddQr(secretKey: qr.secretKey) else {
                        return
                    }
                    if ticket.isEmpty {
                        self.state.pddQrContent = nil
                        self.state.pddQrHint = "二维码已过期，正在刷新…"
                        continue
                    }
                    self.pddTicket = ticket
                    self.state.pddQrContent = nil
                    self.state.pddQrHint = "已确认，正在登录…"
                    switch try await self.pddQrClient.authTicket(ticket: ticket, secretKey: qr.secretKey) {
                    case .ok(let cred):
                        try self.completePddQrSuccess(cred)
                        return
                    case .needVerify(let vat):
                        try await self.handlePddVerify(vat: vat)
                        return
                    }
                }
            } catch is CancellationError {
                return
            } catch {
                self.clearQrSession()
                self.state.pddQrOpen = false
                self.state.pddQrContent = nil
                self.state.pddQrHint = nil
                self.state.message = "扫码登录失败，请稍后重试"
            }
        }
    }

    func pddVerifySms(_ code: String) {
        guard !state.busy, state.pddQrOpen, state.pddSmsVerifySent else { return }
        let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            state.message = "请输入短信验证码"
            return
        }
        state.busy = true
        state.message = nil
        pddQrTask?.cancel()
        pddQrTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let ok = try await self.pddQrClient.userVerify(vat: self.pddVat, salt: self.pddSalt, code: trimmed)
                guard ok else {
                    self.state.busy = false
                    self.state.message = "验证码校验未通过，请重试"
                    return
                }
                switch try await self.pddQrClient.authTicket(
                    ticket: self.pddTicket,
                    secretKey: self.pddSecretKey,
                    vat: self.pddVat,
                    status: 1
                ) {
                case .ok(let cred):
                    try self.completePddQrSuccess(cred)
                case .needVerify:
                    self.state.busy = false
                    self.state.pddQrOpen = false
                    self.state.pddWebIsFullLogin = false
                    self.state.pddVerifyUrl = PddQrClient.verifyPageUrl(
                        vat: self.pddVat,
                        secretKey: self.pddSecretKey,
                        ticket: self.pddTicket
                    )
                }
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "验证失败，请检查网络后重试"
            }
        }
    }

    func pddAnswerQuiz(_ optionKeys: [String]) {
        guard !state.busy, state.pddQrOpen, let quiz = state.pddQuiz else { return }
        state.busy = true
        state.pddQuizMsg = nil
        let orderNumber = state.pddQuizOrder
        pddQrTask?.cancel()
        pddQrTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let code = try await self.pddQrClient.challengeVerify(
                    vat: self.pddVat,
                    salt: self.pddSalt,
                    questionId: quiz.questionId,
                    optionKeys: optionKeys,
                    questionOrderNumber: orderNumber
                )
                switch code {
                case 0:
                    switch try await self.pddQrClient.authTicket(
                        ticket: self.pddTicket,
                        secretKey: self.pddSecretKey,
                        vat: self.pddVat,
                        status: 1
                    ) {
                    case .ok(let cred):
                        try self.completePddQrSuccess(cred)
                    case .needVerify:
                        self.state.busy = false
                        self.state.pddQuiz = nil
                        self.state.message = "验证通过但服务端仍要求验证，请重新扫码"
                    }
                case 3002:
                    if let next = try await self.pddQrClient.challengeCaptcha(vat: self.pddVat, salt: self.pddSalt) {
                        self.state.busy = false
                        self.state.pddQuiz = next
                        self.state.pddQuizOrder = orderNumber + 1
                        self.state.pddQuizMsg = "答案不正确，请再试一次"
                    } else {
                        self.state.busy = false
                        self.state.pddQuiz = nil
                        self.state.message = "验证异常，请关闭后重新扫码"
                    }
                default:
                    self.state.busy = false
                    self.state.pddQuizMsg = "提交失败（code=\(code)），请重试"
                }
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.pddQuizMsg = "提交失败，请检查网络后重试"
            }
        }
    }

    func onPddWebViewCredential(_ cred: PickupCredential) {
        guard state.pddVerifyUrl != nil, !state.busy else { return }
        do {
            try completePddQrSuccess(cred)
        } catch {
            state.pddVerifyUrl = nil
            state.pddWebIsFullLogin = false
            state.message = "无法保存登录信息，请重试"
        }
    }

    func pddManualFinishVerify() {
        guard !state.busy, state.pddVerifyUrl != nil else { return }
        state.busy = true
        state.message = nil
        pddQrTask?.cancel()
        pddQrTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                switch try await self.pddQrClient.authTicket(
                    ticket: self.pddTicket,
                    secretKey: self.pddSecretKey,
                    vat: self.pddVat,
                    status: 1
                ) {
                case .ok(let cred):
                    try self.completePddQrSuccess(cred)
                case .needVerify:
                    self.state.busy = false
                    self.state.message = "服务端仍要求验证（可能已过期），请关闭后重新扫码"
                }
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "收尾失败，请检查网络后重试"
            }
        }
    }

    func pddDismissVerifyUrl() {
        dismissPddQr()
        state.pddVerifyUrl = nil
        state.pddWebIsFullLogin = false
        state.message = "已取消验证，可重新登录"
    }

    func dismissPddQr() {
        pddQrTask?.cancel()
        pddQrTask = nil
        clearQrSession()
        state.busy = false
        state.pddQrOpen = false
        state.pddQrContent = nil
        state.pddQrHint = nil
        state.pddSmsVerifySent = false
        state.pddQuiz = nil
        state.pddVerifyUrl = nil
        state.pddWebIsFullLogin = false
        state.pddQuizMsg = nil
        state.pddQuizOrder = 1
    }

    func openPddWebLogin() {
        guard !state.busy else { return }
        dismissPddQr()
        state.pddVerifyUrl = registry.adapter(for: .pdd)?.loginUrl() ?? "https://mobile.yangkeduo.com/login.html"
        state.pddWebIsFullLogin = true
        state.message = nil
    }

    func sendPddSms(phone: String) {
        guard !state.busy else { return }
        guard isValidPickupMobile(phone) else {
            state.message = "请输入 11 位手机号"
            return
        }
        state.busy = true
        state.pddSmsSentTo = ""
        state.message = nil
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let adapter = self.registry.adapter(for: .pdd) else {
                    throw PickupTransportError("拼多多适配器未初始化")
                }
                try await adapter.sendSmsCode(phone: phone)
                self.state.busy = false
                self.state.pddSmsSentTo = phone
                self.state.message = "拼多多验证码已发送"
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "发送失败，请尝试扫码或网页登录"
            }
        }
    }

    func loginPddSms(phone: String, smsCode: String) {
        guard state.canSubmitSms(platform: .pdd, phone: phone, code: smsCode) else {
            state.message = "请先获取验证码"
            return
        }
        state.busy = true
        state.message = nil
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let adapter = self.registry.adapter(for: .pdd) else {
                    throw PickupTransportError("拼多多适配器未初始化")
                }
                let cred = try await adapter.loginWithSmsCode(phone: phone, smsCode: smsCode)
                try self.session.upsert(cred)
                self.state.busy = false
                self.state.pddSmsSentTo = ""
                self.state.message = "拼多多登录成功"
                self.refreshLoginStates()
            } catch is CancellationError {
                self.state.busy = false
            } catch {
                self.state.busy = false
                self.state.message = "拼多多短信登录失败，请尝试扫码或网页登录"
            }
        }
    }

    // MARK: - Logout

    func logout(platform: PickupPlatform) {
        guard !state.busy else { return }
        if platform == .pdd {
            dismissPddQr()
            state.pddSmsSentTo = ""
        }
        session.clear(platform)
        clearBarcodeCache()
        Task { @MainActor [clearWebSession] in
            await clearWebSession(platform)
        }
        if platform == .taobao {
            lastTbUniqId = ""
            (registry.adapter(for: .taobao) as? TaobaoAdapter)?.discardPendingLogin()
            state.smsSentTo = ""
            state.tbMobileSuffix = nil
            state.tbCheckOfficial = false
            state.tbError = nil
            state.tbRiskUrl = nil
            state.tbRiskIsFullLogin = false
            state.tbAccounts = []
            state.tbWebviewCookies = []
        }
        if platform == .sf {
            captchaPhone = ""
            state.sfSmsSentTo = ""
            state.sfSavedMobile = ""
            state.sfGeetestOpen = false
        }
        state.message = "已退出\(platform.label)账号"
        refreshLoginStates()
    }

    // MARK: - Private helpers

    private func startObservingSession() {
        streamTask?.cancel()
        streamTask = Task { @MainActor [weak self] in
            guard let self else { return }
            for await snapshot in self.session.stateStream() {
                if Task.isCancelled { return }
                self.applySnapshot(snapshot)
            }
        }
    }

    private func applySnapshot(_ snapshot: PickupSessionSnapshot) {
        if !snapshot.loginStates.isEmpty {
            state.loginStates = snapshot.loginStates
        }
        state.sfSavedMobile = snapshot.credentials[.sf]?.extra["mobile"] ?? ""
        state.tbMobileSuffix = taobaoMobileSuffix(from: snapshot.credentials[.taobao]?.extra["mobile"])
    }

    private func saveTaobao(_ credential: PickupCredential, candidate: StationLease? = nil) throws {
        do {
            try session.upsertVerified(credential, candidate: candidate)
        } catch {
            throw TaobaoLoginException(issue: .saveFailed)
        }
        lastTbUniqId = ""
        state.busy = false
        state.tbChecking = false
        state.tbError = nil
        state.tbCheckOfficial = false
        state.tbAccounts = []
        state.tbRiskUrl = nil
        state.tbRiskIsFullLogin = false
        state.tbWebviewCookies = []
        state.smsSentTo = ""
        state.message = "淘宝登录成功"
    }

    private func enterTbRiskCheck(url: String, cookieHeader: String) {
        let pairs = cookieHeader.components(separatedBy: "; ").filter { $0.contains("=") }
        let preset: [PickupWebCookiePreset] = pairs.flatMap { kv in
            let attrs = "\(kv); Domain=.taobao.com; Path=/; Secure; SameSite=None"
            return [
                PickupWebCookiePreset(origin: "https://www.taobao.com/", cookie: attrs),
                PickupWebCookiePreset(origin: "https://login.m.taobao.com/", cookie: attrs),
            ]
        }
        state.busy = false
        state.tbAccounts = []
        state.tbRiskUrl = url
        state.tbRiskIsFullLogin = false
        state.tbWebviewCookies = preset
    }

    private func showTaobaoError(_ error: Error, fallback: String) {
        let tbIssue = (error as? TaobaoLoginException)?.issue
        let prompt: String
        let isNeedActivate: Bool
        let isNeedRelogin: Bool

        if let tbEx = error as? TaobaoLoginException {
            prompt = tbEx.issue.prompt
            isNeedActivate = false
            isNeedRelogin = false
        } else if case PlatformError.needActivate = error {
            prompt = "淘宝登录尚未确认。可在下方打开菜鸟官方网页，核对账号后再试。"
            isNeedActivate = true
            isNeedRelogin = false
        } else if case PlatformError.networkError = error {
            prompt = "无法连接淘宝服务，请检查网络后重试"
            isNeedActivate = false
            isNeedRelogin = false
        } else if case PlatformError.rateLimited = error {
            prompt = TaobaoLoginIssue.rateLimit.prompt
            isNeedActivate = false
            isNeedRelogin = false
        } else if case PlatformError.needRelogin = error {
            prompt = TaobaoLoginIssue.sessionExpired.prompt
            isNeedActivate = false
            isNeedRelogin = true
        } else {
            prompt = fallback
            isNeedActivate = false
            isNeedRelogin = false
        }

        let resetIssues: Set<TaobaoLoginIssue> = [
            .codeExpired, .sessionExpired, .accountSelection,
            .incomplete, .unsupportedResponse, .verifyOnWeb, .saveFailed,
        ]
        let hasPendingSms = (registry.adapter(for: .taobao) as? TaobaoAdapter)?.hasPendingSms ?? false
        let shouldReset = isNeedActivate || isNeedRelogin || state.tbChecking || !hasPendingSms
            || (tbIssue.map { resetIssues.contains($0) } ?? false)
        if shouldReset {
            (registry.adapter(for: .taobao) as? TaobaoAdapter)?.discardPendingLogin()
        }
        state.busy = false
        state.tbChecking = false
        state.tbCheckOfficial = isNeedActivate
        state.tbAccounts = []
        state.tbRiskUrl = nil
        state.tbRiskIsFullLogin = false
        state.tbWebviewCookies = []
        state.tbError = prompt
        if shouldReset {
            state.smsSentTo = ""
        }
    }

    private func pollPddQr(secretKey: String) async throws -> String? {
        while !Task.isCancelled {
            guard state.pddQrOpen else { return nil }
            switch try await pddQrClient.checkQr(secretKey: secretKey) {
            case .ticket(let ticket):
                return ticket
            case .expired:
                return ""
            case .waiting:
                try await Task.sleep(for: .seconds(3))
            }
        }
        return nil
    }

    private func handlePddVerify(vat: String) async throws {
        pddVat = vat
        var captchaType = -1
        do {
            let pre = try await pddQrClient.vcPreCk(vat: vat)
            pddSalt = pre.salt
            captchaType = try await pddQrClient.obtainCaptcha(vat: vat, salt: pre.salt)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            // Fall through to quiz or WebView verification.
        }

        if (1...3).contains(captchaType) {
            state.pddSmsVerifySent = true
            state.pddQrHint = "安全验证：验证码已发送到绑定手机号，请输入短信验证码"
            return
        }

        if let quiz = try? await pddQrClient.challengeCaptcha(vat: vat, salt: pddSalt) {
            state.pddQrHint = "安全验证：请在弹窗中选择正确答案"
            state.pddQuiz = quiz
            state.pddQuizOrder = 1
            state.pddQuizMsg = nil
            return
        }

        // Fallback to official verification web page with fresh vat if available.
        do {
            switch try await pddQrClient.authTicket(ticket: pddTicket, secretKey: pddSecretKey) {
            case .ok(let cred):
                try completePddQrSuccess(cred)
                return
            case .needVerify(let freshVat):
                pddVat = freshVat
            }
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            // Keep original vat.
        }
        state.pddQrOpen = false
        state.pddQrHint = nil
        state.pddWebIsFullLogin = false
        state.pddVerifyUrl = PddQrClient.verifyPageUrl(vat: pddVat, secretKey: pddSecretKey, ticket: pddTicket)
    }

    private func completePddQrSuccess(_ cred: PickupCredential) throws {
        try session.upsert(cred)
        clearQrSession()
        state.busy = false
        state.pddQrOpen = false
        state.pddQrContent = nil
        state.pddQrHint = nil
        state.pddSmsVerifySent = false
        state.pddQuiz = nil
        state.pddVerifyUrl = nil
        state.pddWebIsFullLogin = false
        state.pddQuizMsg = nil
        state.pddQuizOrder = 1
        state.message = "拼多多登录成功"
        refreshLoginStates()
    }

    private func clearQrSession() {
        pddSecretKey = ""
        pddTicket = ""
        pddVat = ""
        pddSalt = ""
    }
}
