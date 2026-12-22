import CoreGraphics
import Foundation
import NishiCore
import Observation

/// 账号入口与驿站出码入口。菜鸟单独出码，不重复保存淘宝账号。
enum IdentityEntry: String, CaseIterable, Identifiable, Codable, Hashable, Sendable {
    case sf
    case taobao
    case cainiao
    case pdd

    var id: String { rawValue }

    var platform: PickupPlatform {
        switch self {
        case .sf: return .sf
        case .taobao, .cainiao: return .taobao
        case .pdd: return .pdd
        }
    }

    static func primary(_ platform: PickupPlatform) -> IdentityEntry {
        switch platform {
        case .sf: return .sf
        case .taobao: return .taobao
        case .pdd: return .pdd
        }
    }

    var label: String {
        switch self {
        case .sf: return "顺丰"
        case .taobao: return "淘宝"
        case .cainiao: return "菜鸟"
        case .pdd: return "拼多多"
        }
    }

    var title: String {
        switch self {
        case .sf: return "顺丰身份码"
        case .taobao: return "淘宝身份码"
        case .cainiao: return "菜鸟出库码"
        case .pdd: return "拼多多身份码"
        }
    }

    var loadingMessage: String {
        switch self {
        case .cainiao: return "正在获取菜鸟驿站身份码"
        default: return "正在获取\(title)"
        }
    }

    /// 官方身份码页。顺丰没有可嵌入的公开网页。
    var officialPage: URL? {
        switch self {
        case .cainiao:
            return URL(string: "https://page.cainiao.com/cn-app-web/identity-code/index.html#/")
        case .taobao:
            return URL(string: "https://pages-fast.m.taobao.com/wow/z/uniapp/1100410/last-mile-fe/m-end-identity-code/home")
        case .pdd:
            return URL(string: "https://m.pinduoduo.net/mdkd/package?tab=ID_CODE")
        case .sf:
            return nil
        }
    }

    var officialAppDestinationID: String? {
        switch self {
        case .cainiao: return "cainiao-code"
        case .taobao: return "taobao-code"
        case .pdd: return "pdd-code"
        case .sf: return nil
        }
    }

    var subtitleWhenIdle: String {
        switch self {
        case .cainiao: return "可用网页"
        case .sf: return "需顺丰 App"
        default: return "官方网页"
        }
    }
}

struct IdentityChoice: Equatable {
    var enabled: Set<IdentityEntry>
    var defaultEntry: IdentityEntry?

    init(enabled: Set<IdentityEntry> = Set(IdentityEntry.allCases), defaultEntry: IdentityEntry? = nil) {
        self.enabled = enabled
        self.defaultEntry = defaultEntry
    }

    func normalized() -> IdentityChoice {
        let enabledSafe = enabled.isEmpty ? Set(IdentityEntry.allCases) : enabled
        let defaultSafe = defaultEntry.flatMap { enabledSafe.contains($0) ? $0 : nil }
        return IdentityChoice(enabled: enabledSafe, defaultEntry: defaultSafe)
    }

    func orderedEnabled() -> [IdentityEntry] {
        let enabledSafe = normalized().enabled
        return IdentityEntry.allCases.filter { enabledSafe.contains($0) }
    }
}

protocol IdentityPreferenceStoring: AnyObject {
    func load() -> IdentityChoice
    func save(_ choice: IdentityChoice)
}

final class MemoryIdentityPreferenceStore: IdentityPreferenceStoring {
    private var value: IdentityChoice

    init(_ initial: IdentityChoice = IdentityChoice()) {
        value = initial.normalized()
    }

    func load() -> IdentityChoice { value }

    func save(_ choice: IdentityChoice) {
        value = choice.normalized()
    }
}

final class DeviceIdentityPreferenceStore: IdentityPreferenceStoring {
    static let shared = DeviceIdentityPreferenceStore()

