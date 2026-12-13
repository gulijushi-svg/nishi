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

    func testHistoryRefreshCancellationKeepsExistingRecordsVisible() async throws {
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
        let service = CancellingRefreshPocketService()
        let hostState = HistoryRefreshTestState()
        var snapshots: [[Int64]] = []
        let root = HistoryRefreshTestHost(
            state: hostState,
            service: service,
            onRecordsChanged: { ids in snapshots.append(ids) }
        ).environment(environment)

        window.rootViewController = UIHostingController(rootView: root)
        window.makeKeyAndVisible()

        try await waitForLayout(in: window, message: "Expected initial credit record to load") {
            snapshots.last == [5001]
        }

        // 第 2 次请求模拟 .refreshable 结构化任务被取消：既有记录不得清空
        hostState.refreshTrigger += 1
        try await waitForLayout(in: window, message: "Expected cancelled refresh attempt to run") {
            service.recordCallCount >= 2
        }
        try await Task.sleep(nanoseconds: 150_000_000)
        XCTAssertEqual(snapshots.last, [5001])
        XCTAssertFalse(snapshots.dropFirst().contains([]), "Pull-to-refresh must never wipe existing records to empty")

        // 第 3 次请求正常返回新数据：原地刷新成功
        hostState.refreshTrigger += 1
        try await waitForLayout(in: window, message: "Expected subsequent refresh to update records in place") {
            snapshots.last == [5001, 5002]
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

private final class HistoryRefreshTestState: ObservableObject {
    @Published var refreshTrigger = 0
}

private struct HistoryRefreshTestHost: View {
    @ObservedObject var state: HistoryRefreshTestState
    let service: any PocketServicing
    let onRecordsChanged: ([Int64]) -> Void

    var body: some View {
        NavigationStack {
            PocketCreditHistoryView(
                initialTab: .pending,
                serviceOverride: service,
                refreshTrigger: state.refreshTrigger,
                onRecordsChanged: onRecordsChanged,
                onOpenDetail: { _, _ in },
                onEdit: { _, _ in }
            )
        }
    }
}

private final class CancellingRefreshPocketService: PocketServicing, @unchecked Sendable {
    private let base = DemoPocketService()
    private let lock = NSLock()
    private var calls = 0

    var recordCallCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return calls
    }

    func snapshot() -> PocketAccountSnapshot { base.snapshot() }
    func bindStudent(_ studentId: String) { base.bindStudent(studentId) }
    func login(account: String, password: String) async throws -> PocketSmsChallenge? { try await base.login(account: account, password: password) }
    func loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) async throws {
        try await base.loginSms(phone: phone, code: code, username: username, sid: sid, account: account, password: password)
    }
    func sendVerifyCode(phone: String) async throws { try await base.sendVerifyCode(phone: phone) }
    func logout() { base.logout() }
    func activities(page: Int, title: String) async throws -> PocketPage<PocketActivity> { try await base.activities(page: page, title: title) }
    func activity(id: Int64) async throws -> PocketActivityDetail { try await base.activity(id: id) }
    func notices(id: Int64, page: Int) async throws -> PocketPage<PocketNotice> { try await base.notices(id: id, page: page) }
    func members(id: Int64, page: Int) async throws -> PocketPage<PocketMember> { try await base.members(id: id, page: page) }
    func signRecord(id: Int64) async throws -> PocketSignRecord { try await base.signRecord(id: id) }
    func perform(id: Int64, event: String, reason: String, address: String, star: Int, content: String) async throws -> String {
        try await base.perform(id: id, event: event, reason: reason, address: address, star: star, content: content)
    }
    func myActivities(type: Int, page: Int) async throws -> PocketPage<PocketActivity> { try await base.myActivities(type: type, page: page) }
    func todo(name: String, page: Int) async throws -> PocketPage<PocketActivity> { try await base.todo(name: name, page: page) }
    func collects(page: Int) async throws -> PocketPage<PocketActivity> { try await base.collects(page: page) }
    func tribes(page: Int, title: String) async throws -> PocketPage<PocketTribe> { try await base.tribes(page: page, title: title) }
    func tribe(id: Int64) async throws -> PocketTribeDetail { try await base.tribe(id: id) }
    func joinTribe(id: Int64) async throws { try await base.joinTribe(id: id) }
    func cancelTribe(id: Int64) async throws { try await base.cancelTribe(id: id) }
    func exitTribe(id: Int64) async throws { try await base.exitTribe(id: id) }
    func messages(page: Int) async throws -> PocketFeed { try await base.messages(page: page) }
    func stats() async throws -> PocketStats { try await base.stats() }
    func monthActivities(year: Int, month: Int, mine: Bool) async throws -> [PocketActivity] { try await base.monthActivities(year: year, month: month, mine: mine) }
    func canSign() async throws -> [PocketActivity] { try await base.canSign() }
    func scanSign(activityId: Int64, mid: String, signOut: Bool) async throws -> String {
        try await base.scanSign(activityId: activityId, mid: mid, signOut: signOut)
    }
    func webSession() -> PocketWebSession { base.webSession() }
    func creditOverview() async throws -> PocketCreditOverview { try await base.creditOverview() }
    func creditCategories(puType: Int) async throws -> [PocketCreditCategory] { try await base.creditCategories(puType: puType) }
    func creditRecords(status: PocketCreditStatusTab, page: Int) async throws -> PocketPage<PocketCreditRecord> {
        let attempt: Int = {
            lock.lock()
            defer { lock.unlock() }
            calls += 1
            return calls
        }()
        if attempt == 2 {
            throw CancellationError()
        }
        var result = try await base.creditRecords(status: status, page: page)
        if attempt >= 3 {
            result.items.append(
                PocketCreditRecord(
                    id: 5002,
                    formId: 101,
                    name: "团学履历补充申请",
                    categoryName: "技能培训类",
                    formName: "团学履历",
                    credit: "4",
                    semesterName: "2026-2027学年第一学期"
                )
            )
        }
        return result
    }
    func creditRecordDetail(id: Int64, formId: Int64) async throws -> PocketCreditRecordDetail { try await base.creditRecordDetail(id: id, formId: formId) }
    func creditForm(formId: Int64, applicationId: Int64?) async throws -> PocketCreditFormSchema { try await base.creditForm(formId: formId, applicationId: applicationId) }
    func uploadCreditAttachment(filename: String, mimeType: String, data: Data) async throws -> PocketCreditAttachment {
        try await base.uploadCreditAttachment(filename: filename, mimeType: mimeType, data: data)
    }
    func submitCreditApplication(_ submission: PocketCreditSubmission) async throws { try await base.submitCreditApplication(submission) }
    func deleteCreditRecord(id: Int64) async throws { try await base.deleteCreditRecord(id: id) }
    func searchCreditUsers(keyword: String) async throws -> [String] { try await base.searchCreditUsers(keyword: keyword) }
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
