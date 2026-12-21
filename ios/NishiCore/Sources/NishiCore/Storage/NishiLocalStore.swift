import Foundation

public enum AppColorSchemePreference: String, Codable, Sendable, CaseIterable {
    case system
    case light
    case dark

    public var label: String {
        switch self {
        case .system: return "跟随系统"
        case .light: return "浅色"
        case .dark: return "深色"
        }
    }
}

public struct AppSettings: Codable, Sendable, Equatable {
    public var xnm: Int
    public var term: Int
    public var termStartTimestamp: TimeInterval
    public var termWeeks: Int
    public var periodTimes: [PeriodTime]
    public var colorScheme: AppColorSchemePreference
    public var hiddenCourseKeys: [String]
    public var usesCustomCourseIDsForHiding = true
    public var waterSelectedId: String
    public var xuexitongReadIds: [String]
    public var xuexitongArchivedIds: [String]
    public var doneTaskKeys: [String]
    public var xuexitongBaselineDone: Bool
    public var xuexitongLastFetchAt: Int64
    public var lastScheduleSyncAt: Int64
    public var showWeekend: Bool = true

    public init(
        xnm: Int = TermCalculator.autoTerm().xnm,
        term: Int = TermCalculator.autoTerm().term,
        termStartTimestamp: TimeInterval? = nil,
        termWeeks: Int = 18,
        periodTimes: [PeriodTime] = defaultPeriodTimes(),
        colorScheme: AppColorSchemePreference = .system,
        hiddenCourseKeys: [String] = [],
        waterSelectedId: String = "",
        xuexitongReadIds: [String] = [],
        xuexitongArchivedIds: [String] = [],
        doneTaskKeys: [String] = [],
        xuexitongBaselineDone: Bool = false,
        xuexitongLastFetchAt: Int64 = 0,
        lastScheduleSyncAt: Int64 = 0,
        showWeekend: Bool = true
    ) {
        self.xnm = xnm
        self.term = term
        self.termStartTimestamp = termStartTimestamp ?? TermCalculator.defaultTermStart(xnm: xnm, term: term).timeIntervalSince1970
        self.termWeeks = termWeeks
        self.periodTimes = periodTimes
        self.colorScheme = colorScheme
        self.hiddenCourseKeys = hiddenCourseKeys
        self.waterSelectedId = waterSelectedId
        self.xuexitongReadIds = xuexitongReadIds
        self.xuexitongArchivedIds = xuexitongArchivedIds
        self.doneTaskKeys = doneTaskKeys
        self.xuexitongBaselineDone = xuexitongBaselineDone
        self.xuexitongLastFetchAt = xuexitongLastFetchAt
        self.lastScheduleSyncAt = lastScheduleSyncAt
        self.showWeekend = showWeekend
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        xnm = try values.decode(Int.self, forKey: .xnm)
        term = try values.decode(Int.self, forKey: .term)
        termStartTimestamp = try values.decode(TimeInterval.self, forKey: .termStartTimestamp)
        termWeeks = try values.decode(Int.self, forKey: .termWeeks)
        periodTimes = try values.decode([PeriodTime].self, forKey: .periodTimes)
        colorScheme = try values.decode(AppColorSchemePreference.self, forKey: .colorScheme)
        hiddenCourseKeys = try values.decode([String].self, forKey: .hiddenCourseKeys)
        usesCustomCourseIDsForHiding = try values.decodeIfPresent(Bool.self, forKey: .usesCustomCourseIDsForHiding)
            ?? hiddenCourseKeys.isEmpty
        waterSelectedId = try values.decode(String.self, forKey: .waterSelectedId)
        xuexitongReadIds = try values.decode([String].self, forKey: .xuexitongReadIds)
        xuexitongArchivedIds = try values.decode([String].self, forKey: .xuexitongArchivedIds)
        doneTaskKeys = try values.decode([String].self, forKey: .doneTaskKeys)
        xuexitongBaselineDone = try values.decode(Bool.self, forKey: .xuexitongBaselineDone)
        xuexitongLastFetchAt = try values.decode(Int64.self, forKey: .xuexitongLastFetchAt)
        lastScheduleSyncAt = try values.decode(Int64.self, forKey: .lastScheduleSyncAt)
        showWeekend = try values.decodeIfPresent(Bool.self, forKey: .showWeekend) ?? true
    }

    public var termStartDate: Date {
        Date(timeIntervalSince1970: termStartTimestamp)
    }

    public var currentTerm: TermSpec {
        TermSpec(xnm: xnm, term: term)
    }
}

public struct WidgetScheduleSnapshot: Codable, Sendable, Equatable {
    public var updatedAt: Date
    public var termStartTimestamp: TimeInterval
    public var termWeeks: Int
    public var periodTimes: [PeriodTime]
    public var courses: [CourseBlock]

