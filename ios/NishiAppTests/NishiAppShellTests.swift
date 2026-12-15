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

    func testNormalizedPeriodTimesUpgradesLegacy12PeriodScheduleTo13() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        var legacySettings = AppSettings()
        legacySettings.periodTimes = Array(defaultPeriodTimes().prefix(12))
        store.saveSettings(legacySettings)

        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)
        XCTAssertEqual(env.settings.periodTimes.count, 13)
        XCTAssertEqual(env.settings.periodTimes.last?.period, 13)
        XCTAssertEqual(env.settings.periodTimes.last?.startText, "20:20")
        XCTAssertEqual(env.settings.periodTimes.last?.endText, "21:05")
        XCTAssertEqual(store.loadSettings().periodTimes.count, 13)
    }

    func testDisplayUtilsCleansVerboseDormRoomNames() {
        XCTAssertEqual(NishiDisplayUtils.cleanDormRoomName("西校区_怡馨公寓 2_1层_9113房间"), "怡馨公寓 2 · 9113")
        XCTAssertEqual(NishiDisplayUtils.cleanDormRoomName("东校区 · 3号公寓 412"), "3号公寓 412")
        XCTAssertEqual(NishiDisplayUtils.cleanDormRoomName("9113房间"), "9113室")
        XCTAssertEqual(NishiDisplayUtils.cleanDormRoomName(nil), "")

        let cal = NishiFormat.shanghaiCalendar
        let sunday = cal.date(from: DateComponents(year: 2026, month: 12, day: 6))!
        let aligned = NishiDisplayUtils.mondayAlignedWeekStart(from: sunday)
        let comps = cal.dateComponents([.year, .month, .day], from: aligned)
        XCTAssertEqual(comps.year, 2026)
        XCTAssertEqual(comps.month, 11)
        XCTAssertEqual(comps.day, 30)
    }

    func testCustomCourseCrudAndHiddenCourseToggle() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)

        let evening = CustomCourse(
            id: "c1",
            name: "晚间算法专题",
            place: "图书馆 A302",
            teacher: "张老师",
            dayOfWeek: 3,
            startPeriod: 12,
            endPeriod: 13,
            startWeek: 1,
            endWeek: 16,
            oddOnly: true,
            evenOnly: false
        )
        env.addCustomCourse(evening)
        XCTAssertEqual(env.customCourses.count, 1)
        XCTAssertEqual(env.courses(forWeek: 1, dayOfWeek: 3).first?.endPeriod, 13)
        XCTAssertTrue(env.courses(forWeek: 2, dayOfWeek: 3).isEmpty)

        var updated = evening
        updated.place = "信息楼 B201"
        updated.oddOnly = false
        updated.evenOnly = true
        env.updateCustomCourse(updated)
        XCTAssertEqual(env.courses(forWeek: 2, dayOfWeek: 3).first?.place, "信息楼 B201")
        XCTAssertTrue(env.courses(forWeek: 1, dayOfWeek: 3).isEmpty)

        let block = env.courses(forWeek: 2, dayOfWeek: 3).first!
        XCTAssertEqual(env.customCourse(matching: block)?.id, "c1")

        let imported = CourseBlock(
            name: "微积分",
            place: "一号楼 101",
            teacher: "李老师",
            dayOfWeek: 4,
            startPeriod: 1,
            endPeriod: 2,
            weeks: [2]
        )
        env.schedule = CachedSchedule(xnm: 2026, term: 1, fetchedAt: 1_700_000_000_000, courses: [imported], maxWeek: 18)
        XCTAssertEqual(env.courses(forWeek: 2, dayOfWeek: 4).count, 1)

        env.setCourseHidden(imported, hidden: true)
        XCTAssertTrue(env.courses(forWeek: 2, dayOfWeek: 4).isEmpty)

        env.restoreAllHiddenCourses()
        XCTAssertEqual(env.courses(forWeek: 2, dayOfWeek: 4).count, 1)

        env.deleteCustomCourse(id: "c1")
        XCTAssertTrue(env.customCourses.isEmpty)
    }

    func testHiddenCoursesPersistAcrossEditsAndRestoreOnlyTheChosenCourse() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain)
        let server = CourseBlock(name: "英语", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1])
        var custom = CustomCourse(
            id: "local", name: "英语", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, startWeek: 1, endWeek: 4
        )
        let schedule = CachedSchedule(courses: [server])
        env.schedule = schedule
        store.saveSchedule(schedule)
        env.addCustomCourse(custom)
        XCTAssertNil(env.customCourse(matching: server))
        env.setCourseHidden(server, hidden: true)
        env.setCourseHidden(custom.toCourseBlock(), hidden: true)
        custom.name = "口语"
        env.updateCustomCourse(custom)

        let reloaded = AppEnvironment(localStore: store, keychain: keychain)
        XCTAssertTrue(reloaded.allMergedCourses.isEmpty)
        XCTAssertEqual(reloaded.hiddenCourses, [server, custom.toCourseBlock()])
        reloaded.setCourseHidden(server, hidden: false)
        XCTAssertEqual(reloaded.allMergedCourses, [server])
        XCTAssertEqual(reloaded.hiddenCourses, [custom.toCourseBlock()])
        XCTAssertEqual(store.loadSettings().hiddenCourseKeys, [custom.toCourseBlock().stableKey])
        reloaded.setCourseHidden(custom.toCourseBlock(), hidden: false)
        XCTAssertTrue(reloaded.hiddenCourses.isEmpty)
        XCTAssertEqual(reloaded.allMergedCourses.count, 2)
        reloaded.setCourseHidden(server, hidden: true)
        reloaded.setCourseHidden(custom.toCourseBlock(), hidden: true)
        reloaded.deleteCustomCourse(id: custom.id)
        XCTAssertEqual(store.loadSettings().hiddenCourseKeys, [server.stableKey])
    }

    func testLegacyHiddenImportedCourseStaysArchivedAfterScheduleCleared() throws {
        let store = makeTempStore()
        let server = CourseBlock(name: "英语", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1])
        let custom = CustomCourse(
            id: "local", name: "英语", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, startWeek: 1, endWeek: 4
        )
        let encoded = try JSONEncoder().encode(AppSettings(hiddenCourseKeys: [server.stableKey]))
        var legacy = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        legacy.removeValue(forKey: "usesCustomCourseIDsForHiding")
        let data = try JSONSerialization.data(withJSONObject: legacy)
        store.saveSettings(try JSONDecoder().decode(AppSettings.self, from: data))
        store.saveSchedule(CachedSchedule(courses: [server]))
        store.saveCustomCourses([custom])
        let env = AppEnvironment(localStore: store, keychain: InMemoryKeychainStore())
        XCTAssertEqual(env.hiddenCourses, [server])
        XCTAssertTrue(store.loadSettings().usesCustomCourseIDsForHiding)

        store.saveSchedule(CachedSchedule())
        let reloaded = AppEnvironment(localStore: store, keychain: InMemoryKeychainStore())
        XCTAssertEqual(reloaded.allMergedCourses, [custom.toCourseBlock()])
        XCTAssertEqual(reloaded.settings.hiddenCourseKeys, [server.stableKey])
    }

    func testShowWeekendPersistsIntoAppSettings() {
        let store = makeTempStore()
        let keychain = InMemoryKeychainStore()
        let env = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)

        XCTAssertTrue(env.showWeekend)
        env.showWeekend = false
        XCTAssertFalse(env.settings.showWeekend)
        XCTAssertFalse(store.loadSettings().showWeekend)

        let restored = AppEnvironment(localStore: store, keychain: keychain, launchDemo: false)
        XCTAssertFalse(restored.showWeekend)
    }
}
