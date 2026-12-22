import Foundation
import NishiCore
import Observation
import SwiftUI
#if canImport(WebKit)
import WebKit
#endif
#if canImport(WidgetKit) && !NISHI_SIDELOAD_ONLY
import WidgetKit
#endif

public enum MainTab: String, CaseIterable, Hashable {
    case home
    case schedule
    case learning
    case services
    case profile
}

public struct ClassProgressInfo: Equatable {
    public let course: CourseBlock
    public let startTimeText: String
    public let endTimeText: String
    public let isInProgress: Bool
    public let progress: Double
    public let minutesRemainingOrUntil: Int
}

private actor AcademicCookieGate {
    private var pendingCookieHeader: String?
    private let client: AcademicClient

    init(client: AcademicClient, initialCookieHeader: String?) {
        self.client = client
        let trimmed = initialCookieHeader?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.pendingCookieHeader = trimmed.isEmpty ? nil : trimmed
    }

    func seedIfNeeded() async {
        guard let header = pendingCookieHeader else { return }
        pendingCookieHeader = nil
        await client.seedSessionCookie(header)
    }

    func replaceSessionCookie(_ header: String) async {
        pendingCookieHeader = nil
        await client.seedSessionCookie(header)
    }

    func invalidatePending() {
        pendingCookieHeader = nil
    }
}

private final class RestoringAcademicService: AcademicServicing, @unchecked Sendable {
    private let client: AcademicClient
    private let gate: AcademicCookieGate

    init(client: AcademicClient, initialCookieHeader: String?) {
        self.client = client
        self.gate = AcademicCookieGate(client: client, initialCookieHeader: initialCookieHeader)
    }

    func login(account: String, password: String) async throws {
        await gate.invalidatePending()
        try await client.login(account: account, password: password)
    }

    func seedSessionCookie(_ cookieHeader: String) async {
        await gate.replaceSessionCookie(cookieHeader)
    }

    func fetchSchedule(term: TermSpec?) async throws -> CachedSchedule {
        await gate.seedIfNeeded()
        return try await client.fetchSchedule(term: term)
    }

    func fetchStudentInfo() async throws -> StudentInfo? {
        await gate.seedIfNeeded()
        return try await client.fetchStudentInfo()
    }

    func fetchAllGrades(preferredTerm: TermSpec) async throws -> [GradeSnapshot] {
        await gate.seedIfNeeded()
        return try await client.fetchAllGrades(preferredTerm: preferredTerm)
    }

    func fetchGrades(term: TermSpec) async throws -> GradeSnapshot {
        await gate.seedIfNeeded()
        return try await client.fetchGrades(term: term)
    }

    func fetchExams(term: TermSpec) async throws -> [ExamRecord] {
        await gate.seedIfNeeded()
        return try await client.fetchExams(term: term)
    }

    func fetchNotifications() async throws -> [AcademicNotice] {
        await gate.seedIfNeeded()
        return try await client.fetchNotifications()
    }

    func fetchSelectedCourses(term: TermSpec) async throws -> [SelectedCourse] {
        await gate.seedIfNeeded()
        return try await client.fetchSelectedCourses(term: term)
    }

    func fetchAcademicOverview() async throws -> AcademicOverview {
        await gate.seedIfNeeded()
        return try await client.fetchAcademicOverview()
    }
}

@Observable
@MainActor
public final class AppEnvironment {
    public let localStore: NishiLocalStore
    public let keychain: KeychainStoring

    public private(set) var sessionEpoch: Int = 0
    private var washGeneration: UInt64 = 0
    var washScope: WashSessionScope {
        WashSessionScope(appEpoch: sessionEpoch, washGeneration: washGeneration)
    }

    /// Both wash entry points and the services summary share this generation.
    /// Do not invalidate unrelated services on a laundry-only account change.
    func advanceWashSession() {
        washGeneration &+= 1
    }

    public private(set) var isDemoMode: Bool = false
    public var hasAcademicSession: Bool = false

    // The Services and Profile navigation stacks can both keep the pickup page open.
    @ObservationIgnored private lazy var devicePickupIdentity = PickupIdentityModel()
    private var demoPickupIdentity: PickupIdentityModel?
    var pickupIdentity: PickupIdentityModel {
        demoPickupIdentity ?? devicePickupIdentity
    }

