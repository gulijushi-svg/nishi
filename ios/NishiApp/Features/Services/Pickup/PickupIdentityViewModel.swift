import CoreGraphics
import Foundation
import NishiCore
import Observation

// MARK: - Harmony Identity Code Helpers (1:1 Android `IdCodeHarmonyBehaviorTest.kt`)

func canRenderIdentityCode(_ content: String, type: CodeType) -> Bool {
    let trimmed = content.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, trimmed.lowercased() != "null", content.count <= 512 else { return false }
    switch type {
    case .barcode:
        return PickupBarcodeRenderer.canRender(content, format: .barcode)
    case .qr:
        return PickupBarcodeRenderer.canRender(content, format: .qr)
    case .imageUrl:
        return false
    }
}

func canToggleBarcodeFormat(_ code: IdentityCode) -> Bool {
    code.type == .qr && canRenderIdentityCode(code.content, type: .barcode)
}

func resolveDisplayCodeType(_ code: IdentityCode, preferredBarcode: Bool? = nil) -> CodeType {
    if code.type == .barcode {
        return .barcode
    }
    if canToggleBarcodeFormat(code) {
        return (preferredBarcode ?? true) ? .barcode : .qr
    }
    return .qr
}

func formatIdentityCountdown(_ seconds: Int64?) -> String {
    guard let seconds, seconds > 0 else { return "" }
    let minutes = seconds / 60
    let secs = seconds % 60
    return String(format: "%lld:%02lld 后失效", minutes, secs)
}

struct FullscreenCodeLayout: Equatable, Sendable {
    let rotationDegrees: CGFloat
    let barcodeLength: CGFloat
    let barcodeHeight: CGFloat
    let qrSize: CGFloat
}

func computeFullscreenCodeLayout(
    width: CGFloat,
    height: CGFloat,
    type: CodeType,
    demo: Bool
) -> FullscreenCodeLayout {
    let safeW = max(width, 240)
    let safeH = max(height, 240)
    let chromeReserve: CGFloat = demo ? 216 : 150
    let horizontalPad: CGFloat = 48

    if type == .barcode {
        let isPortrait = safeH > safeW
        if isPortrait {
            let maxLen = max(200, safeH - chromeReserve)
            let maxBarHeight = max(84, min(160, safeW - horizontalPad - 56))
            return FullscreenCodeLayout(
                rotationDegrees: 90,
                barcodeLength: maxLen,
                barcodeHeight: maxBarHeight,
                qrSize: 0
            )
        } else {
            let maxLen = max(200, safeW - horizontalPad)
            let maxBarHeight = max(84, min(148, safeH - chromeReserve - 46))
            return FullscreenCodeLayout(
                rotationDegrees: 0,
                barcodeLength: maxLen,
                barcodeHeight: maxBarHeight,
                qrSize: 0
            )
        }
    } else {
        let qrSide = max(160, min(safeW - 64, safeH - (demo ? 220 : 196)))
        return FullscreenCodeLayout(
            rotationDegrees: 0,
            barcodeLength: 0,
            barcodeHeight: 0,
            qrSize: qrSide
        )
    }
}

extension StationRequirement {
    var shortLabel: String {
        switch self {
        case .profile: return "暂无档案"
        case .mobile: return "待绑手机"
        case .verification: return "待验证"
        case .authorization: return "待授权"
        case .checkWeb: return "看网页"
        }
    }

    func instructions(for entry: IdentityEntry) -> String {
        switch self {
        case .profile:
            if entry == .taobao {
                return "淘宝身份码和菜鸟出库码分开查询。你可以直接切到菜鸟查看。"
            }
            return "请在菜鸟官方网页核对收件账号。如果网页已出码，可直接出示。"
        case .mobile:
            return "在官方网页核对本人收件手机号，按提示完成绑定。"
        case .verification:
            return "请在官方网页核对收件账号。已认证且能看到出库码时，可直接出示。"
        case .authorization:
            return "请在官方网页核对收件手机号，按提示确认取件授权。"
        case .checkWeb:
            return "泥石暂时无法确认认证状态。网页已出码时可直接使用，无需重复绑定。"
        }
    }
}

