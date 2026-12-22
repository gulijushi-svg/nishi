import WebKit
import XCTest
@testable import NishiApp

@MainActor
final class CainiaoCardScriptTests: XCTestCase, WKNavigationDelegate {
    private let loaded = XCTestExpectation(description: "Loaded offline identity page")

    func testReadyHidesSpinnerAndLoginRestoresOfficialPage() async throws {
        let webView = try await loadFixture()
        try await assertPage(webView, """
            \(CainiaoCardScript.phaseProbe) === 'loading' &&
            getComputedStyle(document.querySelector('.nishi-loading')).display === 'flex' &&
            document.getElementById('root').inert
            """)

        _ = try await webView.evaluateJavaScript("""
            document.getElementById('root').innerHTML =
              '<img id="auth-code-id" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=">';
            """)
        try await waitForPhase(.ready, in: webView)
        try await assertPage(webView, """
            getComputedStyle(document.querySelector('.nishi-loading')).display === 'none' &&
            getComputedStyle(document.querySelector('.nishi-expiry')).display === 'none' &&
            document.querySelector('[data-nishi-barcode]').getClientRects().length > 0
            """)

        _ = try await webView.evaluateJavaScript("""
            document.getElementById('root').insertAdjacentHTML('beforeend', '<input type="tel">');
            true;
            """)
        try await waitForPhase(.official, in: webView)
        try await assertPage(webView, """
            !document.getElementById('root').inert &&
            getComputedStyle(document.getElementById('root')).transform === 'none' &&
            getComputedStyle(document.getElementById('nishi-cainiao-card')).display === 'none' &&
            !document.querySelector('[data-nishi-barcode]').hasAttribute('src')
            """)
    }

    func testBrokenImageDoesNotMarkCardReady() async throws {
        let webView = try await loadFixture(content: #"<img id="auth-code-id" src="data:image/png;base64,AA==">"#)
        try await assertPage(webView, """
            document.getElementById('auth-code-id').complete &&
            document.getElementById('auth-code-id').naturalWidth === 0 &&
            \(CainiaoCardScript.phaseProbe) === 'loading' &&
            getComputedStyle(document.querySelector('.nishi-ready')).display === 'none'
            """)
    }

    func testBarcodeEnlargementUnifiedHeaderAndDarkTheme() async throws {
        let webView = try await loadFixture(content: """
            <div class="home-name-1">138****1234</div>
            <img id="auth-code-id" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=">
            <div class="info-bottom-root-1">3分钟后自动刷新</div>
            """)
        try await waitForPhase(.ready, in: webView)
        try await assertPage(webView, """
            document.querySelector('.nishi-refresh') === null &&
            document.querySelector('#nishi-cainiao-card header .nishi-expiry').textContent === '3分钟后自动刷新' &&
            document.querySelector('.nishi-phone').textContent === '138****1234' &&
            document.querySelector('.nishi-hint').textContent === '点按条码放大'
            """)

        _ = try await webView.evaluateJavaScript("document.querySelector('[data-nishi-barcode]').click(); true;")
        try await assertPage(webView, """
            document.querySelector('[data-nishi-barcode]').getAttribute('data-enlarged') === 'true' &&
            document.querySelector('.nishi-hint').textContent === '点按条码还原'
            """)

        _ = try await webView.evaluateJavaScript("window.__nishiCainiaoCard(true); true;")
        try await assertPage(webView, """
            document.documentElement.getAttribute('data-nishi-theme') === 'dark'
            """)

        _ = try await webView.evaluateJavaScript("""
            document.getElementById('root').insertAdjacentHTML('beforeend', '<input type="tel">');
            true;
            """)
        try await waitForPhase(.official, in: webView)
        try await assertPage(webView, """
            !document.querySelector('[data-nishi-barcode]').hasAttribute('data-enlarged') &&
            document.querySelector('.nishi-hint').textContent === '点按条码放大'
            """)
    }

    private func loadFixture(content: String = "") async throws -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 375, height: 540), configuration: configuration)
        webView.navigationDelegate = self
        // Use the production origin and path without fetching the site or changing the script's URL guard.
        let url = try XCTUnwrap(IdentityEntry.cainiao.officialPage)
        webView.loadSimulatedRequest(URLRequest(url: url), responseHTML: """
            <!DOCTYPE html><body><div id="root">\(content)</div></body>
            """)
        await fulfillment(of: [loaded], timeout: 10)
        _ = try await webView.evaluateJavaScript(CainiaoCardScript.bootstrap(dark: false) + "\ntrue;")
        return webView
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded.fulfill()
    }

    private func waitForPhase(_ phase: CainiaoCardPhase, in webView: WKWebView) async throws {
        // Offscreen WKWebViews can throttle timers. Drive the same sync function until the image decodes.
        let probe = "window.__nishiCainiaoCard(false);\n" + CainiaoCardScript.phaseProbe
        let deadline = ContinuousClock.now + .seconds(5)
        repeat {
            let value = try await webView.evaluateJavaScript(probe)
            if value as? String == phase.rawValue { return }
            try await Task.sleep(for: .milliseconds(50))
        } while ContinuousClock.now < deadline
        XCTFail("Cainiao card did not reach \(phase.rawValue)")
    }

    private func assertPage(
        _ webView: WKWebView, _ condition: String, file: StaticString = #filePath, line: UInt = #line
    ) async throws {
        let result = try await webView.evaluateJavaScript(condition)
        XCTAssertEqual(result as? Bool, true, condition, file: file, line: line)
    }
}
