import XCTest

final class PickupParityUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testDemoPackagesHubPasteSheetAndAccountManagement() {
        let app = XCUIApplication()
        app.launchArguments = ["-demo"]
        app.launch()

        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 12))
        app.tabBars.buttons["服务"].tap()

        let pickup = app.buttons["services.pickup"]
        XCTAssertTrue(pickup.waitForExistence(timeout: 8))
        pickup.tap()

        XCTAssertTrue(app.buttons["pickup.tab.packages"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["pickup.tab.identity"].exists)

        // Demo packages load offline across Wait / Transit / Picked tabs.
        XCTAssertTrue(app.buttons["pickup.express.tab.wait"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts["JT5200123456789"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["12-4-2085"].exists || app.staticTexts["12-4-2085"].exists)

        app.buttons["pickup.express.tab.transit"].tap()
        XCTAssertTrue(app.staticTexts["SF1412345678901"].waitForExistence(timeout: 6))

        app.buttons["pickup.express.tab.picked"].tap()
        XCTAssertTrue(app.staticTexts["ZTO7589012345678"].waitForExistence(timeout: 6))

        // Open paste notification sheet.
        app.buttons["pickup.pasteNotification"].tap()
        XCTAssertTrue(app.navigationBars["粘贴取件通知"].waitForExistence(timeout: 6))
        app.buttons["关闭"].tap()

        // Open Account Management screen and verify all 3 platforms appear.
        let manage = app.buttons["pickup.accounts"]
        XCTAssertTrue(manage.waitForExistence(timeout: 6))
        manage.tap()
        XCTAssertTrue(app.navigationBars["管理快递账号"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.buttons["pickup.accounts.platform.sf"].waitForExistence(timeout: 4))
        XCTAssertTrue(app.buttons["pickup.accounts.platform.taobao"].exists)
        XCTAssertTrue(app.buttons["pickup.accounts.platform.pdd"].exists)
    }
}
