// Official Alipay app-payment SDK. The order string comes from the laundry prepay API.
import AlipaySDK
import Foundation

enum AlipayPay {
    static let scheme = "nishi"

    enum Outcome: Equatable {
        case success
        case cancelled
        case failed(String)
    }

    private static var handler: ((Outcome) -> Void)?

    static func start(_ order: String, onResult: @escaping (Outcome) -> Void) {
        handler = onResult
        AlipaySDK.defaultService().payOrder(order, fromScheme: scheme) { (result: [AnyHashable: Any]?) in
            deliver(result)
        }
    }

    static func handleReturn(_ url: URL) {
        guard url.host == "safepay" else { return }
        AlipaySDK.defaultService().processOrder(withPaymentResult: url, standbyCallback: nil)
    }

    private static func deliver(_ result: [AnyHashable: Any]?) {
        let callback = handler
        handler = nil
        let outcome = outcome(from: result)
        if Thread.isMainThread {
            callback?(outcome)
        } else {
            DispatchQueue.main.async {
                callback?(outcome)
            }
        }
    }

    private static func outcome(from result: [AnyHashable: Any]?) -> Outcome {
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
