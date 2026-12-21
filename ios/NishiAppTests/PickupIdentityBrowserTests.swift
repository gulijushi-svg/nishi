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

    private func waitForError(_ browser: PickupIdentityBrowser) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while browser.error == nil && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertNotNil(browser.error)
    }
}
