import Foundation

public struct TermSpec: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let xnm: Int
    public let term: Int

    public init(xnm: Int, term: Int) {
        self.xnm = xnm
        self.term = term
    }

    public var id: String { "\(xnm)-\(term)" }
    public var rank: Int { xnm * 3 + term }
    public var label: String { "\(xnm)-\(xnm + 1)学年 第\(term)学期" }
}

public enum TermCalculator {
    private static let shanghaiCalendar: Calendar = {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        cal.firstWeekday = 2 // Monday
        return cal
    }()

    public static func shouldReplaceLatest(existing: TermSpec?, incoming: TermSpec) -> Bool {
        existing == nil || incoming.rank >= (existing?.rank ?? Int.min)
    }

    public static func automaticTarget(calendar: TermSpec, cached: TermSpec?) -> TermSpec {
        if let cached, cached.rank > calendar.rank { return cached }
        return calendar
    }

    public static func autoTerm(today: Date = Date()) -> TermSpec {
        let comps = shanghaiCalendar.dateComponents([.year, .month], from: today)
        let year = comps.year ?? 2026
        let month = comps.month ?? 9
        if month >= 9 {
            return TermSpec(xnm: year, term: 1)
        } else if month >= 3 {
            return TermSpec(xnm: year - 1, term: 2)
        } else {
            return TermSpec(xnm: year - 1, term: 1)
        }
    }

    public static func defaultTermStart(xnm: Int, term: Int) -> Date {
        var comps = DateComponents()
        switch term {
        case 2:
            comps.year = xnm + 1
            comps.month = 2
            comps.day = 23
        case 3:
            comps.year = xnm + 1
            comps.month = 6
            comps.day = 1
        default:
            comps.year = xnm
            comps.month = 9
            comps.day = 7
        }
        comps.hour = 0
        comps.minute = 0
        comps.second = 0
        let anchor = shanghaiCalendar.date(from: comps) ?? Date()
        let weekday = shanghaiCalendar.component(.weekday, from: anchor) // 1=Sun, 2=Mon..7=Sat
        let deltaToMonday = (9 - weekday) % 7
        return shanghaiCalendar.date(byAdding: .day, value: deltaToMonday, to: anchor) ?? anchor
    }

    public static func weekOf(termStart: Date, today: Date = Date()) -> Int {
        let startDay = shanghaiCalendar.startOfDay(for: termStart)
        let targetDay = shanghaiCalendar.startOfDay(for: today)
        let days = shanghaiCalendar.dateComponents([.day], from: startDay, to: targetDay).day ?? 0
        if days < 0 { return 1 }
        return days / 7 + 1
    }

    /// 周导航可夹到第 1 周，但月历和日程不能把寒暑假当作第 1 周反复显示。
    public static func teachingWeek(termStart: Date, termWeeks: Int, on date: Date) -> Int? {
        let start = shanghaiCalendar.startOfDay(for: termStart)
        let day = shanghaiCalendar.startOfDay(for: date)
        guard day >= start else { return nil }
        let week = weekOf(termStart: start, today: day)
        return week <= termWeeks ? week : nil
    }

    public static func weekStart(termStart: Date, week: Int) -> Date {
        let startDay = shanghaiCalendar.startOfDay(for: termStart)
        let offset = max(0, (week - 1) * 7)
        return shanghaiCalendar.date(byAdding: .day, value: offset, to: startDay) ?? startDay
    }

    public static func clampWeek(_ week: Int, termWeeks: Int) -> Int {
        min(max(week, 1), max(termWeeks, 1))
    }

    public static func selectableTerms(center: TermSpec) -> [TermSpec] {
        var result: [TermSpec] = []
        for xnm in (center.xnm - 1)...(center.xnm + 1) {
            result.append(TermSpec(xnm: xnm, term: 1))
            result.append(TermSpec(xnm: xnm, term: 2))
        }
        return result
    }

    public static func isoWeekday(of date: Date) -> Int {
        let w = shanghaiCalendar.component(.weekday, from: date) // 1=Sun..7=Sat
        return w == 1 ? 7 : w - 1
    }
}

