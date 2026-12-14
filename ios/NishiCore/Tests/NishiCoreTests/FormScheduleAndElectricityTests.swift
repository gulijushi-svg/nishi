import XCTest
@testable import NishiCore

final class FormScheduleAndElectricityTests: XCTestCase {
    func testScheduleDayIndexMatchesFilteringWithoutDuplicatingRepeatedWeeks() {
        let courses = [
            CourseBlock(name: "算法", dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1, 1, 3]),
            CourseBlock(name: "实验", dayOfWeek: 2, startPeriod: 5, endPeriod: 6, weeks: [1, 2]),
            CourseBlock(name: "研讨", dayOfWeek: 7, startPeriod: 3, endPeriod: 4, weeks: [2]),
        ]
        let index = ScheduleDayIndex(courses: courses)
        for week in 1...4 {
            for day in 1...7 {
                let expected = courses.filter { $0.dayOfWeek == day && $0.coversWeek(week) }
                XCTAssertEqual(index.courses(forWeek: week, dayOfWeek: day), expected)
                XCTAssertEqual(index.hasCourses(forWeek: week, dayOfWeek: day), !expected.isEmpty)
            }
        }
    }

    func testAgendaDoesNotRepeatFirstWeekDuringHolidays() {
        let start = TermCalculator.defaultTermStart(xnm: 2026, term: 1)
        let day: TimeInterval = 86_400
        func week(_ offset: TimeInterval) -> Int? {
            TermCalculator.teachingWeek(termStart: start, termWeeks: 2, on: start.addingTimeInterval(offset))
        }
        XCTAssertNil(week(-1))
        XCTAssertEqual(week(0), 1)
        XCTAssertEqual(week(7 * day), 2)
        XCTAssertEqual(week(14 * day - 1), 2)
        XCTAssertNil(week(14 * day))
        XCTAssertEqual(TermCalculator.weekOf(termStart: start, today: start.addingTimeInterval(-day)), 1)
    }

    func testFormPreservesLiteralPlusAndDuplicateFields() {
        let body = FormEncoding.encode([
            ("mm", "a+b/c=="),
            ("mm", "中文 & +"),
            ("refer", "https%3A%2F%2Fi.chaoxing.com"),
            ("empty", ""),
            ("field+=", "value"),
        ])
        XCTAssertEqual(
            String(decoding: body, as: UTF8.self),
            "mm=a%2Bb%2Fc%3D%3D&mm=%E4%B8%AD%E6%96%87%20%26%20%2B&refer=https%253A%252F%252Fi.chaoxing.com&empty=&field%2B%3D=value"
        )
        XCTAssertTrue(FormEncoding.encode([]).isEmpty)
    }

    func testScheduleKeepsLessonIdentityObservedWeeksAndMetadata() async throws {
        var queried: [Int?] = []
        let times = [PeriodTime(period: 1, startHour: 8, startMinute: 10, endHour: 8, endMinute: 55)]
        let first = XuexitongLesson(lessonId: "A", name: "同名课程", location: "东楼", weeks: [3])
        let second = XuexitongLesson(lessonId: "B", name: "同名课程", location: "东楼")
        let schedule = try await XuexitongClient.fullSchedule { week in
            queried.append(week)
            switch week {
            case nil:
                return XuexitongTimetable(
                    schoolYear: "学年 2025-2026", semester: "第2学期", userName: "同学",
                    className: "二班", firstWeekDate: 1_772_409_600_000, currentWeek: 2, maxWeek: 3,
                    sectionTimes: times, lessons: [first, second]
                )
            case 1:
                return XuexitongTimetable(lessons: [first])
            default:
                return XuexitongTimetable()
            }
        }
        XCTAssertEqual(queried, [nil, 1, 3])
        XCTAssertEqual(schedule.courses.map(\.lessonId), ["A", "B"])
        XCTAssertEqual(schedule.courses.map(\.weeks), [[1, 2, 3], [2]])
        XCTAssertEqual(Set(schedule.courses.map(\.id)).count, 2)
        XCTAssertEqual(schedule.student.className, "二班")
        XCTAssertEqual(schedule.xnm, 2025)
        XCTAssertEqual(schedule.term, 2)
        XCTAssertEqual(schedule.firstWeekDate, 1_772_409_600_000)
        XCTAssertEqual(schedule.sectionTimes, times)
        XCTAssertEqual(schedule.maxWeek, 3)
        XCTAssertEqual(try JSONDecoder().decode(CachedSchedule.self, from: JSONEncoder().encode(schedule)), schedule)
    }

    func testScheduleStopsAfterFourEmptyWeeksAndBoundsLongTerms() async throws {
        var emptyQueries: [Int?] = []
        let empty = try await XuexitongClient.fullSchedule { week in
            emptyQueries.append(week)
            return XuexitongTimetable(currentWeek: 2, maxWeek: 40)
        }
        XCTAssertEqual(emptyQueries, [nil, 1, 3, 4])
        XCTAssertTrue(empty.courses.isEmpty)

        var populatedQueries: [Int?] = []
        let populated = try await XuexitongClient.fullSchedule { week in
            populatedQueries.append(week)
            return XuexitongTimetable(maxWeek: 40, lessons: [XuexitongLesson(name: "数学")])
        }
        XCTAssertEqual(populatedQueries, [nil] + (1...30).map(Optional.some))
        XCTAssertEqual(populated.courses.first?.weeks, Array(1...30))
    }

    func testLegacyScheduleHasNoRequiredMetadataOrLessonID() throws {
        let legacy = """
        {"xnm":2025,"term":1,"fetchedAt":10,"student":{"name":"","studentId":"","className":"","department":"","major":"","grade":""},
        "courses":[{"name":"数学","place":"","teacher":"","campus":"","dayOfWeek":1,"startPeriod":1,
        "endPeriod":2,"weeks":[1],"weeksText":"","className":""}]}
        """
        let schedule = try JSONDecoder().decode(CachedSchedule.self, from: Data(legacy.utf8))
        let course = try XCTUnwrap(schedule.courses.first)
        XCTAssertEqual(course.id, course.stableKey)
        XCTAssertNil(course.lessonId)
        XCTAssertNil(schedule.firstWeekDate)
        XCTAssertNil(schedule.sectionTimes)
        XCTAssertNil(schedule.maxWeek)
    }

    func testElectricityEnvelopeAcceptsNumericAndStringTimestamps() throws {
        let object = #"{"result_":true,"body":{"roomlist":[]}}"#
        let string = #"{"result_":"true","body":"{\"roomlist\":[]}"}"#
        XCTAssertEqual(ElectricityClient.decryptEnvelope(try envelope(object, numericTimestamp: true)), #"{"roomlist":[]}"#)
        XCTAssertEqual(ElectricityClient.decryptEnvelope(try envelope(string, numericTimestamp: false)), #"{"roomlist":[]}"#)
    }

    func testElectricityEnvelopePreservesDecryptedNonObjectAndErrors() throws {
        let text = "没有绑定房间"
        let jsonString = #""{\"roomlist\":[]}""#
        let error = #"{"result_":false,"message_":"查询失败","body":""}"#
        XCTAssertEqual(ElectricityClient.decryptEnvelope(try envelope(text)), text)
        XCTAssertEqual(ElectricityClient.decryptEnvelope(try envelope(jsonString)), jsonString)
        XCTAssertEqual(ElectricityClient.decryptEnvelope(try envelope(error)), error)
        let invalidCipher = #"{"timestamp":1700001234567,"randomStr":"ABCDEFGHIJ","encryptData":"!"}"#
        XCTAssertEqual(ElectricityClient.decryptEnvelope(invalidCipher), invalidCipher)
    }

    private func envelope(_ clear: String, numericTimestamp: Bool = true) throws -> String {
        let timestamp: Int64 = 1_700_001_234_567
        let random = "ABCDEFGHIJ"
        let key = ElectricityCrypto.requestKey(timestamp: String(timestamp), randomStr: random)
        let encrypted = try ElectricityCrypto.encrypt(clear, key: key)
        let data = try JSONSerialization.data(withJSONObject: [
            "timestamp": numericTimestamp ? timestamp as Any : String(timestamp),
            "randomStr": random,
            "encryptData": encrypted,
        ])
        return String(decoding: data, as: UTF8.self)
    }
}
