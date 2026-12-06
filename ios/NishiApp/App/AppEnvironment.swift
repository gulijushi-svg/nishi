import Foundation
import NishiCore
import Observation
import SwiftUI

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

@Observable
@MainActor
public final class AppEnvironment {
    public let localStore: NishiLocalStore
    public let keychain: KeychainStoring

    public private(set) var isDemoMode: Bool = false
    public private(set) var xuexitongService: any XuexitongServicing
    public private(set) var academicService: any AcademicServicing
    public private(set) var electricityService: any ElectricityServicing
    public private(set) var waterService: any WaterServicing
    public private(set) var washService: any WashServicing
    public private(set) var updateChecker: any UpdateChecking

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

    public init(
        localStore: NishiLocalStore = NishiLocalStore(),
        keychain: KeychainStoring = KeychainStore(),
        launchDemo: Bool = false
    ) {
        self.localStore = localStore
        self.keychain = keychain
        self.xuexitongService = XuexitongClient()
        self.academicService = AcademicClient()
        self.electricityService = ElectricityClient()
        self.waterService = WaterClient()
        self.washService = WashClient()
        self.updateChecker = GitHubUpdateChecker()

        self.settings = localStore.loadSettings()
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
        }
    }

    public func enableDemoMode() {
        isDemoMode = true
        xuexitongService = DemoXuexitongService()
        academicService = DemoAcademicService()
        electricityService = DemoElectricityService()
        waterService = DemoWaterService()
        washService = DemoWashService()
        updateChecker = DemoUpdateChecker()

        let term = TermCalculator.autoTerm()
        let start = Calendar(identifier: .gregorian).date(byAdding: .weekOfYear, value: -6, to: Date()) ?? Date()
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
        syncWidgetSnapshot()
    }

    public func exitDemoMode() {
        isDemoMode = false
        xuexitongService = XuexitongClient()
        academicService = AcademicClient()
        electricityService = ElectricityClient()
        waterService = WaterClient()
        washService = WashClient()
        updateChecker = GitHubUpdateChecker()

        settings = localStore.loadSettings()
        schedule = localStore.loadSchedule()
        customCourses = localStore.loadCustomCourses()
        notes = localStore.loadNotes()
        changes = localStore.loadChanges()
        gradeSnapshots = localStore.loadGradeSnapshots()
        notices = localStore.loadNotices()
        electricitySnapshot = localStore.loadElectricitySnapshot()
        selectedWeek = TermCalculator.clampWeek(
            TermCalculator.weekOf(termStart: settings.termStartDate),
            termWeeks: settings.termWeeks
        )
    }

    public var hasAnyScheduleOrSession: Bool {
        isDemoMode
            || !(schedule?.courses.isEmpty ?? true)
            || !customCourses.isEmpty
            || !(keychain.loadString(forKey: KeychainKey.xuexitongCookies)?.isEmpty ?? true)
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

    public var allMergedCourses: [CourseBlock] {
        let hidden = Set(settings.hiddenCourseKeys)
        let base = (schedule?.courses ?? []).filter { !hidden.contains($0.stableKey) }
        let custom = customCourses.map { $0.toCourseBlock() }
        return (base + custom).sorted {
            if $0.dayOfWeek != $1.dayOfWeek { return $0.dayOfWeek < $1.dayOfWeek }
            return $0.startPeriod < $1.startPeriod
        }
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

    public func addCustomCourse(_ course: CustomCourse) {
        customCourses.append(course)
        if !isDemoMode { localStore.saveCustomCourses(customCourses) }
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
        localStore.saveWidgetSnapshot(
            WidgetScheduleSnapshot(
                termStartTimestamp: settings.termStartTimestamp,
                termWeeks: settings.termWeeks,
                periodTimes: settings.periodTimes,
                courses: allMergedCourses
            )
        )
    }

    public var preferredColorScheme: ColorScheme? {
        switch settings.colorScheme {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}