public struct CourseBlock: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let name: String
    public let place: String
    public let teacher: String
    public let campus: String
    public let dayOfWeek: Int
    public let startPeriod: Int
    public let endPeriod: Int
    public let weeks: [Int]
    public let weeksText: String
    public let className: String
    public let lessonId: String?
    public let customCourseID: String?

    public init(
        name: String,
        place: String = "",
        teacher: String = "",
        campus: String = "",
        dayOfWeek: Int,
        startPeriod: Int,
        endPeriod: Int,
        weeks: [Int],
        weeksText: String = "",
        className: String = "",
        lessonId: String? = nil,
        customCourseID: String? = nil
    ) {
        self.name = name
        self.place = place
        self.teacher = teacher
        self.campus = campus
        self.dayOfWeek = dayOfWeek
        self.startPeriod = startPeriod
        self.endPeriod = endPeriod
        self.weeks = weeks
        self.weeksText = weeksText
        self.className = className
        self.lessonId = lessonId
        self.customCourseID = customCourseID
    }

    public var id: String {
        guard let lessonId else { return stableKey }
        return "\(stableKey)|\(lessonId)|\(place)"
    }

    public func coversWeek(_ week: Int) -> Bool {
        weeks.contains(week)
    }

    public var stableKey: String {
        // 编辑自建课程不改变隐藏状态，同名同节次的教务课也不能被连带隐藏。
        if let customCourseID { return "custom:\(customCourseID)" }
        return importedKey
    }

    fileprivate var importedKey: String {
        "\(name)|\(dayOfWeek)|\(startPeriod)|\(endPeriod)|\(teacher)|\(className)"
    }
}

/// 同次绘制共用合并、排序后的课表快照，不因逐日查询重复合并和排序。
public struct ScheduleDayIndex: Sendable {
    private let byWeekday: [Int: [CourseBlock]]

    public init(courses: [CourseBlock]) {
        byWeekday = Dictionary(grouping: courses, by: \.dayOfWeek)
    }

    public func courses(forWeek week: Int, dayOfWeek: Int) -> [CourseBlock] {
        byWeekday[dayOfWeek]?.filter { $0.coversWeek(week) } ?? []
    }

    public func hasCourses(forWeek week: Int, dayOfWeek: Int) -> Bool {
        byWeekday[dayOfWeek]?.contains { $0.coversWeek(week) } ?? false
    }
}

public struct StudentInfo: Codable, Sendable, Equatable {
    public var name: String
    public var studentId: String
    public var className: String
    public var department: String
    public var major: String
    public var grade: String

    public init(
        name: String = "",
        studentId: String = "",
        className: String = "",
        department: String = "",
        major: String = "",
        grade: String = ""
    ) {
        self.name = name
        self.studentId = studentId
        self.className = className
        self.department = department
        self.major = major
        self.grade = grade
    }
}

public struct BusyBlock: Codable, Sendable, Equatable, Identifiable {
    public var id: Int64
    public var title: String
    public var dayOfWeek: Int
    public var startMin: Int
    public var endMin: Int

    public init(id: Int64, title: String, dayOfWeek: Int, startMin: Int, endMin: Int) {
        self.id = id
        self.title = title
        self.dayOfWeek = dayOfWeek
        self.startMin = startMin
        self.endMin = endMin
    }
}

public enum ScheduleOrigin: String, Codable, Sendable {
    case academic, xuexitong
}

public struct CachedSchedule: Codable, Sendable, Equatable {
    public var xnm: Int
    public var term: Int
    public var fetchedAt: Int64
    public var student: StudentInfo
    public var courses: [CourseBlock]
    public var firstWeekDate: Int64?
    public var sectionTimes: [PeriodTime]?
    public var maxWeek: Int?
    /// Old snapshots have no provenance. Do not infer it from a missing student ID.
    public var origin: ScheduleOrigin? = nil

    public init(
        xnm: Int = 0,
        term: Int = 1,
        fetchedAt: Int64 = 0,
        student: StudentInfo = StudentInfo(),
        courses: [CourseBlock] = [],
        firstWeekDate: Int64? = nil,
        sectionTimes: [PeriodTime]? = nil,
        maxWeek: Int? = nil
    ) {
        self.xnm = xnm
        self.term = term
        self.fetchedAt = fetchedAt
        self.student = student
        self.courses = courses
        self.firstWeekDate = firstWeekDate
        self.sectionTimes = sectionTimes
        self.maxWeek = maxWeek
    }

    public var isEmpty: Bool { courses.isEmpty }
}

public struct PeriodTime: Codable, Sendable, Equatable, Identifiable {
    public var period: Int
    public var startHour: Int
    public var startMinute: Int
    public var endHour: Int
    public var endMinute: Int

    public var id: Int { period }

    public init(period: Int, startHour: Int, startMinute: Int, endHour: Int, endMinute: Int) {
        self.period = period
        self.startHour = startHour
        self.startMinute = startMinute
        self.endHour = endHour
        self.endMinute = endMinute
    }

    public var startText: String { String(format: "%02d:%02d", startHour, startMinute) }
    public var endText: String { String(format: "%02d:%02d", endHour, endMinute) }
    public var startMinutesFromMidnight: Int { startHour * 60 + startMinute }
    public var endMinutesFromMidnight: Int { endHour * 60 + endMinute }
}

