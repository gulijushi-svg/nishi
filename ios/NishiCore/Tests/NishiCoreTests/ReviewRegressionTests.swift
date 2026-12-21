import XCTest
@testable import NishiCore

final class ReviewRegressionTests: XCTestCase {
    func testDiffRequiresSameAccountOriginAndSemester() {
        func sample(place: String) -> CachedSchedule {
            var value = CachedSchedule(xnm: 2026, term: 1, fetchedAt: 2,
                courses: [CourseBlock(name: "电路", place: place, dayOfWeek: 1, startPeriod: 2, endPeriod: 3, weeks: [1, 3])])
            value.origin = .academic
            return value
        }
        let old = sample(place: "A")
        var new = sample(place: "B")
        XCTAssertTrue(CourseChange.diff(from: nil, to: old).isEmpty)
        XCTAssertTrue(CourseChange.diff(from: old, to: old).isEmpty)
        XCTAssertEqual(CourseChange.diff(from: old, to: new).map(\.type), [ChangeType.changed])
        new.term = 2
        XCTAssertTrue(CourseChange.diff(from: old, to: new).isEmpty)
        new.term = 1
        new.origin = .xuexitong
        XCTAssertTrue(CourseChange.diff(from: old, to: new).isEmpty)
        new.origin = .academic
        new.student.studentId = "other"
        XCTAssertTrue(CourseChange.diff(from: old, to: new).isEmpty)
    }

    func testBindingNeedsExplicitNumericSuccess() {
        let client = ElectricityClient()
        XCTAssertEqual(client.parseBind("{}"), .unavailable)
        XCTAssertEqual(client.parseBind(#"{"roomfullname":"A"}"#), .unavailable)
        XCTAssertEqual(client.parseBind(#"{"result":0,"roomfullname":"A"}"#), .success(roomName: "A"))
        for raw in [#"{"result":false}"#, #"{"result":-1}"#, #"{"result":0,"code_":1}"#, #"{"result":0,"result_":false}"#] {
            if case .success = client.parseBind(raw) { XCTFail("Ambiguous response accepted") }
        }
    }

    func testOnlyConfiguredPocketSitesCanUseTheBridge() {
        XCTAssertTrue(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net/share"))
        for url in ["https://unknown.pocketuni.net", "https://class.pocketuni.net:444", "https://x@mobile.pocketuni.net"] {
            XCTAssertFalse(PocketLinks.isTrustedWebUrl(url))
        }
    }
}
