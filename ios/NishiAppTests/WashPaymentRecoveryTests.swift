import XCTest
@testable import NishiApp

@MainActor
final class WashPaymentRecoveryTests: XCTestCase {
    func testOnlySuccessSkipsReconciliation() {
        XCTAssertNil(WashPaymentRecovery(outcome: .success))
        XCTAssertEqual(WashPaymentRecovery(outcome: .cancelled), .cancelled)
        XCTAssertEqual(WashPaymentRecovery(outcome: .failed("network")), .paymentUnconfirmed)
    }

    func testEachUncertainOutcomeNavigatesAndRereadsOnce() async {
        for recovery in [WashPaymentRecovery.cancelled, .paymentUnconfirmed, .orderUnconfirmed, .paymentUnavailable] {
            var events: [String] = []
            await recovery.reconcile(
                isCurrent: { true },
                showHistory: { events.append("orders") },
                notify: { message in
                    XCTAssertTrue(message.contains("勿重复下单"))
                    events.append("warning")
                },
                refreshFirstPage: { events.append("read"); return true }
            )
            XCTAssertEqual(events, ["orders", "warning", "read"])
        }
    }

    func testFailedRefreshKeepsPaymentWarningAndAddsRetryGuidance() async {
        var messages: [String] = []
        await WashPaymentRecovery.cancelled.reconcile(
            isCurrent: { true },
            showHistory: {},
            notify: { messages.append($0) },
            refreshFirstPage: { false }
        )
        XCTAssertEqual(messages.count, 2)
        XCTAssertTrue(messages.last?.contains("已取消支付") == true)
        XCTAssertTrue(messages.last?.contains("订单刷新失败") == true)
    }

    func testCancelledTaskCannotAnnounceFailureAfterTheRead() async {
        var messages: [String] = []
        let recovery = Task { @MainActor in
            await WashPaymentRecovery.cancelled.reconcile(
                isCurrent: { true },
                showHistory: {},
                notify: { messages.append($0) },
                refreshFirstPage: {
                    withUnsafeCurrentTask { $0?.cancel() }
                    return false
                }
            )
        }
        await recovery.value
        XCTAssertEqual(messages.count, 1)
    }

    func testExpiredOrSupersededRecoveryCannotOverwriteNewerState() async {
        await WashPaymentRecovery.orderUnconfirmed.reconcile(
            isCurrent: { false },
            showHistory: { XCTFail("stale navigation") },
            notify: { _ in XCTFail("stale warning") },
            refreshFirstPage: { XCTFail("stale read"); return true }
        )
        for changedAccount in [false, true] {
            var current = true
            var messages: [String] = []
            await WashPaymentRecovery.paymentUnconfirmed.reconcile(
                isCurrent: { current },
                showHistory: {},
                notify: { messages.append($0) },
                refreshFirstPage: {
                    current = !changedAccount
                    return changedAccount ? false : nil
                }
            )
            XCTAssertEqual(messages.count, 1)
        }
    }
}