    @ObservationIgnored private lazy var devicePickupGraph = PickupGraph.makeDevice(keychain: keychain)
    private var demoPickupGraph: PickupGraph?
    var pickupGraph: PickupGraph {
        demoPickupGraph ?? devicePickupGraph
    }

    private var xuexitongCookieStore: MemoryCookieStore
    private var academicCookieStore: MemoryCookieStore

    public private(set) var xuexitongService: any XuexitongServicing
    public private(set) var academicService: any AcademicServicing
    public private(set) var electricityService: any ElectricityServicing
    public private(set) var waterService: any WaterServicing
    public private(set) var washService: any WashServicing
    public private(set) var pocketService: any PocketServicing
    public private(set) var updateChecker: any UpdateChecking
    public var pendingPocketActivityId: Int64?

    public var settings: AppSettings
    public var schedule: CachedSchedule?
    public var customCourses: [CustomCourse]
    public var notes: [CourseNote]
    public var changes: [CourseChange]
    public var gradeSnapshots: [GradeSnapshot]
    public var notices: [XuexitongNotice]
    public var electricitySnapshot: ElectricitySnapshot?

    public var selectedTab: MainTab = .home
    public var selectedWeek: Int = 1
    public var showWeekend: Bool {
        get { settings.showWeekend }
        set {
            guard settings.showWeekend != newValue else { return }
            settings.showWeekend = newValue
            if !isDemoMode {
                localStore.saveSettings(settings)
            }
        }
    }

    public init(
        localStore: NishiLocalStore = NishiLocalStore(),
        keychain: KeychainStoring = KeychainStore(),
        launchDemo: Bool = false
    ) {
        self.localStore = localStore
        self.keychain = keychain

        let xxtStore = MemoryCookieStore(initialSerialized: keychain.loadString(forKey: KeychainKey.xuexitongCookies))
        let acadStore = MemoryCookieStore()
        let savedAcademicCookie = keychain.loadString(forKey: KeychainKey.academicCookies)

        self.xuexitongCookieStore = xxtStore
        self.academicCookieStore = acadStore
        self.xuexitongService = XuexitongClient(cookieStore: xxtStore)
        self.academicService = RestoringAcademicService(
            client: AcademicClient(cookieStore: acadStore),
            initialCookieHeader: savedAcademicCookie
        )
        self.electricityService = ElectricityClient()
        self.waterService = WaterClient()
        self.washService = WashClient()
        self.pocketService = PocketClient(keychain: keychain)
        self.updateChecker = GitHubUpdateChecker()

        self.hasAcademicSession = !(savedAcademicCookie?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        var loadedSettings = localStore.loadSettings()
        let normalizedPeriods = Self.normalizedPeriodTimes(loadedSettings.periodTimes)
        if loadedSettings.periodTimes != normalizedPeriods {
            loadedSettings.periodTimes = normalizedPeriods
            localStore.saveSettings(loadedSettings)
        }
        self.settings = loadedSettings
        self.schedule = localStore.loadSchedule()
        self.customCourses = localStore.loadCustomCourses()
        self.notes = localStore.loadNotes()
        self.changes = localStore.loadChanges()
        self.gradeSnapshots = localStore.loadGradeSnapshots()
        self.notices = localStore.loadNotices()
        self.electricitySnapshot = localStore.loadElectricitySnapshot()
        self.selectedWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: settings.termStartDate),
            termWeeks: settings.termWeeks
        )