    private let defaults: UserDefaults
    private let enabledKey = "nishi.identity.enabled"
    private let defaultKey = "nishi.identity.default"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func load() -> IdentityChoice {
        let names = defaults.stringArray(forKey: enabledKey) ?? []
        let enabled = Set(names.compactMap(IdentityEntry.init(rawValue:)))
        let defaultEntry = defaults.string(forKey: defaultKey).flatMap(IdentityEntry.init(rawValue:))
        return IdentityChoice(
            enabled: enabled.isEmpty ? Set(IdentityEntry.allCases) : enabled,
            defaultEntry: defaultEntry
        ).normalized()
    }

    func save(_ choice: IdentityChoice) {
        let next = choice.normalized()
        defaults.set(next.orderedEnabled().map(\.rawValue), forKey: enabledKey)
        defaults.set(next.defaultEntry?.rawValue, forKey: defaultKey)
    }
}

@Observable
final class PickupIdentityModel {
    private let store: IdentityPreferenceStoring
    var choice: IdentityChoice
    var selected: IdentityEntry

    init(store: IdentityPreferenceStoring = DeviceIdentityPreferenceStore.shared) {
        self.store = store
        if PickupIdentityLaunch.resetIdentity {
            store.save(IdentityChoice())
        }
        let loaded = store.load().normalized()
        choice = loaded
        selected = loaded.defaultEntry ?? loaded.orderedEnabled().first ?? .sf
    }

    var visibleEntries: [IdentityEntry] { choice.orderedEnabled() }

    func select(_ entry: IdentityEntry) {
        let enabled = choice.normalized().enabled
        let target = enabled.contains(entry) ? entry : (choice.orderedEnabled().first ?? .sf)
        selected = target
        persistDefault(target)
    }

    func setEntryEnabled(_ entry: IdentityEntry, enabled: Bool) {
        var current = choice.normalized()
        if !enabled && current.enabled.count <= 1 { return }
        if enabled {
            current.enabled.insert(entry)
        } else {
            current.enabled.remove(entry)
        }
        if let currentDefault = current.defaultEntry, !current.enabled.contains(currentDefault) {
            current.defaultEntry = IdentityEntry.allCases.first { current.enabled.contains($0) }
        }
        choice = current.normalized()
        store.save(choice)
        if !choice.enabled.contains(selected) {
            select(IdentityEntry.allCases.first { choice.enabled.contains($0) } ?? .sf)
        }
    }

    private func persistDefault(_ entry: IdentityEntry) {
        var current = choice.normalized()
        if current.defaultEntry == entry && current.enabled.contains(entry) { return }
        if !current.enabled.contains(entry) {
            current.enabled.insert(entry)
        }
        current.defaultEntry = entry
        choice = current.normalized()
        store.save(choice)
    }
}

/// Shared layout calculations for the identity-code card, platform picker, and action bar.
enum PickupIdentityLayout {
    static let minimumCardHeight: CGFloat = 260
    static let maximumCardHeight: CGFloat = 420

    static func pickerColumns(entryCount: Int, availableWidth: CGFloat, fontScale: CGFloat) -> Int {
        guard entryCount > 1 else { return 1 }
        let clampedScale = min(max(fontScale, 1), 2)
        if entryCount <= 4 && clampedScale < 1.3 && availableWidth >= 320 * min(clampedScale, 1.35) {
            return entryCount
        }
        return 2
    }

    static func pickerRows(entryCount: Int, columns: Int) -> Int {
        guard entryCount > 1 else { return 0 }
        let safeColumns = max(columns, 1)
        return (entryCount + safeColumns - 1) / safeColumns
    }

    static func cardHeight(viewportHeight: CGFloat, pickerRows: Int, fontScale: CGFloat) -> CGFloat {
        let scale = min(max(fontScale, 1), 2)
        let heading: CGFloat = 44 * scale
        let picker: CGFloat = pickerRows > 0
            ? CGFloat(pickerRows) * (28 + 30 * scale) + CGFloat(max(pickerRows - 1, 0)) * 8 + 16
            : 8
        let actions: CGFloat = 12 + 46 + 12 + 20 + 24
        let available = viewportHeight - heading - picker - actions
        let clamped = min(max(available, minimumCardHeight), maximumCardHeight)
        // Reserve extra vertical room at large Dynamic Type sizes so barcodes are never squished.
        return max(clamped, minimumCardHeight + (scale - 1) * 96)
    }

