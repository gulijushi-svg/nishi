import NishiCore
import SwiftUI
import UIKit
import XCTest
@testable import NishiApp

@MainActor
final class HomeAccessibilityTests: XCTestCase {
    func testTermBoundsUseShanghaiCalendarDaysRatherThanClampingClassesIntoHolidays() throws {
        let calendar = NishiFormat.shanghaiCalendar
        let start = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 9, day: 7, hour: 12)))
        let midnight = calendar.startOfDay(for: start)
        let end = try XCTUnwrap(calendar.date(byAdding: .day, value: 14, to: midnight))
        XCTAssertEqual(HomeTermState(at: midnight.addingTimeInterval(-1), start: start, weeks: 2), .upcoming)
        XCTAssertEqual(HomeTermState(at: midnight, start: start, weeks: 2), .teaching(1))
        XCTAssertEqual(HomeTermState(at: end.addingTimeInterval(-1), start: start, weeks: 2), .teaching(2))
        XCTAssertEqual(HomeTermState(at: end, start: start, weeks: 2), .ended)
    }

    func testSpokenCourseSummarySkipsMissingMetadataAndRetainsTeacherAndClassroom() {
        let course = CourseBlock(
            name: "艺术史", place: "一号教学楼 301", teacher: "黄老师",
            dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1]
        )
        XCTAssertEqual(
            HomeView.courseSummary(course, start: "08:00", end: "09:40"),
            "08:00 至 09:40，第 1 至 2 节，一号教学楼 301，黄老师"
        )
        let single = CourseBlock(name: "美术", dayOfWeek: 3, startPeriod: 4, endPeriod: 4, weeks: [1])
        XCTAssertEqual(HomeView.courseSummary(single, start: "--:--", end: "--:--"), "第 4 节")
    }

    func testSettingsRowGrowsForAccessibilityTextAtCompactWidth() {
        let row = NishiSettingRow(
            icon: "calendar", tint: .blue, title: "学期与周次",
            subtitle: "2026-2027学年 第二学期"
        ) {
            Text("第 18/20 周").font(.subheadline)
        }
        let proposal = CGSize(width: 280, height: 2_000)
        let normal = UIHostingController(rootView: row.dynamicTypeSize(.large)).sizeThatFits(in: proposal)
        let large = UIHostingController(rootView: row.dynamicTypeSize(.accessibility3)).sizeThatFits(in: proposal)
        XCTAssertGreaterThanOrEqual(normal.height, 44)
        XCTAssertGreaterThan(large.height, normal.height)
        XCTAssertLessThanOrEqual(large.width, proposal.width + 1)
    }
}