        if launchDemo {
            enableDemoMode()
        } else {
            migrateHiddenCourseKeys()
        }
    }

    public func isValidSession(epoch: Int, demo: Bool) -> Bool {
        sessionEpoch == epoch && isDemoMode == demo
    }

    public func enableDemoMode() {
        sessionEpoch &+= 1
        isDemoMode = true
        demoPickupIdentity = PickupIdentityModel(store: MemoryIdentityPreferenceStore())
        demoPickupGraph = PickupGraph.makeDemo()
        hasAcademicSession = true
        xuexitongService = DemoXuexitongService()
        academicService = DemoAcademicService()
        electricityService = DemoElectricityService()
        waterService = DemoWaterService()
        washService = DemoWashService()
        pocketService = DemoPocketService()
        updateChecker = DemoUpdateChecker()

        let term = TermCalculator.autoTerm()
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        let start = cal.date(byAdding: .weekOfYear, value: -6, to: Date()) ?? Date()
        let mondayStart = TermCalculator.weekStart(termStart: start, week: 1)
        settings.xnm = term.xnm
        settings.term = term.term
        settings.termStartTimestamp = mondayStart.timeIntervalSince1970
        settings.termWeeks = 18

        schedule = DemoFixtures.schedule(term: term)
        customCourses = DemoFixtures.customCourses()
        notes = DemoFixtures.notes()
        changes = DemoFixtures.courseChanges()
        gradeSnapshots = DemoFixtures.gradeSnapshots(term: term)
        notices = DemoFixtures.notices()
        electricitySnapshot = DemoFixtures.electricitySnapshot()
        selectedWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: settings.termStartDate),
            termWeeks: settings.termWeeks
        )
        // Intentionally do NOT call syncWidgetSnapshot() in demo mode so the real widget snapshot is preserved.
    }

    public func exitDemoMode() {
        sessionEpoch &+= 1
        isDemoMode = false
        demoPickupIdentity = nil
        demoPickupGraph = nil

        let xxtStore = MemoryCookieStore(initialSerialized: keychain.loadString(forKey: KeychainKey.xuexitongCookies))
        let acadStore = MemoryCookieStore()
        let savedAcademicCookie = keychain.loadString(forKey: KeychainKey.academicCookies)

        self.xuexitongCookieStore = xxtStore
        self.academicCookieStore = acadStore
        self.xuexitongService = XuexitongClient(cookieStore: xxtStore)
        self.academicService = RestoringAcademicService(
            client: AcademicClient(cookieStore: acadStore),
            initialCookieHeader: savedAcademicCookie
        )
        self.electricityService = ElectricityClient()
        self.waterService = WaterClient()
        self.washService = WashClient()
        self.pocketService = PocketClient(keychain: keychain)
        self.updateChecker = GitHubUpdateChecker()

        self.hasAcademicSession = !(savedAcademicCookie?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        var loadedSettings = localStore.loadSettings()
        let normalizedPeriods = Self.normalizedPeriodTimes(loadedSettings.periodTimes)
        if loadedSettings.periodTimes != normalizedPeriods {
            loadedSettings.periodTimes = normalizedPeriods
            localStore.saveSettings(loadedSettings)
        }
        self.settings = loadedSettings
        self.schedule = localStore.loadSchedule()
        self.customCourses = localStore.loadCustomCourses()
        self.notes = localStore.loadNotes()
        self.changes = localStore.loadChanges()
        self.gradeSnapshots = localStore.loadGradeSnapshots()
        self.notices = localStore.loadNotices()
        self.electricitySnapshot = localStore.loadElectricitySnapshot()
        self.selectedWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: settings.termStartDate),
            termWeeks: settings.termWeeks
        )
        migrateHiddenCourseKeys()
        syncWidgetSnapshot()
    }

    public func persistXuexitongCookies() async throws {
        guard !isDemoMode else { return }
        let epoch = sessionEpoch
        let dumped = await xuexitongCookieStore.dump()
        guard epoch == sessionEpoch else { throw CancellationError() }
        guard !dumped.isEmpty, dumped != "[]" else { return }
        try keychain.saveString(dumped, forKey: KeychainKey.xuexitongCookies)
    }

    public func persistAcademicCookies(_ explicitHeader: String? = nil) async throws {
        if let explicitHeader, !explicitHeader.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let epoch = sessionEpoch
            await academicService.seedSessionCookie(explicitHeader)
            guard sessionEpoch == epoch else { throw CancellationError() }
            if !isDemoMode {
                try keychain.saveString(explicitHeader, forKey: KeychainKey.academicCookies)
            }
            hasAcademicSession = true
            return
        }
        if isDemoMode {
            hasAcademicSession = true
            return
        }
        let baseUrl = URL(string: AcademicClient.defaultBaseUrl) ?? URL(string: "https://jwgl.zznu.edu.cn/jwglxt/")!
        let epoch = sessionEpoch
        let header = await academicCookieStore.header(for: baseUrl)
        guard sessionEpoch == epoch else { throw CancellationError() }
        guard !header.isEmpty else {
            throw NishiError.server("教务登录未返回有效 Cookie，请改用网页登录导入")
        }
        try keychain.saveString(header, forKey: KeychainKey.academicCookies)
        hasAcademicSession = true
    }

    func replaceSchedule(_ value: CachedSchedule, source: ScheduleOrigin) {
        guard !value.courses.isEmpty else { return }
        var updated = value
        updated.origin = source
        changes = CourseChange.diff(from: schedule, to: updated)
        schedule = updated
        if !isDemoMode {
            localStore.saveSchedule(updated)
            localStore.saveChanges(changes)
        }
    }

    func discardXuexitongSchedule() {
        guard schedule?.origin == .xuexitong else { return }
        schedule = nil
        changes = []
        if !isDemoMode {
            localStore.clearSchedule()
            localStore.saveChanges([])
            syncWidgetSnapshot()
        }
    }

    func clearAcademicData() {
        schedule = nil
        changes = []
        notes = []
        customCourses = []
        gradeSnapshots = []
        electricitySnapshot = nil
        settings.hiddenCourseKeys = []
        settings.lastScheduleSyncAt = 0
        guard !isDemoMode else { return }
        localStore.clearSchedule()
        localStore.saveSettings(settings)
        localStore.saveCustomCourses([])
        localStore.saveNotes([])
        localStore.saveChanges([])
        localStore.saveGradeSnapshots([])
        localStore.clearElectricity()
        keychain.delete(forKey: KeychainKey.electricityAccount)
        syncWidgetSnapshot()
    }

    public func signOutXuexitong() {
        sessionEpoch &+= 1
        let oldStore = xuexitongCookieStore
        Task { await oldStore.clear() }
        let freshStore = MemoryCookieStore()
        xuexitongCookieStore = freshStore
        if !isDemoMode {
            xuexitongService = XuexitongClient(cookieStore: freshStore)
        }
        discardXuexitongSchedule()
        notices = []
        settings.xuexitongReadIds = []
        settings.xuexitongArchivedIds = []
        settings.doneTaskKeys = []
        settings.xuexitongBaselineDone = false
        settings.xuexitongLastFetchAt = 0
        if !isDemoMode {
            localStore.saveNotices([])
            localStore.saveSettings(settings)
            keychain.delete(forKey: KeychainKey.xuexitongPhone)
            keychain.delete(forKey: KeychainKey.xuexitongPassword)
            keychain.delete(forKey: KeychainKey.xuexitongCookies)
        }
        syncWidgetSnapshot()
    }

    public func openPocketActivity(_ id: Int64) {
        selectedTab = .home
        pendingPocketActivityId = id
    }

    public func consumePocketActivity() {
        pendingPocketActivityId = nil
    }

    public func signOutAcademic() {
        sessionEpoch &+= 1
        let oldStore = academicCookieStore
        Task { await oldStore.clear() }
        let freshStore = MemoryCookieStore()
        academicCookieStore = freshStore
        hasAcademicSession = false
        if !isDemoMode {
            academicService = RestoringAcademicService(client: AcademicClient(cookieStore: freshStore), initialCookieHeader: nil)
        }
        clearAcademicData()
        if !isDemoMode {
            keychain.delete(forKey: KeychainKey.academicAccount)
            keychain.delete(forKey: KeychainKey.academicCookies)
            purgeAcademicWebData()
        }
    }

    private func purgeAcademicWebData() {
        #if canImport(WebKit)
        let store = WKWebsiteDataStore.default()
        store.fetchDataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes()) { records in
            let targets = records.filter { $0.displayName.localizedCaseInsensitiveContains("zznu.edu.cn") }
            guard !targets.isEmpty else { return }
            store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), for: targets) {}
        }
        #endif
    }

    public var hasAnyScheduleOrSession: Bool {
        isDemoMode
            || !(schedule?.courses.isEmpty ?? true)
            || !customCourses.isEmpty
            || !(keychain.loadString(forKey: KeychainKey.xuexitongCookies)?.isEmpty ?? true)
            || hasAcademicSession
            || !gradeSnapshots.isEmpty
    }

    public var unreadNoticeCount: Int {
        let readSet = Set(settings.xuexitongReadIds)
        let archivedSet = Set(settings.xuexitongArchivedIds)
        return notices.filter { $0.serverUnread && !readSet.contains($0.id) && !archivedSet.contains($0.id) }.count
    }

    public var pendingTasks: [TaskItem] {
        let done = Set(settings.doneTaskKeys)
        return NoticeExtract.buildTasks(notices: notices).filter { $0.status != .closed && !done.contains($0.key) }
    }

    private var courseVisibility: CourseVisibility {
        CourseVisibility(
            imported: schedule?.courses ?? [], custom: customCourses, hiddenKeys: settings.hiddenCourseKeys
        )
    }

    public var allMergedCourses: [CourseBlock] { courseVisibility.visible }
    public var hiddenCourses: [CourseBlock] { courseVisibility.hidden }

    private func migrateHiddenCourseKeys() {
        // 只判断一次来源。以后注销或切换学期，已归档的教务课不能误伤同名自建课。
        guard !settings.usesCustomCourseIDsForHiding else { return }
        settings.hiddenCourseKeys = CourseVisibility.migratedKeys(
            settings.hiddenCourseKeys, imported: schedule?.courses ?? [], custom: customCourses
        )
        settings.usesCustomCourseIDsForHiding = true
        if !isDemoMode { localStore.saveSettings(settings) }
    }

    public func courses(forWeek week: Int, dayOfWeek: Int? = nil) -> [CourseBlock] {
        allMergedCourses.filter { block in
            block.coversWeek(week) && (dayOfWeek == nil || block.dayOfWeek == dayOfWeek)
        }
    }

    public func currentOrNextClass(at date: Date = Date()) -> ClassProgressInfo? {
        let week = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: settings.termStartDate, today: date),
            termWeeks: settings.termWeeks
        )
        let weekday = TermCalculator.isoWeekday(of: date)
        let todayCourses = courses(forWeek: week, dayOfWeek: weekday)
        guard !todayCourses.isEmpty else { return nil }

        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        let comps = cal.dateComponents([.hour, .minute], from: date)
        let nowMin = (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
        let periods = Dictionary(uniqueKeysWithValues: settings.periodTimes.map { ($0.period, $0) })

        for course in todayCourses {
            guard let startP = periods[course.startPeriod],
                  let endP = periods[course.endPeriod] ?? periods[course.startPeriod] else { continue }
            let startMin = startP.startMinutesFromMidnight
            let endMin = endP.endMinutesFromMidnight
            if nowMin >= startMin && nowMin < endMin {
                let total = max(1, endMin - startMin)
                let progress = Double(nowMin - startMin) / Double(total)
                return ClassProgressInfo(
                    course: course,
                    startTimeText: startP.startText,
                    endTimeText: endP.endText,
                    isInProgress: true,
                    progress: min(max(progress, 0), 1),
                    minutesRemainingOrUntil: max(1, endMin - nowMin)
                )
            }
            if nowMin < startMin {
                return ClassProgressInfo(
                    course: course,
                    startTimeText: startP.startText,
                    endTimeText: endP.endText,
                    isInProgress: false,
                    progress: 0,
                    minutesRemainingOrUntil: startMin - nowMin
                )
            }
        }
        return nil
    }

    public static func normalizedPeriodTimes(_ raw: [PeriodTime]) -> [PeriodTime] {
        let defaults = defaultPeriodTimes()
        var byPeriod: [Int: PeriodTime] = [:]
        for p in raw where p.period >= 1 {
            if byPeriod[p.period] == nil {
                byPeriod[p.period] = p
            }
        }
        for d in defaults where byPeriod[d.period] == nil {
            byPeriod[d.period] = d
        }
        return byPeriod.values.sorted { $0.period < $1.period }
    }

    public func ensure13PeriodTimes() {
        let normalized = Self.normalizedPeriodTimes(settings.periodTimes)
        guard settings.periodTimes != normalized else { return }
        settings.periodTimes = normalized
        if !isDemoMode {
            localStore.saveSettings(settings)
        }
    }

    public func addCustomCourse(_ course: CustomCourse) {
        customCourses.append(course)
        if !isDemoMode { localStore.saveCustomCourses(customCourses) }
        syncWidgetSnapshot()
    }

    public func updateCustomCourse(_ course: CustomCourse) {
        if let idx = customCourses.firstIndex(where: { $0.id == course.id }) {
            customCourses[idx] = course
        } else {
            customCourses.append(course)
        }
        if !isDemoMode { localStore.saveCustomCourses(customCourses) }
        syncWidgetSnapshot()
    }

    public func deleteCustomCourse(id: String) {
        guard let course = customCourses.first(where: { $0.id == id }) else { return }
        let key = course.toCourseBlock().stableKey
        customCourses.removeAll { $0.id == id }
        if settings.hiddenCourseKeys.contains(key) {
            settings.hiddenCourseKeys.removeAll { $0 == key }
            if !isDemoMode { localStore.saveSettings(settings) }
        }
        if !isDemoMode { localStore.saveCustomCourses(customCourses) }
        syncWidgetSnapshot()
    }

    public func customCourse(matching block: CourseBlock) -> CustomCourse? {
        guard let id = block.customCourseID else { return nil }
        return customCourses.first { $0.id == id }
    }

    public func setCourseHidden(_ block: CourseBlock, hidden: Bool) {
        let key = block.stableKey
        if hidden {
            if !settings.hiddenCourseKeys.contains(key) {
                settings.hiddenCourseKeys.append(key)
            }
        } else {
            settings.hiddenCourseKeys.removeAll { $0 == key }
        }
        if !isDemoMode { localStore.saveSettings(settings) }
        syncWidgetSnapshot()
    }

    public func restoreAllHiddenCourses() {
        guard !settings.hiddenCourseKeys.isEmpty else { return }
        settings.hiddenCourseKeys.removeAll()
        if !isDemoMode { localStore.saveSettings(settings) }
        syncWidgetSnapshot()
    }

    public func saveNote(_ note: CourseNote) {
        if let idx = notes.firstIndex(where: { $0.id == note.id }) {
            notes[idx] = note
        } else {
            notes.insert(note, at: 0)
        }
        if !isDemoMode { localStore.saveNotes(notes) }
    }

    public func toggleNoteDone(id: String) {
        guard let idx = notes.firstIndex(where: { $0.id == id }) else { return }
        notes[idx].done.toggle()
        if !isDemoMode { localStore.saveNotes(notes) }
    }

    public func deleteNote(id: String) {
        notes.removeAll { $0.id == id }
        if !isDemoMode { localStore.saveNotes(notes) }
    }

    public func updateColorScheme(_ pref: AppColorSchemePreference) {
        settings.colorScheme = pref
        if !isDemoMode { localStore.saveSettings(settings) }
    }

    public func syncWidgetSnapshot() {
        guard !isDemoMode else { return }
        let snapshot = WidgetScheduleSnapshot(
            termStartTimestamp: settings.termStartTimestamp,
            termWeeks: settings.termWeeks,
            periodTimes: settings.periodTimes,
            courses: allMergedCourses
        )
        localStore.saveWidgetSnapshot(snapshot)

        let groupId = (Bundle.main.object(forInfoDictionaryKey: "NishiAppGroupId") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedGroupId = (groupId?.isEmpty == false ? groupId! : NishiLocalStore.sharedAppGroupId)
        if let containerUrl = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: resolvedGroupId),
           let data = try? JSONEncoder().encode(snapshot) {
            let url = containerUrl.appendingPathComponent("widget_schedule_snapshot.json")
            do { try data.write(to: url, options: .atomic) }
            catch { if snapshot.courses.isEmpty { try? FileManager.default.removeItem(at: url) } }
        }

        #if canImport(WidgetKit) && !NISHI_SIDELOAD_ONLY
        WidgetCenter.shared.reloadTimelines(ofKind: "NextClassWidget")
        #endif
    }

    public var preferredColorScheme: ColorScheme? {
        switch settings.colorScheme {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}
