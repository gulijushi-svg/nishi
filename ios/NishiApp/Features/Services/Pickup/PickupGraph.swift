import Foundation
import NishiCore
import SwiftUI

/// Thread-safe task cancellation bag safe to drain from `deinit` in Swift 6 `@MainActor` classes.
final class PickupTaskBag: @unchecked Sendable {
    private let lock = NSLock()
    private var tasks: [String: Task<Void, Never>] = [:]

    func set(_ task: Task<Void, Never>?, forKey key: String) {
        let previous: Task<Void, Never>? = lock.withLock {
            let old = tasks[key]
            if let task {
                tasks[key] = task
            } else {
                tasks.removeValue(forKey: key)
            }
            return old
        }
        previous?.cancel()
    }

    func task(forKey key: String) -> Task<Void, Never>? {
        lock.withLock { tasks[key] }
    }

    func cancel(forKey key: String) {
        let removed: Task<Void, Never>? = lock.withLock {
            tasks.removeValue(forKey: key)
        }
        removed?.cancel()
    }

    func cancelAll() {
        let all: [Task<Void, Never>] = lock.withLock {
            let values = Array(tasks.values)
            tasks.removeAll()
            return values
        }
        for task in all {
            task.cancel()
        }
    }
}

/// Bundled resource locator for `NishiApp/Resources/Pickup/` (works in app, sideload, and hosted tests).
enum PickupBundleResources {
    static let subdirectory = "Pickup"

    static func url(forResource name: String, withExtension ext: String, bundle: Bundle = .main) -> URL? {
        if let url = bundle.url(forResource: name, withExtension: ext, subdirectory: subdirectory) {
            return url
        }
        if let url = bundle.url(forResource: name, withExtension: ext) {
            return url
        }
        if bundle !== Bundle.main {
            if let url = Bundle.main.url(forResource: name, withExtension: ext, subdirectory: subdirectory) {
                return url
            }
            if let url = Bundle.main.url(forResource: name, withExtension: ext) {
                return url
            }
        }
        return nil
    }

    static func readText(named name: String, withExtension ext: String, bundle: Bundle = .main) throws -> String {
        guard let url = url(forResource: name, withExtension: ext, bundle: bundle) else {
            throw PickupTransportError("缺少内置快递资源文件：\(name).\(ext)")
        }
        return try String(contentsOf: url, encoding: .utf8)
    }
}

/// Platform accent colors matching Android `PickupBrand.kt`.
enum PickupBrand {
    static func color(for platform: PickupPlatform, dark: Bool) -> Color {
        switch platform {
        case .pdd:
            return dark
                ? Color(red: 1.0, green: 0x9D / 255.0, blue: 0x96 / 255.0)
                : Color(red: 0xB4 / 255.0, green: 0x23 / 255.0, blue: 0x1B / 255.0)
        case .taobao:
            return dark
                ? Color(red: 1.0, green: 0xB3 / 255.0, blue: 0x6F / 255.0)
                : Color(red: 0xA9 / 255.0, green: 0x47 / 255.0, blue: 0.0)
        case .sf:
            return dark
                ? Color(red: 0x8A / 255.0, green: 0xB4 / 255.0, blue: 0xF8 / 255.0)
                : Color(red: 0.0, green: 0x39 / 255.0, blue: 0x6F / 255.0)
        }
    }
}

/// In-memory credential store for demo mode and tests (never touches device Keychain).
final class InMemoryPickupCredentialStore: PickupCredentialStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var records: [String: SavedPickupCredential] = [:]
    private var warning: String?

    init(initial: [SavedPickupCredential] = [], warning: String? = nil) {
        for item in initial {
            records[item.platform] = item
        }
        self.warning = warning
    }

    func save(_ cred: SavedPickupCredential) throws {
        lock.withLock {
            records[cred.platform] = cred
        }
    }

    func load(platform: String) -> SavedPickupCredential? {
        lock.withLock {
            records[platform]
        }
    }

    func clear(platform: String) {
        lock.withLock {
            _ = records.removeValue(forKey: platform)
        }
    }

    func consumeStorageWarning() -> String? {
        lock.withLock {
            let current = warning
            warning = nil
            return current
        }
    }
}

/// Complete pickup dependency graph, cleanly isolating real device storage vs offline demo mode.
final class PickupGraph: @unchecked Sendable {
    let isDemo: Bool
    let credentialStore: any PickupCredentialStoring
    let localStore: any ExpressLocalStoring
    let session: PickupSessionRepository
    let antiContent: any PddAntiContentProviding
    let sfAdapter: any PlatformAdapter
    let taobaoAdapter: any PlatformAdapter
    let pddAdapter: any PlatformAdapter
    let registry: PickupPlatformRegistry
    let pddQrClient: PddQrClient