struct IdentityCodeUiState: Equatable {
    var entry: IdentityEntry
    var code: IdentityCode?
    var loggedIn: Bool = false
    var loading: Bool = false
    var error: String?
    var seconds: Int64?
    var requirement: StationRequirement?
    var offerStationWeb: Bool = false
    var enabledEntries: [IdentityEntry] = IdentityEntry.allCases
    var defaultEntry: IdentityEntry?
    var refreshNoticeId: Int64 = 0
    /// Only the Taobao login capturedAt owning the in-page Cainiao browser. Never holds a WebView or barcode.
    var inlineCainiaoOwner: Int64?

    var selectedPlatform: PickupPlatform { entry.platform }
    var needsActivation: Bool { requirement != nil }
    var stationLabel: String? { requirement?.shortLabel }

    var title: String {
        if loading { return entry.loadingMessage }
        switch requirement {
        case .mobile: return "请绑定本人收件手机号"
        case .profile:
            return entry == .taobao ? "淘宝暂未查到驿站档案" : "菜鸟暂未查到驿站档案"
        case .checkWeb: return "请在菜鸟网页查看出库码"
        case .verification: return "菜鸟要求验证当前账号"
        case .authorization: return "请先确认菜鸟取件授权"
        case nil: return entry.title
        }
    }
}

/// Native identity code ViewModel with 1:1 Android `IdCodeViewModel.kt` behavior:
/// - In-memory per-entry cache (Taobao & Cainiao strictly separated, never persisted to disk)
/// - Anti-race selection token & account capturedAt guards
/// - Foreground expiry eviction + manual refresh retention + background zero-polling
/// - Cainiao native-first -> warm retained inline web fallback on `NeedActivate`
@MainActor
@Observable
final class PickupIdentityViewModel {
    private struct CachedIdentityCode {
        let ownerCapturedAt: Int64
        let code: IdentityCode
        let deadline: Int64
    }

    private struct InlineStation: Equatable {
        let owner: Int64
        let requirement: StationRequirement

        func asState() -> IdentityCodeUiState {
            IdentityCodeUiState(
                entry: .cainiao,
                loggedIn: true,
                requirement: requirement,
                error: requirement.instructions(for: .cainiao)
            )
        }
    }

    private(set) var state: IdentityCodeUiState
    private(set) var loginStates: [PickupPlatform: PlatformLoginState]

    @ObservationIgnored private let registry: PickupPlatformRegistry
    @ObservationIgnored private let session: PickupSessionRepository
    @ObservationIgnored private let choiceModel: PickupIdentityModel
    @ObservationIgnored private let nowMs: @MainActor () -> Int64
    @ObservationIgnored private let sleepMs: @MainActor (Int64) async throws -> Void

    @ObservationIgnored private var isVisible = false
    @ObservationIgnored private var useInlineCainiao = true
    @ObservationIgnored private var selectionToken: UInt64 = 0
    @ObservationIgnored private var refreshRequestedToken: UInt64?
    @ObservationIgnored private var refreshNoticeSeq: Int64 = 0
    @ObservationIgnored private var manuallySelected = false
    @ObservationIgnored private var awaitingLogin = false
    @ObservationIgnored private var seenTaobao: PickupCredential?
    @ObservationIgnored private var webForSelection: Int64?
    @ObservationIgnored private var lastSeenAccounts: [PickupPlatform: Int64] = [:]
    @ObservationIgnored private var cachedCodes: [IdentityEntry: CachedIdentityCode] = [:]
    @ObservationIgnored private var inlineStation: InlineStation?

    @ObservationIgnored private nonisolated let tasks = PickupTaskBag()

    private var activeTask: Task<Void, Never>? {
        get { tasks.task(forKey: "active") }
        set { tasks.set(newValue, forKey: "active") }
    }
    private var sessionStreamTask: Task<Void, Never>? {
        get { tasks.task(forKey: "sessionStream") }
        set { tasks.set(newValue, forKey: "sessionStream") }
    }

    var stationAccount: Int64? {
        session.credential(for: .taobao)?.capturedAt
    }

