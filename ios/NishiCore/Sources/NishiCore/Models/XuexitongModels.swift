import Foundation

public enum NoticeCategory: String, Codable, Sendable, CaseIterable {
    case homework = "HOMEWORK"
    case signin = "SIGNIN"
    case announcement = "ANNOUNCEMENT"
    case other = "OTHER"

    public var label: String {
        switch self {
        case .homework: return "作业"
        case .signin: return "签到"
        case .announcement: return "公告"
        case .other: return "通知"
        }
    }
}

public struct XuexitongNotice: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var content: String
    public var sender: String
    public var timeText: String
    public var timeMillis: Int64
    public var serverUnread: Bool
    public var category: NoticeCategory
    public var deadline: String?
    public var attachmentName: String
    public var attachmentUrl: String
    public var attachmentKind: String
    public var attachmentSize: String

    public init(
        id: String,
        title: String,
        content: String = "",
        sender: String = "",
        timeText: String = "",
        timeMillis: Int64 = 0,
        serverUnread: Bool = true,
        category: NoticeCategory = .other,
        deadline: String? = nil,
        attachmentName: String = "",
        attachmentUrl: String = "",
        attachmentKind: String = "",
        attachmentSize: String = ""
    ) {
        self.id = id
        self.title = title
        self.content = content
        self.sender = sender
        self.timeText = timeText
        self.timeMillis = timeMillis
        self.serverUnread = serverUnread
        self.category = category
        self.deadline = deadline
        self.attachmentName = attachmentName
        self.attachmentUrl = attachmentUrl
        self.attachmentKind = attachmentKind
        self.attachmentSize = attachmentSize
    }
}

public struct XuexitongLesson: Codable, Sendable, Equatable {
    public var lessonId: String
    public var name: String
    public var location: String
    public var teacher: String
    public var dayOfWeek: Int
    public var beginNumber: Int
    public var length: Int
    public var weeks: Set<Int>

    public init(
        lessonId: String = "",
        name: String = "",
        location: String = "",
        teacher: String = "",
        dayOfWeek: Int = 1,
        beginNumber: Int = 1,
        length: Int = 1,
        weeks: Set<Int> = []
    ) {
        self.lessonId = lessonId
        self.name = name
        self.location = location
        self.teacher = teacher
        self.dayOfWeek = dayOfWeek
        self.beginNumber = beginNumber
        self.length = length
        self.weeks = weeks
    }
}

public struct XuexitongTimetable: Codable, Sendable, Equatable {
    public var schoolYear: String
    public var semester: String
    public var userName: String
    public var className: String
    public var firstWeekDate: Int64
    public var currentWeek: Int
    public var maxWeek: Int
    public var sectionTimes: [PeriodTime]
    public var lessons: [XuexitongLesson]

    public init(
        schoolYear: String = "",
        semester: String = "",
        userName: String = "",
        className: String = "",
        firstWeekDate: Int64 = 0,
        currentWeek: Int = 0,
        maxWeek: Int = 20,
        sectionTimes: [PeriodTime] = [],
        lessons: [XuexitongLesson] = []
    ) {
        self.schoolYear = schoolYear
        self.semester = semester
        self.userName = userName
        self.className = className
        self.firstWeekDate = firstWeekDate
        self.currentWeek = currentWeek
        self.maxWeek = maxWeek
        self.sectionTimes = sectionTimes
        self.lessons = lessons
    }
}

public func compressWeeks(_ weeks: [Int]) -> String {
    let values = Array(Set(weeks.filter { $0 > 0 })).sorted()
    guard let first = values.first else { return "" }
    var parts: [String] = []
    var start = first
    var previous = first
    for value in values.dropFirst() {
        if value == previous + 1 {
            previous = value
            continue
        }
        parts.append(start == previous ? "\(start)" : "\(start)-\(previous)")
        start = value
        previous = value
    }
    parts.append(start == previous ? "\(start)" : "\(start)-\(previous)")
    return parts.joined(separator: ",")
}

public enum TaskKind: String, Codable, Sendable {
    case homework = "作业"
    case exam = "考试"
    public var label: String { rawValue }
}

public enum TaskStatus: String, Codable, Sendable {
    case urgent
    case open
    case closed
    case undated
}

public enum SubmitState: String, Codable, Sendable {
    case unknown
    case notSubmitted
}

public struct TaskItem: Sendable, Equatable, Identifiable {
    public var id: String { key }
    public let key: String
    public let kind: TaskKind
    public let courseName: String
    public let title: String
    public let deadlineMillis: Int64?
    public let deadlineEstimated: Bool
    public let status: TaskStatus
    public let submitState: SubmitState
    public let reminderCount: Int
    public let latest: XuexitongNotice
    public let longWindow: Bool

    public init(
        key: String,
        kind: TaskKind,
        courseName: String,
        title: String,
        deadlineMillis: Int64?,
        deadlineEstimated: Bool,
        status: TaskStatus,
        submitState: SubmitState,
        reminderCount: Int,
        latest: XuexitongNotice,
        longWindow: Bool
    ) {
        self.key = key
        self.kind = kind
        self.courseName = courseName
        self.title = title
        self.deadlineMillis = deadlineMillis
        self.deadlineEstimated = deadlineEstimated
        self.status = status
        self.submitState = submitState
        self.reminderCount = reminderCount
        self.latest = latest
        self.longWindow = longWindow
    }
}

public enum ChangeKind: String, Sendable {
    case move
    case swap
    case cancel
    case syncHint
}

public struct ScheduleChange: Sendable, Equatable, Identifiable {
    public var id: String { noticeId }
    public let noticeId: String
    public let courseName: String
    public let kind: ChangeKind
    public let toDate: Date?
    public let toStartPeriod: Int?
    public let toEndPeriod: Int?
    public let fromStartPeriod: Int?
    public let fromEndPeriod: Int?
    public let place: String
    public let excerpt: String
    public let notice: XuexitongNotice

    public init(
        noticeId: String,
        courseName: String,
        kind: ChangeKind,
        toDate: Date?,
        toStartPeriod: Int?,
        toEndPeriod: Int?,
        fromStartPeriod: Int?,
        fromEndPeriod: Int?,
        place: String,
        excerpt: String,
        notice: XuexitongNotice
    ) {
        self.noticeId = noticeId
        self.courseName = courseName
        self.kind = kind
        self.toDate = toDate
        self.toStartPeriod = toStartPeriod
        self.toEndPeriod = toEndPeriod
        self.fromStartPeriod = fromStartPeriod
        self.fromEndPeriod = fromEndPeriod
        self.place = place
        self.excerpt = excerpt
        self.notice = notice
    }

    public var applicable: Bool {
        kind == .move && toDate != nil && toStartPeriod != nil && toEndPeriod != nil
    }
}

public struct NoticeMergeResult: Sendable, Equatable {
    public let notices: [XuexitongNotice]
    public let newUnread: [XuexitongNotice]
    public let unreadCount: Int

    public init(notices: [XuexitongNotice], newUnread: [XuexitongNotice], unreadCount: Int) {
        self.notices = notices
        self.newUnread = newUnread
        self.unreadCount = unreadCount
    }
}