    init(
        isDemo: Bool,
        credentialStore: any PickupCredentialStoring,
        localStore: any ExpressLocalStoring,
        session: PickupSessionRepository,
        antiContent: any PddAntiContentProviding,
        sfAdapter: any PlatformAdapter,
        taobaoAdapter: any PlatformAdapter,
        pddAdapter: any PlatformAdapter,
        pddQrClient: PddQrClient
    ) {
        self.isDemo = isDemo
        self.credentialStore = credentialStore
        self.localStore = localStore
        self.session = session
        self.antiContent = antiContent
        self.sfAdapter = sfAdapter
        self.taobaoAdapter = taobaoAdapter
        self.pddAdapter = pddAdapter
        self.registry = PickupPlatformRegistry(adapters: [
            .sf: sfAdapter,
            .taobao: taobaoAdapter,
            .pdd: pddAdapter,
        ])
        self.pddQrClient = pddQrClient
    }

    /// Real device graph backed by Keychain, file-persisted `ExpressLocalStore`, and live platform adapters.
    static func makeDevice(
        keychain: any KeychainStoring = KeychainStore(),
        localStoreBaseDirectory: URL? = nil
    ) -> PickupGraph {
        let credentialStore = PickupCredentialStore(keychain: keychain)
        let localStore = ExpressLocalStore(baseDirectory: localStoreBaseDirectory)
        let session = PickupSessionRepository(store: credentialStore)
        let antiContent = PddWebAntiContent()
        let sf = SfAdapter(onCookieRefreshed: { [weak session] previous, newCookie in
            session?.updateTokenQuietly(platform: .sf, expectedToken: previous, newToken: newCookie)
        })
        let taobao = TaobaoAdapter()
        let pdd = PddAdapter(antiContent: antiContent)
        let pddQrClient = PddQrClient(antiContent: antiContent)
        return PickupGraph(
            isDemo: false,
            credentialStore: credentialStore,
            localStore: localStore,
            session: session,
            antiContent: antiContent,
            sfAdapter: sf,
            taobaoAdapter: taobao,
            pddAdapter: pdd,
            pddQrClient: pddQrClient
        )
    }

    /// Isolated offline demo graph with realistic sample packages, details, and demo identity codes.
    static func makeDemo(nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs) -> PickupGraph {
        let now = nowMs()
        let credStore = InMemoryPickupCredentialStore(initial: [
            SavedPickupCredential(
                platform: PickupPlatform.sf.rawValue,
                token: "demo-sf-token",
                extra: ["mobile": "13800001234", "mimp": "1", "staticSeg": "DEMO000001"],
                capturedAt: now - 300_000
            ),
            SavedPickupCredential(
                platform: PickupPlatform.taobao.rawValue,
                token: "cookie2=demo; unb=100001",
                extra: ["unb": "100001", "mobile": "13800001234"],
                capturedAt: now - 200_000
            ),
            SavedPickupCredential(
                platform: PickupPlatform.pdd.rawValue,
                token: "demo-pdd-token",
                extra: ["pdd_user_id": "demo-user"],
                capturedAt: now - 100_000
            ),
        ])
        let localStore = InMemoryExpressLocalStore(now: nowMs)
        if let sampleSms = SmsCodeExtractor.extract(
            body: "【菜鸟驿站】您的圆通快递已到达南门菜鸟驿站，取件码 3-2-1048，运单号 YT8800123456789。",
            date: now - 1_800_000
        ) {
            localStore.add(sampleSms)
        }
        let session = PickupSessionRepository(store: credStore, now: nowMs)
        let anti = DemoPddAntiContent()
        let sf = DemoPickupAdapter(platform: .sf, nowMs: nowMs)
        let taobao = DemoPickupAdapter(platform: .taobao, nowMs: nowMs)
        let pdd = DemoPickupAdapter(platform: .pdd, nowMs: nowMs)
        let qr = PddQrClient(antiContent: anti)
        return PickupGraph(
            isDemo: true,
            credentialStore: credStore,
            localStore: localStore,
            session: session,
            antiContent: anti,
            sfAdapter: sf,
            taobaoAdapter: taobao,
            pddAdapter: pdd,
            pddQrClient: qr
        )
    }

    /// Empty live-like graph used by `-demo -live-identity` UI tests so device Keychain is never touched.
    static func makeEphemeralLive(nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs) -> PickupGraph {
        let credStore = InMemoryPickupCredentialStore()
        let localStore = InMemoryExpressLocalStore(now: nowMs)
        let session = PickupSessionRepository(store: credStore, now: nowMs)
        let anti = DemoPddAntiContent()
        let sf = SfAdapter(onCookieRefreshed: { [weak session] previous, newCookie in
            session?.updateTokenQuietly(platform: .sf, expectedToken: previous, newToken: newCookie)
        })
        let taobao = TaobaoAdapter()
        let pdd = PddAdapter(antiContent: anti)
        let qr = PddQrClient(antiContent: anti)
        return PickupGraph(
            isDemo: false,
            credentialStore: credStore,
            localStore: localStore,
            session: session,
            antiContent: anti,
            sfAdapter: sf,
            taobaoAdapter: taobao,
            pddAdapter: pdd,
            pddQrClient: qr
        )
    }
}