    static func usesCompactHeader(availableWidth: CGFloat, fontScale: CGFloat) -> Bool {
        availableWidth < 250 * min(max(fontScale, 1), 2)
    }

    static func usesCompactActions(availableWidth: CGFloat, fontScale: CGFloat) -> Bool {
        availableWidth < 317 * min(max(fontScale, 1), 2)
    }
}

enum IdentityCodeFormat: String, Equatable, Hashable, Sendable {
    case barcode
    case qr
}

struct PickupIdentityCode: Equatable, Sendable {
    let entry: IdentityEntry
    let content: String
    let defaultFormat: IdentityCodeFormat
    let expiresAtMs: Int64

    var supportsBarcode: Bool {
        PickupBarcodeRenderer.canRender(content, format: .barcode)
    }

    func resolvedFormat(preferredBarcode: Bool) -> IdentityCodeFormat {
        guard supportsBarcode else { return .qr }
        return preferredBarcode ? .barcode : .qr
    }
}

/// Manages in-memory native/demo identity codes with strict selection and account guards.
/// Codes are never persisted to disk and are evicted immediately on expiry, hide, logout, or exit.
@MainActor
@Observable
final class PickupIdentityCodeController {
    typealias Clock = @MainActor () -> Int64
    typealias Fetcher = @MainActor (IdentityEntry) async throws -> PickupIdentityCode
    typealias Sleeper = @MainActor (Int64) async throws -> Void

    private(set) var entry: IdentityEntry
    private(set) var code: PickupIdentityCode?
    private(set) var remainingSeconds: Int = 0
    private(set) var isLoading: Bool = false
    private(set) var error: String?
    private(set) var accountEpoch: UInt64 = 0

    @ObservationIgnored private var cachedCodes: [IdentityEntry: PickupIdentityCode] = [:]
    @ObservationIgnored private var selectionToken: UInt64 = 0
    @ObservationIgnored private var isActive = false
    @ObservationIgnored private var activeTask: Task<Void, Never>?
    @ObservationIgnored private let nowMs: Clock
    @ObservationIgnored private let sleepMs: Sleeper
    @ObservationIgnored private let fetcher: Fetcher

    init(
        initialEntry: IdentityEntry = .sf,
        nowMs: Clock? = nil,
        sleepMs: Sleeper? = nil,
        fetcher: @escaping Fetcher
    ) {
        self.entry = initialEntry
        self.nowMs = nowMs ?? { Int64(Date().timeIntervalSince1970 * 1000) }
        self.sleepMs = sleepMs ?? { ms in
            try await Task.sleep(for: .milliseconds(ms))
        }
        self.fetcher = fetcher
    }

    static func makeDemoController(initialEntry: IdentityEntry = .sf) -> PickupIdentityCodeController {
        PickupIdentityCodeController(initialEntry: initialEntry) { entry in
            if entry == .cainiao && PickupIdentityLaunch.slowCainiao {
                try await Task.sleep(for: .seconds(60))
                throw CancellationError()
            }
            try await Task.sleep(for: .milliseconds(250))
            let now = Int64(Date().timeIntervalSince1970 * 1000)
            return PickupIdentityCode(
                entry: entry,
                content: "DEMO-\(entry.rawValue.uppercased())-NOT-VALID",
                defaultFormat: .barcode,
                expiresAtMs: now + 180_000
            )
        }
    }

    func activate(entry target: IdentityEntry, accountEpoch epoch: UInt64 = 0) {
        if accountEpoch != epoch {
            accountEpoch = epoch
            cachedCodes.removeAll()
        }
        isActive = true
        select(target)
    }

    func deactivate() {
        isActive = false
        selectionToken &+= 1
        activeTask?.cancel()
        activeTask = nil
        cachedCodes.removeAll()
        code = nil
        remainingSeconds = 0
        isLoading = false
        error = nil
    }

    func invalidateAccount(epoch: UInt64) {
        accountEpoch = epoch
        selectionToken &+= 1
        activeTask?.cancel()
        activeTask = nil
        cachedCodes.removeAll()
        code = nil
        remainingSeconds = 0
        isLoading = false
        error = nil
    }