    init(
        registry: PickupPlatformRegistry,
        session: PickupSessionRepository,
        choiceModel: PickupIdentityModel,
        nowMs: (@MainActor () -> Int64)? = nil,
        sleepMs: (@MainActor (Int64) async throws -> Void)? = nil
    ) {
        self.registry = registry
        self.session = session
        self.choiceModel = choiceModel
        self.nowMs = nowMs ?? { PickupClock.nowMs() }
        self.sleepMs = sleepMs ?? { ms in
            try await Task.sleep(for: .milliseconds(ms))
        }
        self.loginStates = session.loginStates
        self.seenTaobao = session.credential(for: .taobao)
        self.lastSeenAccounts = session.credentials.mapValues(\.capturedAt)
        self.state = IdentityCodeUiState(
            entry: choiceModel.selected,
            enabledEntries: choiceModel.visibleEntries,
            defaultEntry: choiceModel.choice.defaultEntry
        )
        startObservingSession()
    }

    convenience init(graph: PickupGraph, choiceModel: PickupIdentityModel) {
        self.init(registry: graph.registry, session: graph.session, choiceModel: choiceModel)
    }

    deinit {
        tasks.cancelAll()
    }

    func activate(useInlineCainiao: Bool = true) {
        self.useInlineCainiao = useInlineCainiao
        applyStoredChoice()
        pruneCache(credentials: session.credentials, loginStates: session.loginStates)

        let accounts = session.credentials
        let enabled = Set(choiceModel.visibleEntries)
        let available = pickupPlatformOrder.filter { platform in
            accounts[platform] != nil
                && session.loginState(for: platform).needRelogin != true
                && entryForPlatform(platform, enabled: enabled) != nil
        }
        let recent = available
            .filter { lastSeenAccounts[$0] != accounts[$0]?.capturedAt }
            .max { (accounts[$0]?.capturedAt ?? 0) < (accounts[$1]?.capturedAt ?? 0) }
        lastSeenAccounts = accounts.mapValues(\.capturedAt)

        let preferred = recent
            ?? (manuallySelected || available.contains(state.entry.platform) ? state.entry.platform : nil)
            ?? available.first
        if let preferred, preferred != state.entry.platform {
            let next = entryForPlatform(preferred, enabled: enabled) ?? IdentityEntry.primary(preferred)
            if enabled.contains(next) {
                manuallySelected = false
                choiceModel.select(next)
                changeEntry(next, forceRestart: false)
            }
        } else if !enabled.contains(state.entry) {
            let fallback = choiceModel.choice.defaultEntry ?? choiceModel.visibleEntries.first ?? .sf
            choiceModel.select(fallback)
            changeEntry(fallback, forceRestart: false)
        }

        isVisible = true
        restartLifecycle(manualRefresh: false)
    }

    func deactivate() {
        isVisible = false
        selectionToken &+= 1
        activeTask?.cancel()
        activeTask = nil
        inlineStation = nil
        pruneCache(credentials: session.credentials, loginStates: session.loginStates)
        state = decorate(IdentityCodeUiState(entry: state.entry))
    }

    func openCainiao() {
        lastSeenAccounts = session.credentials.mapValues(\.capturedAt)
        if !choiceModel.choice.normalized().enabled.contains(.cainiao) {
            setEntryEnabled(.cainiao, enabled: true)
        }
        select(.cainiao)
    }

    func returnFromStationWeb() {
        inlineStation = nil
        webForSelection = nil
        awaitingLogin = false
        seenTaobao = session.credential(for: .taobao)
        session.invalidateVerification(platform: .taobao)
        lastSeenAccounts = session.credentials.mapValues(\.capturedAt)
        manuallySelected = true
        cachedCodes.removeValue(forKey: .cainiao)
        choiceModel.select(.cainiao)
        changeEntry(.cainiao, forceRestart: true, manualRefresh: true)
    }

    @discardableResult
    func consumeStationWeb() -> Bool {
        guard state.offerStationWeb else { return false }
        state.offerStationWeb = false
        return true
    }

    func select(_ entry: IdentityEntry) {
        let enabled = choiceModel.choice.normalized().enabled
        let target = enabled.contains(entry) ? entry : (choiceModel.visibleEntries.first ?? .sf)
        manuallySelected = true
        seenTaobao = session.credential(for: .taobao)
        awaitingLogin = target == .cainiao && seenTaobao == nil
        if target == .cainiao && session.loginState(for: .taobao).needRelogin != true {
            webForSelection = stationAccount
        } else {
            webForSelection = nil
        }
        choiceModel.select(target)
        changeEntry(target, forceRestart: false)
    }

