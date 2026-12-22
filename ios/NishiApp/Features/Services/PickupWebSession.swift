import Observation
import WebKit

/// Independent, persistent WebKit profiles. Cainiao signs in through Taobao.
@MainActor
@Observable
final class PickupWebSession: Identifiable {
    private static let taobao = PickupWebSession(
        platforms: "淘宝和菜鸟",
        dataStore: WKWebsiteDataStore(forIdentifier: UUID(uuidString: "D135B873-C743-4F04-AB31-54A9DA86266D")!)
    )
    private static let pdd = PickupWebSession(
        platforms: "拼多多",
        dataStore: WKWebsiteDataStore(forIdentifier: UUID(uuidString: "051E0A36-F81C-49D5-A7BA-F56B62D15E30")!)
    )

    static func session(for entry: IdentityEntry) -> PickupWebSession? {
        switch entry {
        case .cainiao, .taobao: return taobao
        case .pdd: return pdd
        case .sf: return nil
        }
    }

    let platforms: String
    let dataStore: WKWebsiteDataStore
    private(set) var isClearing = false
    private(set) var revision = 0
    private let browsers = NSHashTable<PickupIdentityBrowser>.weakObjects()

    init(platforms: String, dataStore: WKWebsiteDataStore) {
        self.platforms = platforms
        self.dataStore = dataStore
    }

    func register(_ browser: PickupIdentityBrowser) {
        browsers.add(browser)
    }

    func unregister(_ browser: PickupIdentityBrowser) {
        browsers.remove(browser)
    }

    func clearLogin() async {
        guard !isClearing else { return }
        isClearing = true
        // The Services and Profile tabs can have separate WebViews open on the same account.
        for browser in browsers.allObjects { browser.stop() }
        await dataStore.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        revision += 1
        isClearing = false
    }
}