public struct CustomCourse: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var name: String
    public var place: String
    public var teacher: String
    public var dayOfWeek: Int
    public var startPeriod: Int
    public var endPeriod: Int
    public var startWeek: Int
    public var endWeek: Int
    public var oddOnly: Bool
    public var evenOnly: Bool

    public init(
        id: String = UUID().uuidString,
        name: String,
        place: String = "",
        teacher: String = "",
        dayOfWeek: Int,
        startPeriod: Int,
        endPeriod: Int,
        startWeek: Int,
        endWeek: Int,
        oddOnly: Bool = false,
        evenOnly: Bool = false
    ) {
        self.id = id
        self.name = name
        self.place = place
        self.teacher = teacher
        self.dayOfWeek = dayOfWeek
        self.startPeriod = startPeriod
        self.endPeriod = endPeriod
        self.startWeek = startWeek
        self.endWeek = endWeek
        self.oddOnly = oddOnly
        self.evenOnly = evenOnly
    }

    public func toCourseBlock() -> CourseBlock {
        let lower = max(1, min(startWeek, endWeek))
        let upper = max(lower, endWeek)
        let weeks = (lower...upper).filter { w in
            if oddOnly { return w % 2 == 1 }
            if evenOnly { return w % 2 == 0 }
            return true
        }
        return CourseBlock(
            name: name,
            place: place,
            teacher: teacher,
            campus: "",
            dayOfWeek: dayOfWeek,
            startPeriod: startPeriod,
            endPeriod: endPeriod,
            weeks: weeks,
            weeksText: "",
            customCourseID: id
        )
    }
}

/// 先合并原始数据，最后再按可见性分流。恢复列表绝不能从已过滤的课表二次筛选。
public struct CourseVisibility: Sendable {
    public let visible: [CourseBlock]
    public let hidden: [CourseBlock]

    public init(imported: [CourseBlock], custom: [CustomCourse], hiddenKeys: [String]) {
        let keys = Set(hiddenKeys)
        let courses = imported + custom.map { $0.toCourseBlock() }
        var visible: [CourseBlock] = []
        visible.reserveCapacity(courses.count)
        var hidden: [CourseBlock] = []
        var listed = Set<String>()
        for course in courses {
            if !keys.isEmpty && keys.contains(course.stableKey) {
                // 同一教务课在多个周次或地点可能有多条记录，但恢复操作以隐藏键为单位。
                if listed.insert(course.stableKey).inserted { hidden.append(course) }
            } else {
                visible.append(course)
            }
        }
        self.visible = visible.sorted {
            if $0.dayOfWeek != $1.dayOfWeek { return $0.dayOfWeek < $1.dayOfWeek }
            return $0.startPeriod < $1.startPeriod
        }
        self.hidden = hidden
    }

    /// 旧键没有来源标识。优先保留已匹配的教务课及无法匹配的归档记录；
    /// 仅在没有对应教务课时，将旧的自建课隐藏记录关联到持久 ID。
    public static func migratedKeys(_ keys: [String], imported: [CourseBlock], custom: [CustomCourse]) -> [String] {
        guard !keys.isEmpty else { return [] }
        let importedKeys = Set(imported.map(\.stableKey))
        let customByKey = Dictionary(grouping: custom.map { $0.toCourseBlock() }, by: \.importedKey)
        var seen = Set<String>()
        return keys.flatMap { key -> [String] in
            if !importedKeys.contains(key), let matches = customByKey[key] {
                return matches.map(\.stableKey)
            }
            return [key]
        }.filter { seen.insert($0).inserted }
    }
}

public enum NoteKind: String, Codable, Sendable, CaseIterable {
    case homework = "HOMEWORK"
    case note = "NOTE"
    case point = "POINT"

    public var label: String {
        switch self {
        case .homework: return "作业"
        case .note: return "笔记"
        case .point: return "考点"
        }
    }
}

public struct CourseNote: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var course: String
    public var kind: NoteKind
    public var content: String
    public var images: [String]
    public var remindAt: Int64?
    public var remindText: String
    public var done: Bool
    public var createdAt: Int64
    public var updatedAt: Int64

    public init(
        id: String = UUID().uuidString,
        course: String,
        kind: NoteKind = .note,
        content: String = "",
        images: [String] = [],
        remindAt: Int64? = nil,
        remindText: String = "",
        done: Bool = false,
        createdAt: Int64 = 0,
        updatedAt: Int64 = 0
    ) {
        self.id = id
        self.course = course
        self.kind = kind
        self.content = content
        self.images = images
        self.remindAt = remindAt
        self.remindText = remindText
        self.done = done
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }
}

public enum ChangeType {
    public static let added = "added"
    public static let changed = "changed"
    public static let removed = "removed"
}

public struct CourseChange: Codable, Sendable, Equatable, Identifiable {
    public var type: String
    public var course: String
    public var detail: String
    public var detectedAt: Int64

