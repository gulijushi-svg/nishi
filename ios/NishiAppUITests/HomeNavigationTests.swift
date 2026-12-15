import XCTest

final class HomeNavigationTests: XCTestCase {
    @MainActor
    func testHomeTaskCardOpensTasksDirectlyAtAccessibilitySize() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-demo",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXL"
        ]
        app.launch()
        let tasks = app.buttons["home.tasks"]
        XCTAssertTrue(tasks.waitForExistence(timeout: 12))
        for _ in 0..<5 where !tasks.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(tasks.isHittable)
        tasks.tap()
        XCTAssertTrue(app.navigationBars["学习通通知"].waitForExistence(timeout: 8))
    }
}