    func evict(_ target: IdentityEntry) {
        cachedCodes.removeValue(forKey: target)
        if entry == target {
            selectionToken &+= 1
            activeTask?.cancel()
            activeTask = nil
            code = nil
            remainingSeconds = 0
            isLoading = false
            error = nil
        }
    }

    func select(_ next: IdentityEntry) {
        selectionToken &+= 1
        activeTask?.cancel()
        activeTask = nil
        pruneExpired()
        entry = next
        error = nil

        if let cached = validCachedCode(for: next) {
            code = cached
            remainingSeconds = secondsLeft(until: cached.expiresAtMs)
            isLoading = false
            if isActive {
                startLifecycle(for: next, token: selectionToken, epoch: accountEpoch, forceRefresh: false)
            }
        } else {
            code = nil
            remainingSeconds = 0
            isLoading = isActive
            if isActive {
                startLifecycle(for: next, token: selectionToken, epoch: accountEpoch, forceRefresh: false)
            }
        }
    }

    func refresh() {
        guard isActive else { return }
        selectionToken &+= 1
        activeTask?.cancel()
        activeTask = nil
        pruneExpired()
        error = nil
        if let current = validCachedCode(for: entry) {
            code = current
            remainingSeconds = secondsLeft(until: current.expiresAtMs)
        } else {
            code = nil
            remainingSeconds = 0
        }
        isLoading = true
        startLifecycle(for: entry, token: selectionToken, epoch: accountEpoch, forceRefresh: true)
    }

    func cachedCode(for target: IdentityEntry) -> PickupIdentityCode? {
        validCachedCode(for: target)
    }

    private func stillSelected(entry target: IdentityEntry, token: UInt64, epoch: UInt64) -> Bool {
        isActive && entry == target && selectionToken == token && accountEpoch == epoch && !Task.isCancelled
    }

    private func pruneExpired() {
        let currentNow = nowMs()
        cachedCodes = cachedCodes.filter { $0.value.expiresAtMs > currentNow }
    }

    private func validCachedCode(for target: IdentityEntry) -> PickupIdentityCode? {
        guard let candidate = cachedCodes[target], candidate.expiresAtMs > nowMs() else {
            cachedCodes.removeValue(forKey: target)
            return nil
        }
        return candidate
    }

    private func secondsLeft(until expiresAtMs: Int64) -> Int {
        let diff = expiresAtMs - nowMs()
        guard diff > 0 else { return 0 }
        return Int((diff + 999) / 1000)
    }

    private func evictIfSame(_ target: IdentityEntry, _ candidate: PickupIdentityCode) {
        if cachedCodes[target] == candidate {
            cachedCodes.removeValue(forKey: target)
        }
    }

