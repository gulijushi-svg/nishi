import Foundation
import XCTest
@testable import NishiCore

final class CourseVisibilityTests: XCTestCase {
    private let imported = CourseBlock(name: "算法", dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1])
    private let custom = CustomCourse(
        id: "seminar", name: "算法", dayOfWeek: 2, startPeriod: 1, endPeriod: 2, startWeek: 1, endWeek: 4
    )

    func testImportedAndCustomCanBeRestoredIndependentlyEvenWhenLabelsMatch() {
        let block = custom.toCourseBlock()
        XCTAssertNotEqual(block.id, imported.id)
        let all = CourseVisibility(
            imported: [imported], custom: [custom], hiddenKeys: [block.stableKey, imported.stableKey, "archived"]
        )
        XCTAssertTrue(all.visible.isEmpty)
        XCTAssertEqual(all.hidden, [imported, block])

        let one = CourseVisibility(imported: [imported], custom: [custom], hiddenKeys: [imported.stableKey])
        XCTAssertEqual(one.hidden, [imported])
        XCTAssertEqual(one.visible, [block])
        let other = CourseVisibility(imported: [imported], custom: [custom], hiddenKeys: [block.stableKey])
        XCTAssertEqual(other.hidden, [block])
        XCTAssertEqual(other.visible, [imported])
    }

    func testCustomEditsAndRoundTripKeepIdentityWithoutImportedSchedule() throws {
        var edited = custom
        edited.name = "改名"
        edited.dayOfWeek = 4
        let block = edited.toCourseBlock()
        let result = CourseVisibility(imported: [], custom: [edited], hiddenKeys: [custom.toCourseBlock().stableKey])
        XCTAssertTrue(result.visible.isEmpty)
        XCTAssertEqual(result.hidden, [block])
        let decoded = try JSONDecoder().decode(CourseBlock.self, from: JSONEncoder().encode(block))
        XCTAssertEqual(decoded.stableKey, block.stableKey)
        XCTAssertEqual(decoded.customCourseID, custom.id)
    }

    func testLegacyKeysAreMigratedOnceWithoutTakingOverAnImportedCourse() {
        let keys = [imported.stableKey, "archived", imported.stableKey]
        let migrated = CourseVisibility.migratedKeys(keys, imported: [], custom: [custom])
        XCTAssertEqual(migrated, [custom.toCourseBlock().stableKey, "archived"])
        XCTAssertEqual(CourseVisibility.migratedKeys(migrated, imported: [], custom: [custom]), migrated)
        XCTAssertEqual(
            CourseVisibility.migratedKeys(keys, imported: [imported], custom: [custom]),
            [imported.stableKey, "archived"]
        )
    }

    func testOneRestoreRowForRepeatedImportedHiddenKey() {
        let another = CourseBlock(name: "算法", place: "实验室", dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [2])
        let records = [imported, another]
        let hidden = CourseVisibility(imported: records, custom: [], hiddenKeys: [imported.stableKey])
        XCTAssertEqual(hidden.hidden, [imported])
        XCTAssertTrue(hidden.visible.isEmpty)
        XCTAssertEqual(CourseVisibility(imported: records, custom: [], hiddenKeys: []).visible, records)
    }
}