    public var id: String { "\(type)|\(course)|\(detectedAt)" }

    /// Compare imported snapshots only. Avoid false removals from partial / empty requests.
    public static func diff(from old: CachedSchedule?, to new: CachedSchedule) -> [CourseChange] {
        guard let old, old.xnm > 0, old.xnm == new.xnm, old.term == new.term,
              let source = old.origin, source == new.origin,
              old.student.studentId == new.student.studentId, !old.isEmpty, !new.isEmpty else { return [] }
        func groups(_ schedule: CachedSchedule) -> [String: Set<String>] {
            var result = [String: Set<String>]()
            for c in schedule.courses {
                let weeks = Set(c.weeks).sorted().map(String.init).joined(separator: ",")
                let slot = "周\(c.dayOfWeek) 第\(c.startPeriod)–\(c.endPeriod)节"
                let detail = [slot, c.place, c.teacher, c.className, weeks.isEmpty ? "" : "第\(weeks)周"]
                    .filter { !$0.isEmpty }.joined(separator: " ")
                result[c.name, default: []].insert(detail)
            }
            return result
        }
        let before = groups(old), after = groups(new)
        return Set(before.keys).union(after.keys).sorted().compactMap { name -> CourseChange? in
            let a = before[name] ?? [], b = after[name] ?? []
            guard a != b else { return nil }
            let type = a.isEmpty ? ChangeType.added : (b.isEmpty ? ChangeType.removed : ChangeType.changed)
            let detail = [a.subtracting(b), b.subtracting(a)].map { $0.sorted().joined(separator: "、") }
                .filter { !$0.isEmpty }.joined(separator: " → ")
            return CourseChange(type: type, course: name, detail: detail, detectedAt: new.fetchedAt)
        }
    }

    public init(type: String, course: String, detail: String, detectedAt: Int64) {
        self.type = type
        self.course = course
        self.detail = detail
        self.detectedAt = detectedAt
    }
}

public enum CourseType {
    public static let major = "major"
    public static let pub = "pub"
    public static let ele = "ele"
    public static let exp = "exp"
    public static let all = [major, pub, ele, exp]

    public static func label(for type: String) -> String {
        switch type {
        case pub: return "公共课"
        case ele: return "选修课"
        case exp: return "实验课"
        default: return "专业课"
        }
    }

    public static func infer(name: String) -> String {
        if name.range(of: "实验|实训|上机", options: .regularExpression) != nil { return exp }
        if name.range(of: "体育|军事|形势与政策|劳动|安全教育|心理健康|职业生涯|就业指导|美育|军事理论", options: .regularExpression) != nil { return pub }
        if name.range(of: "选修|通识|美育鉴赏|艺术鉴赏", options: .regularExpression) != nil { return ele }
        if name.range(of: "思想政治|马克思主义|毛泽东|习近平|思想道德|近现代史|大学英语|英语", options: .regularExpression) != nil { return pub }
        return major
    }
}

public struct CourseMeta: Codable, Sendable, Equatable {
    public var type: String
    public var credits: Double
    public var isHard: Bool

    public init(type: String = CourseType.major, credits: Double = 0.0, isHard: Bool = false) {
        self.type = type
        self.credits = credits
        self.isHard = isHard
    }
}

public func defaultPeriodTimes() -> [PeriodTime] {
    [
        PeriodTime(period: 1, startHour: 8, startMinute: 10, endHour: 8, endMinute: 55),
        PeriodTime(period: 2, startHour: 9, startMinute: 5, endHour: 9, endMinute: 50),
        PeriodTime(period: 3, startHour: 10, startMinute: 10, endHour: 10, endMinute: 55),
        PeriodTime(period: 4, startHour: 11, startMinute: 5, endHour: 11, endMinute: 50),
        PeriodTime(period: 5, startHour: 12, startMinute: 20, endHour: 13, endMinute: 5),
        PeriodTime(period: 6, startHour: 13, startMinute: 5, endHour: 13, endMinute: 50),
        PeriodTime(period: 7, startHour: 14, startMinute: 10, endHour: 14, endMinute: 55),
        PeriodTime(period: 8, startHour: 15, startMinute: 5, endHour: 15, endMinute: 50),
        PeriodTime(period: 9, startHour: 16, startMinute: 10, endHour: 16, endMinute: 55),
        PeriodTime(period: 10, startHour: 17, startMinute: 5, endHour: 17, endMinute: 50),
        PeriodTime(period: 11, startHour: 18, startMinute: 30, endHour: 19, endMinute: 15),
        PeriodTime(period: 12, startHour: 19, startMinute: 25, endHour: 20, endMinute: 10),
        PeriodTime(period: 13, startHour: 20, startMinute: 20, endHour: 21, endMinute: 5),
    ]
}
