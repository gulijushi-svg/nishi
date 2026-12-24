import Foundation
import NishiCore
import XCTest
@testable import NishiApp

@MainActor
final class ReviewGuardTests: XCTestCase {
    func testScheduleOwnerSurvivesReloadAndSignOutClearsSharedSnapshot() async throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let store = NishiLocalStore(baseDirectory: path)
        let keys = InMemoryKeychainStore()
        let a = AppEnvironment(localStore: store, keychain: keys)
        let sample = DemoFixtures.schedule(term: TermSpec(xnm: 2026, term: 1))
        a.replaceSchedule(sample, source: .academic)
        a.addCustomCourse(CustomCourse(id: "local", name: "课", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, startWeek: 1, endWeek: 2))
        store.saveNotes(DemoFixtures.notes())
        let b = AppEnvironment(localStore: store, keychain: keys)
        b.signOutXuexitong()
        XCTAssertEqual(b.schedule?.origin, .academic)
        XCTAssertFalse(b.notes.isEmpty)
        b.signOutAcademic()
        XCTAssertNil(b.schedule)
        XCTAssertNil(store.loadSchedule())
        XCTAssertEqual(NishiLocalStore.loadWidgetSnapshot()?.courses.count, 0)
        XCTAssertTrue(store.loadNotes().isEmpty)
        XCTAssertTrue(store.loadCustomCourses().isEmpty)
        b.replaceSchedule(sample, source: .xuexitong)
        b.signOutXuexitong()
        XCTAssertNil(store.loadSchedule())
    }

    func testWashJournalRestoresOnlyOwnTradeAndRejectsStaleCallback() async throws {
        let keys = InMemoryKeychainStore()
        let a = try XCTUnwrap(WashTradeJournal(keychain: keys, account: "A"))
        let start = try a.reserve(device: 1)
        let order = try a.attach(WashCreateTrade(tradeNo: "T1", orderId: "O1"), to: start)
        let reloaded = try XCTUnwrap(WashTradeJournal(keychain: keys, account: "A"))
        XCTAssertEqual(try reloaded.load(), order)
        XCTAssertThrowsError(try reloaded.reserve(device: 2))
        XCTAssertNil(try WashTradeJournal(keychain: keys, account: "B")?.load())
        XCTAssertFalse(order.resolved(by: []))
        XCTAssertTrue(start.mayConfirmMissing(in: []))
        XCTAssertTrue(order.mayConfirmMissing(in: []))
        XCTAssertTrue(order.mayConfirmMissing(in: [WashOrderItem(id: "O2", orderStatus: 2)]))
        XCTAssertFalse(order.mayConfirmMissing(in: [WashOrderItem(id: "O1", orderStatus: 2)]))
        XCTAssertFalse(order.mayConfirmMissing(in: [WashOrderItem(id: "O2", orderStatus: 0)]))
        XCTAssertFalse(start.mayConfirmMissing(in: [WashOrderItem(orderStatus: 0)]))
        XCTAssertFalse(order.resolvedDetail(WashOrderDetail(id: "O1", orderStatus: 2, lineItems: [WashOrderLineItem(goodsId: 2)])))
        XCTAssertTrue(order.resolvedDetail(WashOrderDetail(id: "O1", orderStatus: 1, lineItems: [WashOrderLineItem(goodsId: 1)])))
        XCTAssertFalse(order.resolved(by: [WashOrderItem(id: "O1", orderStatus: 0)]))
        XCTAssertFalse(order.resolved(by: [WashOrderItem(id: "O2", orderStatus: 2)]))
        XCTAssertTrue(order.resolved(by: [WashOrderItem(orderNo: "T1", orderStatus: 3)]))
        XCTAssertFalse(order.resolved(afterLookup: [WashOrderItem(id: "O2", orderStatus: 2)], details: [
            WashOrderDetail(id: "O2", orderStatus: 2)
        ]))
        XCTAssertTrue(order.resolved(afterLookup: [], details: [
            WashOrderDetail(id: "OTHER", orderStatus: 2),
            WashOrderDetail(id: "T1", orderStatus: 3, lineItems: [WashOrderLineItem(goodsId: 1)])
        ]))
        XCTAssertFalse(order.resolved(afterLookup: [WashOrderItem(id: "O1", orderStatus: 0)], details: [
            WashOrderDetail(id: "O1", orderStatus: 2)
        ]))
        try reloaded.release(order)
        _ = try reloaded.reserve(device: 2)
        XCTAssertThrowsError(try a.release(order))
    }

    func testPocketReadTimeoutKeepsSuccessfulReceipt() async throws {
        var writes = 0
        var notice = ""
        let detail: String? = try await PocketWrite.submit {
            writes += 1
            return "签到成功"
        } accepted: { notice = $0 } read: {
            throw URLError(.timedOut)
        }
        XCTAssertEqual(writes, 1)
        XCTAssertEqual(notice, "签到成功")
        XCTAssertNil(detail)
        XCTAssertTrue(PocketWrite.uncertain(PocketError.transient("网络不可用")))
        XCTAssertFalse(PocketWrite.uncertain(PocketError.message("请补全表单")))
    }
}