    func setEntryEnabled(_ entry: IdentityEntry, enabled: Bool) {
        let current = choiceModel.choice.normalized()
        if !enabled && current.enabled.count <= 1 { return }
        if !enabled {
            cachedCodes.removeValue(forKey: entry)
            if entry == .cainiao {
                inlineStation = nil
            }
        }
        choiceModel.setEntryEnabled(entry, enabled: enabled)
        if !choiceModel.choice.normalized().enabled.contains(state.entry) {
            select(choiceModel.selected)
        } else {
            state = decorate(state)
        }
    }

    func syncEnabledEntries() {
        let enabled = choiceModel.choice.normalized().enabled
        for entry in IdentityEntry.allCases where !enabled.contains(entry) {
            cachedCodes.removeValue(forKey: entry)
            if entry == .cainiao { inlineStation = nil }
        }
        if !enabled.contains(state.entry) {
            select(choiceModel.selected)
        } else {
            state = decorate(state)
        }
    }

    func refresh() {
        webForSelection = nil
        guard isVisible, !state.loading else { return }
        restartLifecycle(manualRefresh: true)
    }

    func releaseHiddenStation(owner: Int64) {
        if state.entry != .cainiao && inlineStation?.owner == owner {
            inlineStation = nil
            state = decorate(state)
        }
    }

    func cachedCode(for entry: IdentityEntry) -> IdentityCode? {
        validCachedCode(for: entry)?.code
    }

    // MARK: - Private Lifecycle

    private func startObservingSession() {
        sessionStreamTask?.cancel()
        sessionStreamTask = Task { @MainActor [weak self] in
            guard let self else { return }
            for await snapshot in self.session.stateStream() {
                if Task.isCancelled { return }
                let oldState = self.loginStates
                let oldCaptured = self.seenTaobao?.capturedAt
                self.loginStates = snapshot.loginStates
                self.pruneCache(credentials: snapshot.credentials, loginStates: snapshot.loginStates)
                guard self.isVisible else { continue }
                let platform = self.state.entry.platform
                let credChanged = snapshot.credentials[platform]?.capturedAt != self.currentBoundCapturedAt(for: platform)
                let reloginChanged = (oldState[platform]?.needRelogin ?? false) != (snapshot.loginStates[platform]?.needRelogin ?? false)
                let taobaoChanged = platform == .taobao && snapshot.credentials[.taobao]?.capturedAt != oldCaptured
                if credChanged || reloginChanged || taobaoChanged {
                    self.restartLifecycle(manualRefresh: false)
                }
            }
        }
    }

    @ObservationIgnored private var activeBoundCapturedAt: [PickupPlatform: Int64] = [:]

    private func currentBoundCapturedAt(for platform: PickupPlatform) -> Int64? {
        activeBoundCapturedAt[platform]
    }

    private func changeEntry(_ entry: IdentityEntry, forceRestart: Bool, manualRefresh: Bool = false) {
        if entry == state.entry && !forceRestart {
            state = decorate(state)
            return
        }
        pruneCache(credentials: session.credentials, loginStates: session.loginStates)
        let cached = validCachedCode(for: entry)
        let station = (entry == .cainiao) ? inlineStation : nil

        let nextState: IdentityCodeUiState
        if !manualRefresh, let station {
            nextState = station.asState()
        } else if !manualRefresh, let cached {
            nextState = IdentityCodeUiState(
                entry: entry,
                code: cached.code,
                loggedIn: true,
                loading: false,
                seconds: remainingSeconds(cached.deadline - nowMs())
            )
        } else {
            let loggedIn = session.credential(for: entry.platform) != nil
                && session.loginState(for: entry.platform).needRelogin != true
            nextState = IdentityCodeUiState(entry: entry, loggedIn: loggedIn, loading: loggedIn)
        }
        state = decorate(nextState)
        if isVisible {
            restartLifecycle(manualRefresh: manualRefresh)
        }
    }

