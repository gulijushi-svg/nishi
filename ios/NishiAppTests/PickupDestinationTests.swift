import XCTest
@testable import NishiApp

final class PickupDestinationTests: XCTestCase {
    func testLatestShortcutEntriesStayInMenuOrder() {
        let destinations = PickupDestination.latest
        XCTAssertEqual(destinations.map(\.id), ["pdd-code", "cainiao-code", "taobao-code", "pdd-list", "taobao-list"])
        XCTAssertEqual(destinations.map(\.title), ["拼多多取件码", "菜鸟取件码", "淘宝取件码", "拼多多", "淘宝"])
        XCTAssertEqual(
            destinations.map(\.appURL.absoluteString),
            [
                "pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11",
                "cainiao://desktop/station_code",
                "taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100410%2Flast-mile-fe%2Fm-end-identity-code%2Fhome",
                "pinduoduo://com.xunmeng.pinduoduo/mdkd/package",
                "taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100333%2Flast-mile-fe%2Fm-end-school-tab%2Fhome",
            ]
        )
    }

    func testOnlyTaobaoEntriesFallBackToTheEmbeddedHttpsPage() {
        let byID = Dictionary(uniqueKeysWithValues: PickupDestination.latest.map { ($0.id, $0) })
        XCTAssertNil(byID["pdd-code"]?.webURL)
        XCTAssertNil(byID["cainiao-code"]?.webURL)
        XCTAssertNil(byID["pdd-list"]?.webURL)
        XCTAssertEqual(
            byID["taobao-code"]?.webURL?.absoluteString,
            "https://pages-fast.m.taobao.com/wow/z/uniapp/1100410/last-mile-fe/m-end-identity-code/home"
        )
        XCTAssertEqual(
            byID["taobao-list"]?.webURL?.absoluteString,
            "https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home"
        )
    }

    func testInstalledAppWinsAndMissingTaobaoUsesBrowser() throws {
        let taobao = try XCTUnwrap(PickupDestination.latest.first { $0.id == "taobao-code" })
        let cainiao = try XCTUnwrap(PickupDestination.latest.first { $0.id == "cainiao-code" })

        let installed = PickupLaunch.choose(taobao) { _ in true }
        XCTAssertEqual(installed, .app(taobao.appURL))
        XCTAssertNil(installed.notice)

        let browser = PickupLaunch.choose(taobao) { _ in false }
        XCTAssertEqual(browser, .web(try XCTUnwrap(taobao.webURL)))
        XCTAssertEqual(browser.notice, "已通过浏览器打开淘宝页面。")

        let missing = PickupLaunch.choose(cainiao) { _ in false }
        XCTAssertEqual(missing, .unavailable(appName: "菜鸟", title: "菜鸟取件码"))
        XCTAssertNil(missing.url)
        XCTAssertEqual(missing.notice, "请先安装菜鸟，再打开菜鸟取件码。")
    }

    func testWebFallbackRejectsOtherHosts() throws {
        let foreign = try XCTUnwrap(URL(string: "taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fexample.com%2Fcode"))
        XCTAssertNil(PickupDestination.webFallback(from: foreign))
        let plain = try XCTUnwrap(URL(string: "cainiao://desktop/station_code"))
        XCTAssertNil(PickupDestination.webFallback(from: plain))
    }

    @MainActor
    func testOpenResultControlsFallbackAndFailure() async throws {
        let taobao = try XCTUnwrap(PickupDestination.latest.first { $0.id == "taobao-list" })
        let web = try XCTUnwrap(taobao.webURL)
        var attempts = [URL]()
        let retry = await PickupLaunch.launch(taobao, canOpen: { _ in true }) { url in
            attempts.append(url)
            return url == web
        }
        XCTAssertEqual(retry, .web(web))
        XCTAssertEqual(attempts, [taobao.appURL, web])

        attempts.removeAll()
        let failed = await PickupLaunch.launch(taobao, canOpen: { _ in false }) { url in
            attempts.append(url)
            return false
        }
        XCTAssertEqual(attempts, [web])
        XCTAssertEqual(failed, .failed(title: taobao.title))
        XCTAssertNil(failed.url)

        let success = await PickupLaunch.launch(taobao, canOpen: { _ in true }) { $0 == taobao.appURL }
        XCTAssertEqual(success, .app(taobao.appURL))
    }

    @MainActor
    func testAppOnlyEntryNeverOpensAnUnrelatedPage() async throws {
        let pdd = try XCTUnwrap(PickupDestination.latest.first { $0.id == "pdd-code" })
        let absent = await PickupLaunch.launch(pdd, canOpen: { _ in false }) { _ in
            XCTFail("No application or fallback is available")
            return false
        }
        XCTAssertEqual(absent, .unavailable(appName: pdd.appName, title: pdd.title))
        let failed = await PickupLaunch.launch(pdd, canOpen: { _ in true }) { _ in false }
        XCTAssertEqual(failed, .failed(title: pdd.title))
    }

    func testWebFallbackRequiresAUniqueTrustedLink() throws {
        let base = "taobao://m.taobao.com/tbopen/index.html?h5Url="
        let page = "https%3A%2F%2Fpages-fast.m.taobao.com%2Fcode"
        for raw in [
            base + page + "&h5Url=" + page,
            base.replacingOccurrences(of: "m.taobao.com", with: "example.org") + page,
            base + "http%3A%2F%2Fpages-fast.m.taobao.com%2Fcode",
            base + "https%3A%2F%2Fpages-fast.m.taobao.com%3A8443%2Fcode",
            base + "https%3A%2F%2Fuser%40pages-fast.m.taobao.com%2Fcode",
        ] {
            XCTAssertNil(PickupDestination.webFallback(from: try XCTUnwrap(URL(string: raw))))
        }
    }
}
