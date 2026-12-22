import CoreGraphics
import WebKit
import XCTest
@testable import NishiApp

@MainActor
final class PickupIdentityBrowserTests: XCTestCase {
    func testCompletedDocumentStillTimesOutWhileWaitingForCardAndCanRetry() async throws {
        let browser = PickupIdentityBrowser(entry: .cainiao, timeout: .milliseconds(50))
        browser.handleStarted()
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: false)
        XCTAssertTrue(browser.showsPlaceholder)
        browser.handleCardPhase(.loading)
        try await waitForError(browser)
        XCTAssertEqual(browser.error, "获取菜鸟驿站身份码超时，请稍后重试")
        XCTAssertFalse(browser.showsPlaceholder)

        browser.reload()
        XCTAssertNil(browser.error)
        XCTAssertTrue(browser.showsPlaceholder)
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: false)
        browser.handleCardPhase(.ready)
        XCTAssertFalse(browser.showsPlaceholder)
        try await Task.sleep(for: .milliseconds(120))
        XCTAssertNil(browser.error)
        browser.handleCardPhase(.loading)
        try await waitForError(browser)
        XCTAssertEqual(browser.error, "获取菜鸟驿站身份码超时，请稍后重试")
    }

    func testLoginAndDetachedPagesCancelDeadlines() async throws {
        let browser = PickupIdentityBrowser(entry: .cainiao, timeout: .milliseconds(50))
        browser.handleStarted()
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: true)
        browser.handleCardPhase(.official)
        XCTAssertFalse(browser.showsPlaceholder)
        try await Task.sleep(for: .milliseconds(120))
        XCTAssertNil(browser.error)

        browser.handleStarted()
        browser.handleFinished(URL(string: "https://login.taobao.com/"), dark: false)
        XCTAssertEqual(browser.cardPhase, .official)
        XCTAssertFalse(browser.showsPlaceholder)
        browser.handleStarted()
        browser.stop()
        try await Task.sleep(for: .milliseconds(120))
        XCTAssertNil(browser.error)
    }

    func testNavigationHasItsOwnTimeoutAndIgnoresLateFinish() async throws {
        let browser = PickupIdentityBrowser(entry: .cainiao, timeout: .milliseconds(50))
        browser.handleStarted()
        try await waitForError(browser)
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: false)
        XCTAssertEqual(browser.error, "页面加载超时，请稍后重试")
        XCTAssertFalse(browser.showsPlaceholder)
    }

    func testProfileSharingMatchesLoginProviders() throws {
        let cainiao = try XCTUnwrap(PickupWebSession.session(for: .cainiao))
        let taobao = try XCTUnwrap(PickupWebSession.session(for: .taobao))
        let pdd = try XCTUnwrap(PickupWebSession.session(for: .pdd))
        XCTAssertTrue(cainiao === taobao)
        XCTAssertNotNil(cainiao.dataStore.identifier)
        XCTAssertNotNil(pdd.dataStore.identifier)
        XCTAssertNotEqual(cainiao.dataStore.identifier, pdd.dataStore.identifier)
        XCTAssertNil(PickupWebSession.session(for: .sf))
    }

    func testClearLoginDetachesBothTabsAndPreservesOtherProfile() async throws {
        let session = PickupWebSession(platforms: "淘宝和菜鸟", dataStore: .nonPersistent())
        let other = PickupWebSession(platforms: "拼多多", dataStore: .nonPersistent())
        let cookie = try XCTUnwrap(HTTPCookie(properties: [
            .domain: "example.org", .path: "/", .name: "test", .value: "fixture"
        ]))
        for profile in [session, other] {
            await profile.dataStore.httpCookieStore.setCookie(cookie)
            let before = await profile.dataStore.httpCookieStore.allCookies()
            XCTAssertEqual(before.map(\.name), ["test"])
        }
        let browsers = [PickupIdentityBrowser(entry: .cainiao), PickupIdentityBrowser(entry: .taobao)]
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = session.dataStore
        let views = browsers.map { _ in WKWebView(frame: .zero, configuration: configuration) }
        for (browser, view) in zip(browsers, views) {
            browser.attach(view)
            session.register(browser)
            browser.handleStarted()
        }
        await session.clearLogin()
        withExtendedLifetime(views) {
            XCTAssertTrue(browsers.allSatisfy { $0.webView == nil && !$0.showsPlaceholder })
        }
        XCTAssertFalse(session.isClearing)
        XCTAssertEqual(session.revision, 1)
        let cleared = await session.dataStore.httpCookieStore.allCookies()
        let preserved = await other.dataStore.httpCookieStore.allCookies()
        XCTAssertTrue(cleared.isEmpty)
        XCTAssertEqual(preserved.map(\.name), ["test"])
        XCTAssertEqual(other.revision, 0)
    }

    func testBrowserPauseAndResumeWithinIdleLimitRetainsPageAndDefersThemeSync() {
        let clock = BrowserClockBox(ContinuousClock.now)
        let browser = PickupIdentityBrowser(
            entry: .cainiao,
            timeout: .seconds(35),
            idleLimit: .seconds(60),
            now: { clock.now }
        )
        browser.handleStarted()
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: false)
        browser.handleCardPhase(.ready)
        XCTAssertFalse(browser.showsPlaceholder)
        XCTAssertEqual(browser.currentProbeInterval, .seconds(1))

        browser.onPause()
        XCTAssertTrue(browser.isPaused)
        browser.updateTheme(dark: true)
        XCTAssertTrue(browser.needsThemeSync)

        clock.now = clock.now.advanced(by: .seconds(30))
        browser.onResume(dark: true)
        XCTAssertFalse(browser.isPaused)
        XCTAssertFalse(browser.needsThemeSync)
        XCTAssertEqual(browser.startCount, 0)
        XCTAssertEqual(browser.cardPhase, .ready)
        XCTAssertFalse(browser.showsPlaceholder)
    }

    func testBrowserResumeAfterIdleLimitReloadsAfresh() {
        let clock = BrowserClockBox(ContinuousClock.now)
        let browser = PickupIdentityBrowser(
            entry: .cainiao,
            timeout: .seconds(35),
            idleLimit: .seconds(60),
            now: { clock.now }
        )
        browser.handleStarted()
        browser.handleFinished(IdentityEntry.cainiao.officialPage, dark: false)
        browser.handleCardPhase(.ready)
        XCTAssertFalse(browser.showsPlaceholder)

        browser.onPause()
        clock.now = clock.now.advanced(by: .seconds(60))
        browser.onResume(dark: false)
        XCTAssertEqual(browser.startCount, 1)
        XCTAssertTrue(browser.showsPlaceholder)
        XCTAssertEqual(browser.cardPhase, .loading)
        XCTAssertEqual(browser.currentProbeInterval, .milliseconds(100))
    }

    func testDetachedWebViewCannotMarkBlocked() {
        let browser = PickupIdentityBrowser(entry: .cainiao)
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let webView = WKWebView(frame: .zero, configuration: configuration)
        browser.attach(webView)
        browser.stop()
        browser.handleBlockedNavigation(from: webView)
        XCTAssertFalse(browser.blocked)
    }

    func testPoolRetainsHiddenWebViewAcrossSwitchesAndReleasesAfterIdleLimit() async throws {
        let taobao = PickupWebSession(platforms: "淘宝和菜鸟", dataStore: .nonPersistent())
        let pdd = PickupWebSession(platforms: "拼多多", dataStore: .nonPersistent())
        let sessionFor: @MainActor (IdentityEntry) -> PickupWebSession? = { entry in
            switch entry {
            case .cainiao, .taobao: return taobao
            case .pdd: return pdd
            case .sf: return nil
            }
        }
        let all = Set(IdentityEntry.allCases)
        let pool = PickupIdentityBrowserPool(idleLimit: .milliseconds(80))

        pool.sync(selected: .cainiao, enabled: all, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        let firstCainiao = try XCTUnwrap(pool.browser(for: .cainiao))
        XCTAssertFalse(firstCainiao.isPaused)

        // Switching to PDD retains Cainiao paused instead of tearing it down immediately.
        pool.sync(selected: .pdd, enabled: all, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertTrue(pool.hasRetainedSlot(for: .cainiao))
        XCTAssertTrue(firstCainiao.isPaused)
        let firstPdd = try XCTUnwrap(pool.browser(for: .pdd))
        XCTAssertFalse(firstPdd.isPaused)

        // Switching back before idle limit reuses the exact same browser instance.
        try await Task.sleep(for: .milliseconds(20))
        pool.sync(selected: .cainiao, enabled: all, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertTrue(pool.browser(for: .cainiao) === firstCainiao)
        XCTAssertFalse(firstCainiao.isPaused)
        XCTAssertTrue(firstPdd.isPaused)

        // Switching away and exceeding the idle limit releases Cainiao while keeping PDD active.
        pool.sync(selected: .pdd, enabled: all, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        try await waitUntil { !pool.hasRetainedSlot(for: .cainiao) }
        XCTAssertFalse(pool.hasRetainedSlot(for: .cainiao))
        XCTAssertTrue(pool.browser(for: .pdd) === firstPdd)
        pool.releaseAll()
    }

    func testPoolReleasesHiddenSlotsImmediatelyOnDisableClearLoginDemoModeAndRetry() async throws {
        let taobao = PickupWebSession(platforms: "淘宝和菜鸟", dataStore: .nonPersistent())
        let pdd = PickupWebSession(platforms: "拼多多", dataStore: .nonPersistent())
        let sessionFor: @MainActor (IdentityEntry) -> PickupWebSession? = { entry in
            switch entry {
            case .cainiao, .taobao: return taobao
            case .pdd: return pdd
            case .sf: return nil
            }
        }
        var enabled = Set(IdentityEntry.allCases)
        let pool = PickupIdentityBrowserPool(idleLimit: .seconds(60))

        pool.sync(selected: .cainiao, enabled: enabled, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        pool.sync(selected: .taobao, enabled: enabled, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        pool.sync(selected: .pdd, enabled: enabled, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertEqual(Set(pool.slots.keys), [.cainiao, .taobao, .pdd])

        // Retrying Cainiao replaces only Cainiao without disturbing PDD.
        let pddBeforeRetry = try XCTUnwrap(pool.browser(for: .pdd))
        let cainiaoBeforeRetry = try XCTUnwrap(pool.browser(for: .cainiao))
        pool.retry(.cainiao, session: taobao, dark: false)
        XCTAssertFalse(pool.browser(for: .cainiao) === cainiaoBeforeRetry)
        XCTAssertTrue(pool.browser(for: .pdd) === pddBeforeRetry)

        // Disabling Taobao releases only Taobao immediately.
        enabled.remove(.taobao)
        pool.sync(selected: .pdd, enabled: enabled, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertFalse(pool.hasRetainedSlot(for: .taobao))
        XCTAssertTrue(pool.hasRetainedSlot(for: .cainiao))
        XCTAssertTrue(pool.hasRetainedSlot(for: .pdd))

        // Clearing Taobao/Cainiao login releases Cainiao immediately while preserving PDD.
        await taobao.clearLogin()
        pool.sync(selected: .pdd, enabled: enabled, usesDemo: false, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertFalse(pool.hasRetainedSlot(for: .cainiao))
        XCTAssertTrue(pool.browser(for: .pdd) === pddBeforeRetry)

        // Entering demo mode releases all live slots immediately.
        pool.sync(selected: .pdd, enabled: enabled, usesDemo: true, hostActive: true, dark: false, sessionFor: sessionFor)
        XCTAssertTrue(pool.slots.isEmpty)
    }

    func testScreenBrightnessBoostsAndRestoresIdempotently() {
        let state = BrightnessStateBox(current: 0.42)
        let controller = PickupScreenBrightness(
            read: { state.current },
            write: { value in
                state.current = value
                state.writes.append(value)
            }
        )

        controller.setBoosted(true)
        XCTAssertTrue(controller.isBoosted)
        XCTAssertEqual(state.current, 1.0, accuracy: 0.001)
        XCTAssertEqual(state.writes.count, 1)

        // Repeated boost calls must not overwrite the saved original brightness.
        controller.setBoosted(true)
        XCTAssertEqual(state.writes.count, 1)

        controller.restore()
        XCTAssertFalse(controller.isBoosted)
        XCTAssertEqual(state.current, 0.42, accuracy: 0.001)
        XCTAssertEqual(state.writes.count, 2)

        // Subsequent manual brightness changes are untouched by redundant restores.
        state.current = 0.65
        controller.restore()
        XCTAssertEqual(state.current, 0.65, accuracy: 0.001)
        XCTAssertEqual(state.writes.count, 2)
    }

    private func waitUntil(condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while !condition() && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(condition())
    }

    private func waitForError(_ browser: PickupIdentityBrowser) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while browser.error == nil && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertNotNil(browser.error)
    }
}

@MainActor
private final class BrowserClockBox {
    var now: ContinuousClock.Instant
    init(_ now: ContinuousClock.Instant) {
        self.now = now
    }
}

@MainActor
private final class BrightnessStateBox {
    var current: CGFloat
    var writes: [CGFloat] = []
    init(current: CGFloat) {
        self.current = current
    }
}