    public init(
        updatedAt: Date = Date(),
        termStartTimestamp: TimeInterval,
        termWeeks: Int,
        periodTimes: [PeriodTime],
        courses: [CourseBlock]
    ) {
        self.updatedAt = updatedAt
        self.termStartTimestamp = termStartTimestamp
        self.termWeeks = termWeeks
        self.periodTimes = periodTimes
        self.courses = courses
    }
}

public final class NishiLocalStore: @unchecked Sendable {
    public static let sharedAppGroupId = "group.com.fengkao.timetable.ios"

    private let baseDirectory: URL
    private let encoder: JSONEncoder = {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return enc
    }()
    private let decoder = JSONDecoder()

    public init(baseDirectory: URL? = nil) {
        if let baseDirectory {
            self.baseDirectory = baseDirectory
        } else {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? FileManager.default.temporaryDirectory
            self.baseDirectory = appSupport.appendingPathComponent("Nishi", isDirectory: true)
        }
        try? FileManager.default.createDirectory(at: self.baseDirectory, withIntermediateDirectories: true)
    }

    public func loadSettings() -> AppSettings {
        guard var settings = load(AppSettings.self, filename: "settings.json") else { return AppSettings() }
        let defaults = defaultPeriodTimes()
        if settings.periodTimes.count < defaults.count {
            let saved = Dictionary(settings.periodTimes.map { ($0.period, $0) }, uniquingKeysWith: { first, _ in first })
            settings.periodTimes = defaults.map { saved[$0.period] ?? $0 }
        }
        return settings
    }

    public func saveSettings(_ settings: AppSettings) {
        save(settings, filename: "settings.json")
    }

    public func loadSchedule() -> CachedSchedule? {
        load(CachedSchedule.self, filename: "schedule.json")
    }

    public func saveSchedule(_ schedule: CachedSchedule) {
        save(schedule, filename: "schedule.json")
    }

    public func clearSchedule() {
        try? FileManager.default.removeItem(at: baseDirectory.appendingPathComponent("schedule.json"))
    }

    public func clearElectricity() {
        try? FileManager.default.removeItem(at: baseDirectory.appendingPathComponent("electricity.json"))
    }

    public func loadCustomCourses() -> [CustomCourse] {
        load([CustomCourse].self, filename: "custom_courses.json") ?? []
    }

    public func saveCustomCourses(_ courses: [CustomCourse]) {
        save(courses, filename: "custom_courses.json")
    }

    public func loadNotes() -> [CourseNote] {
        load([CourseNote].self, filename: "notes.json") ?? []
    }

    public func saveNotes(_ notes: [CourseNote]) {
        save(notes, filename: "notes.json")
    }

    public func loadChanges() -> [CourseChange] {
        load([CourseChange].self, filename: "changes.json") ?? []
    }

    public func saveChanges(_ changes: [CourseChange]) {
        save(changes, filename: "changes.json")
    }

    public func loadGradeSnapshots() -> [GradeSnapshot] {
        load([GradeSnapshot].self, filename: "grades.json") ?? []
    }

    public func saveGradeSnapshots(_ snapshots: [GradeSnapshot]) {
        save(snapshots, filename: "grades.json")
    }

    public func loadNotices() -> [XuexitongNotice] {
        load([XuexitongNotice].self, filename: "notices.json") ?? []
    }

    public func saveNotices(_ notices: [XuexitongNotice]) {
        save(notices, filename: "notices.json")
    }

    public func loadElectricitySnapshot() -> ElectricitySnapshot? {
        load(ElectricitySnapshot.self, filename: "electricity.json")
    }

    public func saveElectricitySnapshot(_ snapshot: ElectricitySnapshot) {
        save(snapshot, filename: "electricity.json")
    }

    public func saveWidgetSnapshot(_ snapshot: WidgetScheduleSnapshot) {
        guard let data = try? encoder.encode(snapshot) else { return }
        if let groupDefaults = UserDefaults(suiteName: Self.sharedAppGroupId) {
            groupDefaults.set(data, forKey: "widget_schedule_snapshot")
        }
        UserDefaults.standard.set(data, forKey: "widget_schedule_snapshot")
    }

    public static func loadWidgetSnapshot() -> WidgetScheduleSnapshot? {
        let data = UserDefaults(suiteName: sharedAppGroupId)?.data(forKey: "widget_schedule_snapshot")
            ?? UserDefaults.standard.data(forKey: "widget_schedule_snapshot")
        guard let data else { return nil }
        return try? JSONDecoder().decode(WidgetScheduleSnapshot.self, from: data)
    }

    private func load<T: Decodable>(_ type: T.Type, filename: String) -> T? {
        let url = baseDirectory.appendingPathComponent(filename)
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? decoder.decode(type, from: data)
    }

    private func save<T: Encodable>(_ value: T, filename: String) {
        let url = baseDirectory.appendingPathComponent(filename)
        guard let data = try? encoder.encode(value) else { return }
        try? data.write(to: url, options: .atomic)
    }
}
