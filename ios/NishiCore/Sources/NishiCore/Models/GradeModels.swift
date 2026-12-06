import Foundation

public struct GradeRecord: Codable, Sendable, Equatable, Identifiable {
    public var courseId: String
    public var title: String
    public var teacher: String
    public var className: String
    public var credit: Double
    public var category: String
    public var nature: String
    public var grade: String
    public var score: Double?
    public var gradePoint: Double?
    public var gradeNature: String
    public var college: String

    public var id: String { "\(courseId)|\(title)|\(className)|\(grade)" }

    public init(
        courseId: String = "",
        title: String = "",
        teacher: String = "",
        className: String = "",
        credit: Double = 0.0,
        category: String = "",
        nature: String = "",
        grade: String = "",
        score: Double? = nullOrDouble(nil),
        gradePoint: Double? = nil,
        gradeNature: String = "",
        college: String = ""
    ) {
        self.courseId = courseId
        self.title = title
        self.teacher = teacher
        self.className = className
        self.credit = credit
        self.category = category
        self.nature = nature
        self.grade = grade
        self.score = score
        self.gradePoint = gradePoint
        self.gradeNature = gradeNature
        self.college = college
    }
}

private func nullOrDouble(_ v: Double?) -> Double? { v }

public struct GradeSnapshot: Codable, Sendable, Equatable, Identifiable {
    public var xnm: Int
    public var term: Int
    public var fetchedAt: Int64
    public var studentName: String
    public var records: [GradeRecord]
    public var usedFallbackGradePoint: Bool

    public var id: String { "\(xnm)-\(term)" }

    public init(
        xnm: Int = 0,
        term: Int = 1,
        fetchedAt: Int64 = 0,
        studentName: String = "",
        records: [GradeRecord] = [],
        usedFallbackGradePoint: Bool = false
    ) {
        self.xnm = xnm
        self.term = term
        self.fetchedAt = fetchedAt
        self.studentName = studentName
        self.records = records
        self.usedFallbackGradePoint = usedFallbackGradePoint
    }

    public func totalCredits() -> Double {
        records.reduce(0.0) { $0 + $1.credit }
    }

    public func weightedAverage() -> Double? {
        let scored = records.compactMap { record -> (Double, Double)? in
            guard let s = record.score, record.credit > 0 else { return nil }
            return (record.credit, s)
        }
        let credits = scored.reduce(0.0) { $0 + $1.0 }
        guard credits > 0 else { return nil }
        return scored.reduce(0.0) { $0 + $1.0 * $1.1 } / credits
    }

    public func gpa() -> Double? {
        let graded = records.compactMap { record -> (Double, Double)? in
            guard let gp = record.gradePoint, record.credit > 0 else { return nil }
            return (record.credit, gp)
        }
        let credits = graded.reduce(0.0) { $0 + $1.0 }
        guard credits > 0 else { return nil }
        return graded.reduce(0.0) { $0 + $1.0 * $1.1 } / credits
    }

    public func passedCount() -> Int {
        records.filter { record in
            let numericScore = record.score ?? Self.toNumericScore(record.grade)
            if let numericScore, numericScore >= 60 { return true }
            return Self.passedGrades.contains(Self.normalizeGrade(record.grade))
        }.count
    }

    public func totalCount() -> Int { records.count }

    public func termLabel() -> String {
        xnm > 0 ? "\(xnm)-\(xnm + 1) 学年第 \(term) 学期" : "当前学期"
    }

    private static let passedGrades: Set<String> = ["优秀", "良好", "中等", "及格", "通过"]

    private static func normalizeGrade(_ value: String) -> String {
        value.precomposedStringWithCompatibilityMapping
            .replacingOccurrences(of: "\\s+", with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func toNumericScore(_ value: String) -> Double? {
        var cleaned = normalizeGrade(value)
        if cleaned.hasSuffix("分") { cleaned.removeLast() }
        guard let num = Double(cleaned), num.isFinite else { return nil }
        return num
    }
}

public struct ExamRecord: Codable, Sendable, Equatable, Identifiable {
    public var title: String
    public var time: String
    public var place: String
    public var seat: String
    public var teacher: String
    public var examName: String
    public var credit: String

    public var id: String { "\(title)|\(time)|\(place)" }

    public init(title: String, time: String, place: String, seat: String, teacher: String, examName: String, credit: String) {
        self.title = title
        self.time = time
        self.place = place
        self.seat = seat
        self.teacher = teacher
        self.examName = examName
        self.credit = credit
    }
}

public struct AcademicNotice: Codable, Sendable, Equatable, Identifiable {
    public var title: String
    public var content: String
    public var type: String
    public var time: String

    public var id: String { "\(title)|\(time)" }

    public init(title: String, content: String, type: String, time: String) {
        self.title = title
        self.content = content
        self.type = type
        self.time = time
    }
}

public struct SelectedCourse: Codable, Sendable, Equatable, Identifiable {
    public var courseId: String
    public var classId: String
    public var doId: String
    public var title: String
    public var teacher: String
    public var credit: String
    public var category: String
    public var place: String
    public var time: String

    public var id: String { "\(courseId)|\(classId)" }

    public init(
        courseId: String,
        classId: String,
        doId: String,
        title: String,
        teacher: String,
        credit: String,
        category: String,
        place: String,
        time: String
    ) {
        self.courseId = courseId
        self.classId = classId
        self.doId = doId
        self.title = title
        self.teacher = teacher
        self.credit = credit
        self.category = category
        self.place = place
        self.time = time
    }
}

public struct BlockCourse: Codable, Sendable, Equatable, Identifiable {
    public var courseId: String
    public var classId: String
    public var doId: String
    public var title: String
    public var teacher: String
    public var credit: String
    public var capacity: String
    public var selected: String
    public var place: String
    public var time: String
    public var kklxdm: String

    public var id: String { "\(courseId)|\(classId)|\(doId)" }

    public init(
        courseId: String,
        classId: String,
        doId: String,
        title: String,
        teacher: String,
        credit: String,
        capacity: String,
        selected: String,
        place: String,
        time: String,
        kklxdm: String
    ) {
        self.courseId = courseId
        self.classId = classId
        self.doId = doId
        self.title = title
        self.teacher = teacher
        self.credit = credit
        self.capacity = capacity
        self.selected = selected
        self.place = place
        self.time = time
        self.kklxdm = kklxdm
    }
}

public struct AcademicOverview: Codable, Sendable, Equatable {
    public var gpa: Double?
    public var requiredCredits: Double?
    public var earnedCredits: Double?
    public var passedCourses: Int?
    public var failedCourses: Int?
    public var rawText: String

    public init(
        gpa: Double?,
        requiredCredits: Double?,
        earnedCredits: Double?,
        passedCourses: Int?,
        failedCourses: Int?,
        rawText: String
    ) {
        self.gpa = gpa
        self.requiredCredits = requiredCredits
        self.earnedCredits = earnedCredits
        self.passedCourses = passedCourses
        self.failedCourses = failedCourses
        self.rawText = rawText
    }
}