    private func startLifecycle(for target: IdentityEntry, token: UInt64, epoch: UInt64, forceRefresh: Bool) {
        let initialForce = forceRefresh
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            var mustFetch = initialForce
            while self.stillSelected(entry: target, token: token, epoch: epoch) {
                let activeCode: PickupIdentityCode
                if !mustFetch, let cached = self.validCachedCode(for: target) {
                    activeCode = cached
                    self.code = cached
                    self.remainingSeconds = self.secondsLeft(until: cached.expiresAtMs)
                    self.isLoading = false
                    self.error = nil
                } else {
                    mustFetch = false
                    let preserved = self.validCachedCode(for: target)
                    self.isLoading = true
                    let guardTask: Task<Void, Never>? = preserved.map { oldCode in
                        Task { @MainActor [weak self] in
                            guard let self else { return }
                            while self.stillSelected(entry: target, token: token, epoch: epoch) {
                                let left = oldCode.expiresAtMs - self.nowMs()
                                if left <= 0 {
                                    self.evictIfSame(target, oldCode)
                                    if self.stillSelected(entry: target, token: token, epoch: epoch), self.code == oldCode {
                                        self.code = nil
                                        self.remainingSeconds = 0
                                    }
                                    return
                                }
                                if self.code == oldCode {
                                    self.remainingSeconds = Int((left + 999) / 1000)
                                }
                                do {
                                    try await self.sleepMs(min(1_000, max(1, left)))
                                } catch {
                                    return
                                }
                            }
                        }
                    }
                    let fetchedResult: Result<PickupIdentityCode, Error>
                    do {
                        let fetched = try await self.fetcher(target)
                        fetchedResult = .success(fetched)
                    } catch {
                        fetchedResult = .failure(error)
                    }
                    guardTask?.cancel()
                    guard self.stillSelected(entry: target, token: token, epoch: epoch) else { return }

                    switch fetchedResult {
                    case .success(let fetched):
                        self.cachedCodes[target] = fetched
                        activeCode = fetched
                        self.code = fetched
                        self.remainingSeconds = self.secondsLeft(until: fetched.expiresAtMs)
                        self.isLoading = false
                        self.error = nil
                    case .failure(let failure):
                        if failure is CancellationError { return }
                        self.isLoading = false
                        self.error = failure.localizedDescription
                        if let stillValid = self.validCachedCode(for: target) {
                            self.code = stillValid
                            self.remainingSeconds = self.secondsLeft(until: stillValid.expiresAtMs)
                        } else {
                            self.code = nil
                            self.remainingSeconds = 0
                        }
                        return
                    }
                }

                // Countdown loop guarded strictly on stillSelected.
                while self.stillSelected(entry: target, token: token, epoch: epoch) {
                    let remainingMs = activeCode.expiresAtMs - self.nowMs()
                    if remainingMs <= 0 {
                        self.evictIfSame(target, activeCode)
                        if self.stillSelected(entry: target, token: token, epoch: epoch) {
                            self.code = nil
                            self.remainingSeconds = 0
                            self.isLoading = true
                        }
                        break
                    }
                    self.remainingSeconds = Int((remainingMs + 999) / 1000)
                    do {
                        try await self.sleepMs(min(1_000, max(1, remainingMs)))
                    } catch {
                        return
                    }
                }
            }
        }
    }
}

enum PickupIdentityWeb {
    static func host(of raw: String) -> String? {
        guard !raw.contains("\\"), raw.unicodeScalars.allSatisfy({ !CharacterSet.controlCharacters.contains($0) }) else {
            return nil
        }
        guard let url = URL(string: raw),
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return nil
        }
        guard components.scheme?.lowercased() == "https",
              components.user == nil, components.password == nil,
              components.port == nil || components.port == 443,
              let host = components.host?.lowercased(), !host.isEmpty else {
            return nil
        }
        return host
    }

    static func isAllowedHost(_ host: String, for entry: IdentityEntry) -> Bool {
        switch entry {
        case .cainiao, .taobao:
            return matches(host, suffixes: ["taobao.com", "tmall.com", "cainiao.com", "alibaba.com", "alipay.com"])
        case .pdd:
            return matches(host, suffixes: ["pinduoduo.com", "pinduoduo.net", "yangkeduo.com"])
        case .sf:
            return false
        }
    }

    static func allowsNavigation(_ raw: String, for entry: IdentityEntry) -> Bool {
        guard let host = host(of: raw) else { return false }
        return isAllowedHost(host, for: entry)
    }

    static func isCainiaoIdentityPage(_ raw: String) -> Bool {
        guard host(of: raw) == "page.cainiao.com",
              let url = URL(string: raw) else { return false }
        return url.path == "/cn-app-web/identity-code/index.html"
    }

    private static func matches(_ host: String, suffixes: [String]) -> Bool {
        suffixes.contains { host == $0 || host.hasSuffix(".\($0)") }
    }
}

enum PickupIdentityLaunch {
    static var arguments: [String] { ProcessInfo.processInfo.arguments }

    static var slowCainiao: Bool { arguments.contains("-slow-cainiao") }

    static var openIdentityTab: Bool { arguments.contains("-pickup-identity") }

    static var resetIdentity: Bool { arguments.contains("-reset-identity") }

    /// Simulator verification can load official pages while the rest of the app stays in demo mode.
    static var liveIdentity: Bool { arguments.contains("-live-identity") }
}
