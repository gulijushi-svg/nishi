import Foundation

/// 账号入口与驿站出码入口。菜鸟单独出码，不重复保存淘宝账号。
enum IdentityEntry: String, CaseIterable, Identifiable, Codable, Hashable {
    case sf
    case taobao
    case cainiao
    case pdd

    var id: String { rawValue }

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
        if !current.enabled.contains(entry) {
            current.enabled.insert(entry)
        }
        current.defaultEntry = entry
        choice = current.normalized()
        store.save(choice)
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
