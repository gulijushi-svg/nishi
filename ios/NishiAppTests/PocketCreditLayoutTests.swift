import NishiCore
import SwiftUI
import UIKit
import WebKit
import XCTest
@testable import NishiApp

@MainActor
final class PocketCreditLayoutTests: XCTestCase {
    func testNativeCreditFormHasNoWebViewNoTabBarOverlapAndStaysTappableAfterScrolling() async throws {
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
        let hostState = CreditLayoutTestState()
        let root = CreditLayoutTestTabs(state: hostState).environment(environment)
        let rootVC = UIHostingController(rootView: root)
        window.rootViewController = rootVC
        window.makeKeyAndVisible()

        try await waitForLayout(in: window, message: "Expected initial tab bar") {
            window.firstSubview(of: UITabBar.self) != nil
        }

        // 先按真实入口推入第 1 级 PU 口袋，再弹出原生学分认定模态页并直达长表单（formId: 101）
        hostState.path.append(PocketRoute.home(handlesLinks: false))
        try await waitForLayout(in: window, message: "Expected PocketHomeView pushed on stack") {
            hostState.path.count == 1
        }

        hostState.showCreditModal = true
        try await waitForLayout(in: window, message: "Expected fullScreenCover to present native credit modal") {
            guard let presented = rootVC.presentedViewController else { return false }
            return presented.view.activeTallScrollView != nil
        }

        let presented = try XCTUnwrap(rootVC.presentedViewController)
        let presentedView = try XCTUnwrap(presented.view)
        let scrollView = try XCTUnwrap(presentedView.activeTallScrollView)

        // 1. 纯 SwiftUI 原生实现：不得存在任何 WKWebView
        XCTAssertNil(presentedView.firstSubview(of: WKWebView.self))

        // 2. 模态页内部不存在 UITabBar，底部「提交申请」命中点落在模态页视图内
        XCTAssertNil(presentedView.firstSubview(of: UITabBar.self))
        try assertSubmitRegionIsClear(in: window, presentedView: presentedView)

        // 3. 滚到底部后再次校验安全区与命中目标
        let maxOffsetY = max(0, scrollView.contentSize.height - scrollView.bounds.height + scrollView.adjustedContentInset.bottom)
        scrollView.setContentOffset(CGPoint(x: 0, y: maxOffsetY), animated: false)
        try await waitForLayout(in: window, message: "Expected native form scroll view to reach bottom") {
            scrollView.contentOffset.y >= maxOffsetY - 2
        }
        try assertSubmitRegionIsClear(in: window, presentedView: presentedView)

        // 4. 关闭模态页后恢复底层导航
        hostState.showCreditModal = false
        try await waitForLayout(in: window, message: "Expected credit modal to dismiss cleanly") {
            rootVC.presentedViewController == nil
        }
    }

    private func assertSubmitRegionIsClear(in window: UIWindow, presentedView: UIView) throws {
        let safe = window.safeAreaLayoutGuide.layoutFrame
        let submitPoint = CGPoint(x: safe.midX, y: safe.maxY - 24)
        let hit = try XCTUnwrap(window.hitTest(submitPoint, with: nil))
        XCTAssertTrue(hit.isDescendant(of: presentedView), "Bottom submit touch must land inside presented native credit view")
        XCTAssertFalse(hit is UITabBar)
        XCTAssertFalse(hit.hasAncestor(of: UITabBar.self))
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

private final class CreditLayoutTestState: ObservableObject {
    @Published var path = NavigationPath()
    @Published var showCreditModal = false
}

private struct CreditLayoutTestTabs: View {
    @ObservedObject var state: CreditLayoutTestState

    var body: some View {
        TabView {
            NavigationStack(path: $state.path) {
                Text("首页")
                    .pocketNavigationDestinations(path: $state.path)
                    .toolbar(state.path.isEmpty ? .visible : .hidden, for: .tabBar)
            }
            .tabItem { Label("首页", systemImage: "house") }
            Text("我的").tabItem { Label("我的", systemImage: "person") }
        }
        .fullScreenCover(isPresented: $state.showCreditModal) {
            PocketCreditModalView(initialFormId: 101)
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

    var activeTallScrollView: UIScrollView? {
        allSubviews(of: UIScrollView.self).last { scroll in
            !scroll.isHidden && scroll.alpha > 0 && scroll.bounds.height > 0 && scroll.contentSize.height > scroll.bounds.height
        }
    }

    func allSubviews<ViewType: UIView>(of type: ViewType.Type) -> [ViewType] {
        var result: [ViewType] = []
        if let match = self as? ViewType { result.append(match) }
        for child in subviews {
            result.append(contentsOf: child.allSubviews(of: type))
        }
        return result
    }

    func hasAncestor<ViewType: UIView>(of type: ViewType.Type) -> Bool {
        var current = superview
        while let view = current {
            if view is ViewType { return true }
            current = view.superview
        }
        return false
    }
}
