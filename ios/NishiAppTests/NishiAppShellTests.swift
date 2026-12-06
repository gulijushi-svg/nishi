import Foundation
import NishiCore
import XCTest
@testable import NishiApp

@MainActor
final class NishiAppShellTests: XCTestCase {
    private func makeTempStore() -> NishiLocalStore {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("nishi-test-\(UUID().uuidString)", isDirectory: true)
        return NishiLocalStore(baseDirectory: dir)
    }

    func testColdStartRestoresAcademicSessionAndGateAllowingMainTab() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        try? keychain.saveString("JSESSIONID=abc123; route=r1", forKey: KeychainKey.academicCookies)

        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)
        XCTAssertTrue(env.hasAcademicSession)
        XCTAssertTrue(env.hasAnyScheduleOrSession)
    }

    func testSessionEpochIncrementsAcrossModeSwitchesAndLogouts() async throws {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)
        let initialEpoch = env.sessionEpoch

        env.enableDemoMode()
        XCTAssertEqual(env.sessionEpoch, initialEpoch + 1)
        XCTAssertTrue(env.isDemoMode)
        XCTAssertFalse(env.isValidSession(epoch: initialEpoch, demo: false))

        env.exitDemoMode()
        XCTAssertEqual(env.sessionEpoch, initialEpoch + 2)
        XCTAssertFalse(env.isDemoMode)
        XCTAssertFalse(env.isValidSession(epoch: initialEpoch + 1, demo: true))

        try keychain.saveString("JSESSIONID=acad", forKey: KeychainKey.academicCookies)
        try keychain.saveString("2024001", forKey: KeychainKey.academicAccount)
        env.signOutAcademic()
        XCTAssertEqual(env.sessionEpoch, initialEpoch + 3)
        XCTAssertFalse(env.hasAcademicSession)
        XCTAssertNil(keychain.loadString(forKey: KeychainKey.academicCookies))
        XCTAssertNil(keychain.loadString(forKey: KeychainKey.academicAccount))
    }

    func testSignOutXuexitongClearsNoticesReadAndBaseline() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        var settings = store.loadSettings()
        settings.xuexitongReadIds = ["n1"]
        settings.xuexitongArchivedIds = ["n2"]
        settings.doneTaskKeys = ["t1"]
        settings.xuexitongBaselineDone = true
        store.saveSettings(settings)
        store.saveNotices(DemoFixtures.notices())

        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)
        env.signOutXuexitong()

        XCTAssertTrue(env.notices.isEmpty)
        XCTAssertTrue(env.settings.xuexitongReadIds.isEmpty)
        XCTAssertTrue(env.settings.xuexitongArchivedIds.isEmpty)
        XCTAssertTrue(env.settings.doneTaskKeys.isEmpty)
        XCTAssertFalse(env.settings.xuexitongBaselineDone)
    }

    func testAcademicCookieFilterRespectsHostPathAndExpiry() {
        let now = Date()
        let validHostOnly = HTTPCookie(properties: [
            .name: "JSESSIONID",
            .value: "ok1",
            .domain: "jwgl.zznu.edu.cn",
            .path: "/jwglxt/",
            .expires: now.addingTimeInterval(3600),
        ])!
        let validDomainCookie = HTTPCookie(properties: [
            .name: "route",
            .value: "r1",
            .domain: ".zznu.edu.cn",
            .path: "/",
            .expires: now.addingTimeInterval(3600),
        ])!
        let otherHostCookie = HTTPCookie(properties: [
            .name: "OTHER",
            .value: "bad",
            .domain: "www.zznu.edu.cn",
            .path: "/",
            .expires: now.addingTimeInterval(3600),
        ])!
        let wrongPathCookie = HTTPCookie(properties: [
            .name: "WRONGPATH",
            .value: "bad",
            .domain: "jwgl.zznu.edu.cn",
            .path: "/portal",
            .expires: now.addingTimeInterval(3600),
        ])!
        let expiredCookie = HTTPCookie(properties: [
            .name: "EXPIRED",
            .value: "bad",
            .domain: "jwgl.zznu.edu.cn",
            .path: "/",
            .expires: now.addingTimeInterval(-60),
        ])!

        let header = AcademicCookieFilter.header(
            from: [validHostOnly, validDomainCookie, otherHostCookie, wrongPathCookie, expiredCookie],
            now: now
        )
        XCTAssertEqual(header, "JSESSIONID=ok1; route=r1")
    }

    func testTargetAcademicHomeUrlRequiresHttpsHostAndPath() {
        XCTAssertTrue(AcademicWebLoginView.isTargetAcademicHomeURL(URL(string: "https://jwgl.zznu.edu.cn/jwglxt/xtgl/index_initMenu.html?gnmkdm=index")!))
        XCTAssertFalse(AcademicWebLoginView.isTargetAcademicHomeURL(URL(string: "http://jwgl.zznu.edu.cn/jwglxt/xtgl/index_initMenu.html")!))
        XCTAssertFalse(AcademicWebLoginView.isTargetAcademicHomeURL(URL(string: "https://evil.zznu.edu.cn/jwglxt/xtgl/index_initMenu.html")!))
        XCTAssertFalse(AcademicWebLoginView.isTargetAcademicHomeURL(URL(string: "https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html")!))
    }

    func testShanghaiCalendarProducesMondayAnchorRegardlessOfSystemZone() {
        var cal = NishiFormat.shanghaiCalendar
        cal.timeZone = NishiFormat.shanghai
        let monday = TermCalculator.defaultTermStart(xnm: 2026, term: 1)
        XCTAssertEqual(TermCalculator.isoWeekday(of: monday), 1)
        let comps = cal.dateComponents([.year, .month, .day, .hour], from: monday)
        XCTAssertEqual(comps.year, 2026)
        XCTAssertEqual(comps.month, 9)
        XCTAssertEqual(comps.day, 7)
        XCTAssertEqual(comps.hour, 0)
    }

    func testApplySyncedScheduleMetadataUpdatesTermStartMaxWeekAndSectionTimes() {
        var settings = AppSettings(xnm: 2025, term: 1)
        let customFirstDay = NishiFormat.shanghaiCalendar.date(from: DateComponents(year: 2026, month: 3, day: 2, hour: 8))!
        let customFirstMs = Int64(customFirstDay.timeIntervalSince1970 * 1000)
        let customPeriod = PeriodTime(period: 1, startHour: 8, startMinute: 0, endHour: 8, endMinute: 45)
        let schedule = CachedSchedule(
            xnm: 2025,
            term: 2,
            fetchedAt: 1_700_000_000_000,
            courses: [],
            firstWeekDate: customFirstMs,
            sectionTimes: [customPeriod],
            maxWeek: 24
        )

        NishiSessionActions.applySyncedScheduleMetadata(schedule, to: &settings, nowMs: 123_456)
        XCTAssertEqual(settings.xnm, 2025)
        XCTAssertEqual(settings.term, 2)
        XCTAssertEqual(settings.termWeeks, 24)
        XCTAssertEqual(settings.lastScheduleSyncAt, 123_456)
        XCTAssertEqual(settings.periodTimes.count, 13)
        XCTAssertEqual(settings.periodTimes.first, customPeriod)
        let comps = NishiFormat.shanghaiCalendar.dateComponents([.year, .month, .day, .hour], from: settings.termStartDate)
        XCTAssertEqual(comps.year, 2026)
        XCTAssertEqual(comps.month, 3)
        XCTAssertEqual(comps.day, 2)
        XCTAssertEqual(comps.hour, 0)

        let nextTermSchedule = CachedSchedule(xnm: 2026, term: 1, fetchedAt: 1_700_000_001_000, courses: [], maxWeek: 40)
        NishiSessionActions.applySyncedScheduleMetadata(nextTermSchedule, to: &settings, nowMs: 222_222)
        XCTAssertEqual(settings.termWeeks, 30)
        XCTAssertEqual(
            settings.termStartTimestamp,
            TermCalculator.defaultTermStart(xnm: 2026, term: 1).timeIntervalSince1970
        )
    }

    func testPersistAcademicCookiesSucceedsInDemoMode() async throws {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: true)
        env.hasAcademicSession = false
        try await env.persistAcademicCookies()
        XCTAssertTrue(env.hasAcademicSession)
    }

    func testAcademicCookieFilterSupportsLeadingDotAndDeduplicatesJSessionID() {
        let now = Date()
        let rootSession = HTTPCookie(properties: [
            .name: "JSESSIONID",
            .value: "stale_root",
            .domain: ".jwgl.zznu.edu.cn",
            .path: "/",
            .expires: now.addingTimeInterval(3600),
        ])!
        let appSession = HTTPCookie(properties: [
            .name: "JSESSIONID",
            .value: "fresh_app",
            .domain: ".jwgl.zznu.edu.cn",
            .path: "/jwglxt/",
            .expires: now.addingTimeInterval(3600),
        ])!
        let route = HTTPCookie(properties: [
            .name: "route",
            .value: "node2",
            .domain: ".jwgl.zznu.edu.cn",
            .path: "/",
            .expires: now.addingTimeInterval(3600),
        ])!

        let header = AcademicCookieFilter.header(from: [rootSession, appSession, route], now: now)
        XCTAssertEqual(header, "JSESSIONID=fresh_app; route=node2")
    }

    func testTargetAcademicHomeUrlAcceptsMatrixJSessionId() {
        XCTAssertTrue(AcademicWebLoginView.isTargetAcademicHomeURL(
            URL(string: "https://jwgl.zznu.edu.cn/jwglxt/xtgl/index_initMenu.html;jsessionid=ABCDEF123?gnmkdm=index")!
        ))
    }

    func testLoginAcademicImportsScheduleStudentAndMultiTermGradesInDemoMode() async throws {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: true)
        env.schedule = nil
        env.gradeSnapshots = []

        _ = try await NishiSessionActions.loginAcademic(env: env, account: "2024001", password: "secret")
        XCTAssertFalse(env.schedule?.courses.isEmpty ?? true)
        XCTAssertFalse(env.schedule?.student.name.isEmpty ?? true)
        XCTAssertFalse(env.gradeSnapshots.isEmpty)
    }
}
