import XCTest

final class PickupIdentityUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func openIdentity(arguments: [String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-pickup-identity"] + arguments
        app.launch()

        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 12))
        app.tabBars.buttons["服务"].tap()
        let pickup = app.buttons["services.pickup"]
        XCTAssertTrue(pickup.waitForExistence(timeout: 8))
        pickup.tap()

        XCTAssertTrue(app.buttons["pickup.tab.identity"].waitForExistence(timeout: 8))
        app.buttons["pickup.tab.identity"].tap()
        return app
    }

    @MainActor
    func testLiveSFCardHasNoRefreshAction() {
        let app = openIdentity(arguments: ["-live-identity"])
        XCTAssertTrue(app.staticTexts["顺丰身份码"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["pickup.identity.refresh"].exists)
    }

    @MainActor
    func testCainiaoLoadingCardAndDisplayPlatforms() throws {
        let app = openIdentity(arguments: ["-slow-cainiao"])
        XCTAssertTrue(app.buttons["pickup.identity.refresh"].waitForExistence(timeout: 8))

        let cainiao = app.buttons["pickup.identity.platform.cainiao"]
        XCTAssertTrue(cainiao.waitForExistence(timeout: 8))
        cainiao.tap()

        let loading = app.staticTexts["正在获取菜鸟驿站身份码"]
        XCTAssertTrue(loading.waitForExistence(timeout: 6))
        capture(app, name: "pickup-cainiao-loading")

        let display = app.buttons["pickup.identity.display"].exists ? app.buttons["pickup.identity.display"] : app.buttons["显示平台"]
        XCTAssertTrue(display.waitForExistence(timeout: 4))
        display.tap()
        XCTAssertTrue(app.navigationBars["选择显示的平台"].waitForExistence(timeout: 6))
        capture(app, name: "pickup-display-platforms")

        app.buttons["pickup.identity.choice.sf"].tap()
        app.buttons["pickup.identity.choice.taobao"].tap()
        app.buttons["pickup.identity.choice.pdd"].tap()
        app.buttons["完成"].tap()

        XCTAssertTrue(app.staticTexts["正在获取菜鸟驿站身份码"].waitForExistence(timeout: 6))
        XCTAssertFalse(app.buttons["pickup.identity.platform.sf"].exists)
        capture(app, name: "pickup-single-platform")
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
