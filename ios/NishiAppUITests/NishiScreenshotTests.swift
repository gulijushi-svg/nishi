import XCTest

final class NishiScreenshotTests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = true
    }

    @MainActor
    func testCaptureDemoScreenshots() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-demo"]
        app.launch()

        // Wait for Home screen
        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 10))
        capture(app, name: "01-home")

        // Schedule tab - Week view
        app.tabBars.buttons["课表"].tap()
        sleep(1)
        capture(app, name: "02-schedule-week")

        // Schedule tab - Agenda view
        if app.buttons["日程"].exists {
            app.buttons["日程"].tap()
            sleep(1)
            capture(app, name: "03-schedule-agenda")
        }

        // Schedule tab - Month view
        if app.buttons["月历"].exists {
            app.buttons["月历"].tap()
            sleep(1)
            capture(app, name: "04-schedule-month")
        }

        // Learning tab
        app.tabBars.buttons["学习"].tap()
        sleep(1)
        capture(app, name: "05-learning")

        // Services tab
        app.tabBars.buttons["服务"].tap()
        sleep(1)
        capture(app, name: "06-services")

        // Profile tab
        app.tabBars.buttons["我的"].tap()
        sleep(1)
        capture(app, name: "07-profile")
    }

    @MainActor
    private func capture(_ app: XCUIApplication, name: String) {
        let screenshot = app.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