private struct DemoPddAntiContent: PddAntiContentProviding {
    func generate() async throws -> String {
        String(repeating: "0a", count: 165)
    }
}

/// Offline demo adapter providing realistic packages, track timelines, and clearly marked demo codes.
final class DemoPickupAdapter: PlatformAdapter, CainiaoOutboundProvider, @unchecked Sendable {
    let platform: PickupPlatform
    let loginMode: LoginMode = .phoneCode
    private let nowMs: @Sendable () -> Int64

    init(platform: PickupPlatform, nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs) {
        self.platform = platform
        self.nowMs = nowMs
    }

    func sendSmsCode(phone: String) async throws {}

    func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
        PickupCredential(
            platform: platform,
            token: "demo-\(platform.rawValue.lowercased())-\(smsCode)",
            extra: ["mobile": phone],
            capturedAt: nowMs()
        )
    }

    func loginUrl() -> String {
        switch platform {
        case .taobao: return "https://login.m.taobao.com/login.htm"
        case .pdd: return "https://mobile.yangkeduo.com/login.html"
        case .sf: return ""
        }
    }

    func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? { nil }

    func checkAlive(cred: PickupCredential) async throws -> Bool { true }

    func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        IdentityCode(
            platform: platform,
            type: platform == .taobao ? .qr : .barcode,
            content: "DEMO-\(platform.rawValue)-NOT-VALID",
            expireAt: nowMs() + 180_000
        )
    }

    func fetchCainiaoOutbound(cred: PickupCredential) async throws -> IdentityCode {
        IdentityCode(
            platform: .taobao,
            type: .barcode,
            content: "DEMO-CAINIAO-NOT-VALID",
            expireAt: nowMs() + 180_000
        )
    }

    func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] {
        guard page == 1 else { return [] }
        let now = nowMs()
        switch platform {
        case .taobao:
            return [
                ExpressItem(
                    id: "JT5200123456789",
                    platform: .taobao,
                    station: "郑州师范东门菜鸟驿站",
                    stationAddress: "东门商业街 1 楼",
                    trackingNo: "JT5200123456789",
                    pickupCode: "12-4-2085",
                    pickupCodeSource: .taobao,
                    summary: "大学英语四级词汇真题集（演示）",
                    status: .waitPickup,
                    arrivedAt: now - 3_600_000
                ),
                ExpressItem(
                    id: "ZTO7589012345678",
                    platform: .taobao,
                    station: "郑州师范东门菜鸟驿站",
                    trackingNo: "ZTO7589012345678",
                    summary: "台灯护眼夹子款（演示）",
                    status: .picked,
                    arrivedAt: now - 86_400_000
                ),
            ]
        case .pdd:
            return [
                ExpressItem(
                    id: "YD4612345678901",
                    platform: .pdd,
                    station: "北苑多多驿站",
                    stationAddress: "北苑生活区西侧",
                    trackingNo: "YD4612345678901",
                    pickupCode: "B-06-319",
                    pickupCodeSource: .pdd,
                    summary: "A5 活页笔记本套装（演示）",
                    status: .waitPickup,
                    arrivedAt: now - 7_200_000
                ),
            ]
        case .sf:
            return [
                ExpressItem(
                    id: "SF1412345678901",
                    platform: .sf,
                    station: "顺丰校园服务点",
                    trackingNo: "SF1412345678901",
                    summary: "无线鼠标静音版（演示）",
                    status: .inTransit,
                    arrivedAt: now - 14_400_000
                ),
            ]
        }
    }

    func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        if expressId.caseInsensitiveCompare("JT5200123456789") == .orderedSame && platform == .taobao {
            return PickupCode(expressId: expressId, platform: .taobao, code: "12-4-2085")
        }
        if expressId.caseInsensitiveCompare("YD4612345678901") == .orderedSame && platform == .pdd {
            return PickupCode(expressId: expressId, platform: .pdd, code: "B-06-319")
        }
        return nil
    }

    func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        let no = item.trackingNo ?? item.id
        return ExpressDetail(
            trackingNo: no,
            statusDesc: item.status == .waitPickup ? "待取件" : (item.status == .picked ? "已签收" : "运输中"),
            courier: platform == .sf ? "顺丰速运" : (platform == .pdd ? "韵达快递" : "极兔速递"),
            goodsName: item.summary ?? item.station,
            tracks: [
                TrackPoint(
                    opName: item.status == .waitPickup ? "已入库" : (item.status == .picked ? "已签收" : "派送中"),
                    opTime: "今天 14:20",
                    description: "快件已到达\(item.station)，请及时关注动态（离线演示数据）。"
                ),
                TrackPoint(
                    opName: "运输中",
                    opTime: "今天 08:15",
                    description: "快件已到达【郑州转运中心】，正发往高校片区网点。"
                ),
                TrackPoint(
                    opName: "已揽收",
                    opTime: "昨天 19:05",
                    description: "快递员已完成揽收并装车发出。"
                ),
            ],
            fromTo: "杭州 → 郑州"
        )
    }
}
