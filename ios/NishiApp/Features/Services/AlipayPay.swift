// Official Alipay app-payment SDK. The order string comes from the laundry prepay API.
import AlipaySDK
import Foundation
import UIKit

@MainActor
enum AlipayPay {
    static let scheme = "nishi"

    enum Outcome: Equatable {
        case success
        case cancelled
        case failed(String)
    }

    private static var handler: ((Outcome) -> Void)?
    private static var leftApp = false
    private static var resignObserver: NSObjectProtocol?
    private static var activeObserver: NSObjectProtocol?
    private static var recoveryTask: Task<Void, Never>?

    static func start(_ order: String, onResult: @escaping (Outcome) -> Void) {
        if let stale = handler {
            cleanup()
            stale(.cancelled)
        }
        handler = onResult
        leftApp = false

        let center = NotificationCenter.default
        resignObserver = center.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { _ in
            Task { @MainActor in
                leftApp = true
            }
        }
        activeObserver = center.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { _ in
            Task { @MainActor in
                guard leftApp, handler != nil else { return }
                recoveryTask?.cancel()
                recoveryTask = Task { @MainActor in
                    try? await Task.sleep(nanoseconds: 1_200_000_000)
                    guard !Task.isCancelled, handler != nil else { return }
                    finish(.failed("已返回泥石，若已完成支付请在历史订单刷新查看"))
                }
            }
        }

        AlipaySDK.defaultService().payOrder(order, fromScheme: scheme) { (result: [AnyHashable: Any]?) in
            let parsed = outcome(from: result)
            Task { @MainActor in
                finish(parsed)
            }
        }
    }

    static func handleReturn(_ url: URL) {
        guard url.host == "safepay" else { return }
        AlipaySDK.defaultService().processOrder(withPaymentResult: url) { (result: [AnyHashable: Any]?) in
            let parsed = outcome(from: result)
            Task { @MainActor in
                finish(parsed)
            }
        }
    }

    private static func finish(_ outcome: Outcome) {
        guard let callback = handler else { return }
        cleanup()
        callback(outcome)
    }

    private static func cleanup() {
        handler = nil
        leftApp = false
        recoveryTask?.cancel()
        recoveryTask = nil
        let center = NotificationCenter.default
        if let resignObserver {
            center.removeObserver(resignObserver)
            self.resignObserver = nil
        }
        if let activeObserver {
            center.removeObserver(activeObserver)
            self.activeObserver = nil
        }
    }

    nonisolated private static func outcome(from result: [AnyHashable: Any]?) -> Outcome {
        let status = (result?["resultStatus"] as? String) ?? ""
        switch status {
        case "9000":
            return .success
        case "6001":
            return .cancelled
        case "8000":
            return .failed("支付结果确认中，请稍后查看订单")
        case "6002":
            return .failed("网络连接出错，请稍后查看订单")
        default:
            let memo = (result?["memo"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if memo.isEmpty {
                return .failed(status.isEmpty ? "支付未完成" : "支付未完成（\(status)）")
            }
            return .failed(memo)
        }
    }
}
