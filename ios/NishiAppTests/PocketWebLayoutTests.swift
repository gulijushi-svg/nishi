import NishiCore
import SwiftUI
import UIKit
import WebKit
import XCTest
@testable import NishiApp

@MainActor
final class PocketWebLayoutTests: XCTestCase {
    func testCreditApplicationFooterIsTappableAndTabsReturnOnPop() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let previousWindow = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        defer {
            window.isHidden = true
            previousWindow?.makeKey()
        }

        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let environment = AppEnvironment(
            localStore: NishiLocalStore(baseDirectory: directory),
            keychain: InMemoryKeychainStore(),
            launchDemo: true
        )
        let navigation = TestNavigation()
        let root = TestTabs(navigation: navigation).environment(environment)
        window.rootViewController = UIHostingController(rootView: root)
        window.makeKeyAndVisible()
        try await waitForLayout(in: window, message: "Expected tabs before opening PU") {
            window.hasVisibleTabBar
        }

        let page = try XCTUnwrap(pocketH5Pages().first { $0.code == "apply" })
        navigation.path.append(PocketRoute.web(page.name, page.url))
        try await waitForLayout(in: window, message: "The fixed submit area must receive taps inside the safe area") {
            guard let web = window.firstSubview(of: WKWebView.self), !window.hasVisibleTabBar else { return false }
            let safe = window.safeAreaLayoutGuide.layoutFrame
            let frame = web.convert(web.bounds, to: window)
            let submit = CGPoint(x: safe.midX, y: safe.maxY - 20)
            guard frame.maxY <= safe.maxY + 1, let target = window.hitTest(submit, with: nil) else { return false }
            return target.isDescendant(of: web)
        }

        navigation.path.removeLast()
        try await waitForLayout(in: window, message: "Expected tabs after closing PU") {
            window.hasVisibleTabBar && window.firstSubview(of: WKWebView.self) == nil
        }
    }

    private func waitForLayout(in window: UIWindow, message: String, until ready: () -> Bool) async throws {
        for _ in 0..<100 {
            window.layoutIfNeeded()
            if ready() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail(message)
    }
}

private final class TestNavigation: ObservableObject {
    @Published var path = NavigationPath()
}

private struct TestTabs: View {
    @ObservedObject var navigation: TestNavigation

    var body: some View {
        TabView {
            NavigationStack(path: $navigation.path) {
                Text("PU 口袋")
                    .pocketNavigationDestinations(path: $navigation.path)
            }
            .tabItem { Label("首页", systemImage: "house") }
            Text("我的").tabItem { Label("我的", systemImage: "person") }
        }
    }
}

private extension UIView {
    func firstSubview<ViewType: UIView>(of type: ViewType.Type) -> ViewType? {
        if let match = self as? ViewType { return match }
        for child in subviews {
            if let match = child.firstSubview(of: type) { return match }
        }
        return nil
    }
}

private extension UIWindow {
    var hasVisibleTabBar: Bool {
        guard let bar = firstSubview(of: UITabBar.self), !bar.isHidden, bar.alpha > 0 else { return false }
        return bounds.intersects(bar.convert(bar.bounds, to: self))
    }
}