    private func restartLifecycle(manualRefresh: Bool) {
        selectionToken &+= 1
        let token = selectionToken
        activeTask?.cancel()
        activeTask = nil

        let entry = state.entry
        let platform = entry.platform
        let cred = session.credential(for: platform)
        let expired = session.loginState(for: platform).needRelogin
        activeBoundCapturedAt[platform] = cred?.capturedAt

        let selectedStation = entry == .cainiao
        let newLogin: Bool
        if selectedStation, let cred, !expired, cred.capturedAt != seenTaobao?.capturedAt {
            newLogin = awaitingLogin || StationLease.sameOwner(next: cred, previous: seenTaobao)
        } else {
            newLogin = false
        }
        let capturedAt = cred?.capturedAt
        var allowWeb = selectedStation && capturedAt != nil && (webForSelection == capturedAt || newLogin)
        if selectedStation, let cred {
            seenTaobao = cred
            awaitingLogin = false
        }
        webForSelection = nil

        guard let cred, !expired else {
            evictPlatform(platform)
            state = decorate(IdentityCodeUiState(
                entry: entry,
                loggedIn: false,
                loading: false,
                error: expired ? "登录已失效，请重新登录" : nil
            ))
            return
        }

        if selectedStation && !manualRefresh, let station = inlineStation, station.owner == cred.capturedAt {
            state = decorate(station.asState())
            return
        }

        let initialManual = manualRefresh
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            await self.runEntryLoop(
                entry: entry,
                cred: cred,
                token: token,
                initialManualRefresh: initialManual,
                initialAllowWeb: allowWeb
            )
        }
    }

    private func runEntryLoop(
        entry: IdentityEntry,
        cred: PickupCredential,
        token: UInt64,
        initialManualRefresh: Bool,
        initialAllowWeb: Bool
    ) async {
        let platform = entry.platform
        let capturedAt = cred.capturedAt
        var manualRefresh = initialManualRefresh
        var allowWeb = initialAllowWeb

        func stillSelected() -> Bool {
            isVisible
                && selectionToken == token
                && state.entry == entry
                && session.isCurrent(cred)
                && session.loginState(for: platform).needRelogin != true
                && !Task.isCancelled
        }

        while stillSelected() {
            guard let current = session.credential(for: platform), current.capturedAt == capturedAt else { break }
            let cached = validCachedCode(for: entry, expectedCapturedAt: capturedAt)
            let activeCode: CachedIdentityCode
            var refreshError: String?
            var noticeId = state.refreshNoticeId

            if !manualRefresh, let cached {
                activeCode = cached
                allowWeb = false
            } else {
                let preserved = manualRefresh ? cached : nil
                manualRefresh = false
                let initialRemaining = preserved.map { $0.deadline - nowMs() } ?? 0
                if let preserved, initialRemaining > 0 {
                    state = decorate(IdentityCodeUiState(
                        entry: entry,
                        code: preserved.code,
                        loggedIn: true,
                        loading: true,
                        seconds: remainingSeconds(initialRemaining),
                        refreshNoticeId: noticeId
                    ))
                } else {
                    state = decorate(IdentityCodeUiState(entry: entry, loggedIn: true, loading: true))
                }

                let guardTask: Task<Void, Never>? = preserved.map { oldCode in
                    Task { @MainActor [weak self] in
                        guard let self else { return }
                        while stillSelected() {
                            let left = oldCode.deadline - self.nowMs()
                            if left <= 0 {
                                self.evictIfSame(entry: entry, expected: oldCode)
                                if stillSelected() {
                                    self.state = self.decorate(IdentityCodeUiState(entry: entry, loggedIn: true, loading: true))
                                }
                                return
                            }
                            let secs = self.remainingSeconds(left)
                            self.state = self.decorate(IdentityCodeUiState(
                                entry: entry,
                                code: oldCode.code,
                                loggedIn: true,
                                loading: true,
                                seconds: secs,
                                refreshNoticeId: noticeId
                            ))
                            do {
                                try await self.sleepMs(self.nextTickDelayMs(remainingMs: left, displayedSeconds: secs))
                            } catch {
                                return
                            }
                        }
                    }
                }

                let fetchedResult: Result<IdentityCode, Error>
                do {
                    guard let adapter = registry.adapter(for: platform) else {
                        throw PlatformError.parseFailed(platform: platform, detail: "平台适配器未就绪")
                    }
                    let fetched: IdentityCode
                    if entry == .cainiao {
                        guard let provider = adapter as? any CainiaoOutboundProvider else {
                            throw PlatformError.parseFailed(platform: platform, detail: "当前版本不支持菜鸟出库码")
                        }
                        fetched = try await provider.fetchCainiaoOutbound(cred: current)
                    } else {
                        fetched = try await adapter.fetchIdentityCode(cred: current)
                    }
                    fetchedResult = .success(fetched)
                } catch {
                    fetchedResult = .failure(error)
                }
                guardTask?.cancel()
                guard stillSelected() else { return }

                switch fetchedResult {
                case .failure(let failure):
                    if failure is CancellationError { return }
                    if case PlatformError.needRelogin = failure {
                        evictPlatform(platform)
                        session.markChecked(current, alive: false)
                        state = decorate(IdentityCodeUiState(
                            entry: entry,
                            loggedIn: false,
                            loading: false,
                            error: "登录已失效，请重新登录"
                        ))
                        return
                    }
                    if case PlatformError.needActivate(_, _, let requirement) = failure {
                        cachedCodes.removeValue(forKey: entry)
                        if entry == .cainiao && useInlineCainiao {
                            inlineStation = InlineStation(owner: capturedAt, requirement: requirement)
                        }
                        let offerWeb = allowWeb
                            && !useInlineCainiao
                            && (requirement == .checkWeb || requirement == .verification)
                        state = decorate(IdentityCodeUiState(
                            entry: entry,
                            loggedIn: true,
                            loading: false,
                            error: platform == .taobao ? requirement.instructions(for: entry) : "请在官方应用完成取件授权",
                            requirement: platform == .taobao ? requirement : nil,
                            offerStationWeb: offerWeb
                        ))
                        return
                    }

                    let message: String
                    switch failure {
                    case PlatformError.parseFailed:
                        message = "平台暂未提供可用的\(entry.title)，请稍后重试。"
                    case PlatformError.rateLimited:
                        message = "请求过于频繁，请稍后再试"
                    default:
                        message = "获取身份码失败，请检查网络后刷新"
                    }

                    if let preserved, nowMs() < preserved.deadline {
                        activeCode = preserved
                        refreshError = message
                        refreshNoticeSeq &+= 1
                        noticeId = refreshNoticeSeq
                    } else {
                        if let preserved { evictIfSame(entry: entry, expected: preserved) }
                        state = decorate(IdentityCodeUiState(
                            entry: entry,
                            loggedIn: true,
                            loading: false,
                            error: message
                        ))
                        return
                    }

                case .success(let code):
                    allowWeb = false
                    let now = nowMs()
                    let isInvalid = code.platform != platform
                        || !canRenderIdentityCode(code.content, type: code.type)
                        || (code.expireAt ?? Int64.max) <= now
                    if isInvalid {
                        let message = "身份码无效或已过期，请手动刷新"
                        if let preserved, now < preserved.deadline {
                            activeCode = preserved
                            refreshError = message
                            refreshNoticeSeq &+= 1
                            noticeId = refreshNoticeSeq
                        } else {
                            if let preserved { evictIfSame(entry: entry, expected: preserved) }
                            state = decorate(IdentityCodeUiState(
                                entry: entry,
                                loggedIn: true,
                                loading: false,
                                error: message
                            ))
                            return
                        }
                    } else {
                        if platform == .sf {
                            if current.extra["staticSeg"] == nil {
                                rememberSfSegment(cred: current, code: code)
                            }
                        } else {
                            session.markChecked(current, alive: true)
                        }
                        let deadline = code.expireAt ?? (now + 180_000)
                        if entry == .cainiao { inlineStation = nil }
                        let cachedItem = CachedIdentityCode(ownerCapturedAt: capturedAt, code: code, deadline: deadline)
                        cachedCodes[entry] = cachedItem
                        activeCode = cachedItem
                    }
                }
            }

            // Countdown loop strictly gated on stillSelected()
            while stillSelected() {
                let remaining = activeCode.deadline - nowMs()
                if remaining <= 0 {
                    evictIfSame(entry: entry, expected: activeCode)
                    if stillSelected() {
                        state = decorate(IdentityCodeUiState(entry: entry, loggedIn: true, loading: false))
                    }
                    break
                }
                let secs = remainingSeconds(remaining)
                state = decorate(IdentityCodeUiState(
                    entry: entry,
                    code: activeCode.code,
                    loggedIn: true,
                    loading: false,
                    error: refreshError,
                    seconds: secs,
                    refreshNoticeId: noticeId
                ))
                do {
                    try await sleepMs(nextTickDelayMs(remainingMs: remaining, displayedSeconds: secs))
                } catch {
                    return
                }
            }
        }
    }

    // MARK: - Cache & State Helpers

    private func pruneCache(
        credentials: [PickupPlatform: PickupCredential],
        loginStates: [PickupPlatform: PlatformLoginState]
    ) {
        if let station = inlineStation {
            let taobaoCred = credentials[.taobao]
            let relogin = loginStates[.taobao]?.needRelogin == true
            let cainiaoEnabled = choiceModel.choice.normalized().enabled.contains(.cainiao)
            if taobaoCred?.capturedAt != station.owner || relogin || !cainiaoEnabled {
                inlineStation = nil
                state = decorate(state)
            }
        }
        let now = nowMs()
        for (entry, cached) in Array(cachedCodes) {
            let cred = credentials[entry.platform]
            let relogin = loginStates[entry.platform]?.needRelogin == true
            if cred == nil || relogin || cred?.capturedAt != cached.ownerCapturedAt || cached.deadline <= now {
                cachedCodes.removeValue(forKey: entry)
            }
        }
    }

    private func validCachedCode(for entry: IdentityEntry, expectedCapturedAt: Int64? = nil) -> CachedIdentityCode? {
        guard let cached = cachedCodes[entry] else { return nil }
        let cred = session.credential(for: entry.platform)
        let relogin = session.loginState(for: entry.platform).needRelogin
        let ownerOk = cred != nil
            && !relogin
            && cred?.capturedAt == cached.ownerCapturedAt
            && (expectedCapturedAt == nil || expectedCapturedAt == cached.ownerCapturedAt)
        if !ownerOk || cached.deadline <= nowMs() {
            cachedCodes.removeValue(forKey: entry)
            return nil
        }
        return cached
    }

    private func evictPlatform(_ platform: PickupPlatform) {
        if platform == .taobao { inlineStation = nil }
        for entry in Array(cachedCodes.keys) where entry.platform == platform {
            cachedCodes.removeValue(forKey: entry)
        }
    }

    private func evictIfSame(entry: IdentityEntry, expected: CachedIdentityCode) {
        if let current = cachedCodes[entry],
           current.ownerCapturedAt == expected.ownerCapturedAt,
           current.code == expected.code,
           current.deadline == expected.deadline {
            cachedCodes.removeValue(forKey: entry)
        }
    }

    private func applyStoredChoice() {
        let enabled = choiceModel.choice.normalized().enabled
        state = decorate(state)
        if !enabled.contains(state.entry) {
            let fallback = choiceModel.choice.defaultEntry ?? choiceModel.visibleEntries.first ?? .sf
            manuallySelected = true
            choiceModel.select(fallback)
            changeEntry(fallback, forceRestart: false)
        }
    }

    private func decorate(_ base: IdentityCodeUiState) -> IdentityCodeUiState {
        var copy = base
        let normalized = choiceModel.choice.normalized()
        copy.enabledEntries = normalized.orderedEnabled()
        copy.defaultEntry = normalized.defaultEntry
        copy.inlineCainiaoOwner = inlineStation?.owner
        return copy
    }

    private func entryForPlatform(_ platform: PickupPlatform, enabled: Set<IdentityEntry>) -> IdentityEntry? {
        let primary = IdentityEntry.primary(platform)
        if enabled.contains(primary) { return primary }
        if platform == .taobao && enabled.contains(.cainiao) { return .cainiao }
        return nil
    }

    private func remainingSeconds(_ remainingMs: Int64) -> Int64 {
        guard remainingMs > 0 else { return 0 }
        return 1 + (remainingMs - 1) / 1_000
    }

    private func nextTickDelayMs(remainingMs: Int64, displayedSeconds: Int64) -> Int64 {
        max(1, remainingMs - (displayedSeconds - 1) * 1_000)
    }

    private func rememberSfSegment(cred: PickupCredential, code: IdentityCode) {
        guard let range = code.content.range(of: SfAdapter.acs) else { return }
        let seg = String(code.content[range.upperBound...])
        if seg.count == 10 {
            session.rememberSfSegment(cred, segment: seg)
        }
    }
}
