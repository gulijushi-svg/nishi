import NishiCore
import XCTest
@testable import NishiApp

final class PickupIdentityTests: XCTestCase {
    func testLoadingMessagesMatchAndroidCopy() {
        XCTAssertEqual(IdentityEntry.cainiao.loadingMessage, "正在获取菜鸟驿站身份码")
        XCTAssertEqual(IdentityEntry.pdd.loadingMessage, "正在获取拼多多身份码")
        XCTAssertEqual(IdentityEntry.taobao.loadingMessage, "正在获取淘宝身份码")
        XCTAssertEqual(IdentityEntry.sf.loadingMessage, "正在获取顺丰身份码")
        XCTAssertTrue(CainiaoCardScript.bootstrap(dark: false).contains("正在获取菜鸟驿站身份码"))
        XCTAssertTrue(CainiaoCardScript.bootstrap(dark: true).hasSuffix("window.__nishiCainiaoCard(true);"))
        XCTAssertFalse(CainiaoCardScript.phaseProbe.contains("cookie"))
        XCTAssertEqual(parseCainiaoCardPhase("\"ready\""), .ready)
        XCTAssertEqual(parseCainiaoCardPhase("\"official\""), .official)
        XCTAssertEqual(parseCainiaoCardPhase("\"loading\""), .loading)
        XCTAssertEqual(parseCainiaoCardPhase(nil), .loading)
    }

    func testHidingCurrentPlatformSwitchesToTheFirstRemainingEntry() {
        let store = MemoryIdentityPreferenceStore()
        let model = PickupIdentityModel(store: store)
        model.select(.pdd)
        XCTAssertEqual(model.selected, .pdd)

        model.setEntryEnabled(.pdd, enabled: false)
        XCTAssertEqual(model.visibleEntries, [.sf, .taobao, .cainiao])
        XCTAssertEqual(model.selected, .sf)

        model.setEntryEnabled(.sf, enabled: false)
        model.setEntryEnabled(.taobao, enabled: false)
        XCTAssertEqual(model.visibleEntries, [.cainiao])
        XCTAssertEqual(model.selected, .cainiao)

        model.setEntryEnabled(.cainiao, enabled: false)
        XCTAssertEqual(model.visibleEntries, [.cainiao])
        XCTAssertEqual(model.selected, .cainiao)
    }

    func testChoicePersistsAndRestoresTheSavedDefault() {
        let defaults = UserDefaults(suiteName: "nishi.identity.tests.\(UUID().uuidString)")!
        let store = DeviceIdentityPreferenceStore(defaults: defaults)
        let first = PickupIdentityModel(store: store)
        first.setEntryEnabled(.sf, enabled: false)
        first.setEntryEnabled(.taobao, enabled: false)
        first.select(.pdd)

        let restored = PickupIdentityModel(store: DeviceIdentityPreferenceStore(defaults: defaults))
        XCTAssertEqual(restored.visibleEntries, [.cainiao, .pdd])
        XCTAssertEqual(restored.selected, .pdd)
        XCTAssertEqual(store.load().defaultEntry, .pdd)
    }

    @MainActor
    func testPickupEntryPointsShareChoicesAndDemoDoesNotOverwriteDeviceSettings() {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let env = AppEnvironment(
            localStore: NishiLocalStore(baseDirectory: directory),
            keychain: InMemoryKeychainStore()
        )
        let device = env.pickupIdentity
        let saved = device.choice

        env.enableDemoMode()
        let services = env.pickupIdentity
        let profile = env.pickupIdentity
        XCTAssertFalse(services === device)
        services.select(.pdd)
        profile.setEntryEnabled(.pdd, enabled: false)
        XCTAssertEqual(services.selected, .sf)
        services.select(.taobao)
        XCTAssertEqual(profile.selected, .taobao)
        XCTAssertEqual(profile.visibleEntries, [.sf, .taobao, .cainiao])
        XCTAssertEqual(services.visibleEntries, profile.visibleEntries)

        env.exitDemoMode()
        XCTAssertTrue(env.pickupIdentity === device)
        XCTAssertEqual(env.pickupIdentity.choice, saved)
        XCTAssertEqual(DeviceIdentityPreferenceStore.shared.load(), saved)
        env.enableDemoMode()
        XCTAssertEqual(env.pickupIdentity.visibleEntries, IdentityEntry.allCases)
    }

    func testCainiaoIdentityPageAndHostAllowlist() {
        XCTAssertTrue(PickupIdentityWeb.isCainiaoIdentityPage("https://page.cainiao.com/cn-app-web/identity-code/index.html#/"))
        XCTAssertTrue(PickupIdentityWeb.isCainiaoIdentityPage("https://page.cainiao.com/cn-app-web/identity-code/index.html#/?bizEntry=TAOBAO_GUOGUO"))
        XCTAssertFalse(PickupIdentityWeb.isCainiaoIdentityPage("https://page.cainiao.com/other/index.html"))
        XCTAssertFalse(PickupIdentityWeb.isCainiaoIdentityPage("https://example.org/cn-app-web/identity-code/index.html#/"))
        XCTAssertFalse(PickupIdentityWeb.isCainiaoIdentityPage("http://page.cainiao.com/cn-app-web/identity-code/index.html#/"))

        XCTAssertTrue(PickupIdentityWeb.allowsNavigation("https://login.taobao.com/", for: .cainiao))
        XCTAssertTrue(PickupIdentityWeb.allowsNavigation("https://pages-fast.m.taobao.com/wow/z/uniapp/1100410/last-mile-fe/m-end-identity-code/home", for: .taobao))
        XCTAssertTrue(PickupIdentityWeb.allowsNavigation("https://m.pinduoduo.net/mdkd/package?tab=ID_CODE", for: .pdd))
        XCTAssertFalse(PickupIdentityWeb.allowsNavigation("https://example.com/", for: .pdd))
        XCTAssertFalse(PickupIdentityWeb.allowsNavigation("https://m.pinduoduo.net/mdkd/package?tab=ID_CODE", for: .cainiao))
        XCTAssertFalse(PickupIdentityWeb.allowsNavigation("http://page.cainiao.com/cn-app-web/identity-code/index.html", for: .cainiao))
        XCTAssertNil(IdentityEntry.sf.officialPage)
        XCTAssertEqual(
            IdentityEntry.cainiao.officialPage?.absoluteString,
            "https://page.cainiao.com/cn-app-web/identity-code/index.html#/"
        )
    }
}
