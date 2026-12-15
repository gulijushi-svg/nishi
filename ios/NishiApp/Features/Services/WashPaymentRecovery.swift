/// Cancellation is not evidence that no order was created. Only reread history;
/// never retry either trade creation or the payment SDK from this path.
enum WashPaymentRecovery: Equatable {
    case cancelled
    case paymentUnconfirmed
    case orderUnconfirmed
    case paymentUnavailable

    init?(outcome: AlipayPay.Outcome) {
        switch outcome {
        case .success: return nil
        case .cancelled: self = .cancelled
        case .failed: self = .paymentUnconfirmed
        }
    }

    private var notice: String {
        switch self {
        case .cancelled: return "已取消支付，请先核对历史订单，勿重复下单。"
        case .paymentUnconfirmed: return "支付结果未确认，请先核对历史订单，勿重复下单。"
        case .orderUnconfirmed: return "下单或支付结果未确认，请先核对历史订单，勿重复下单。"
        case .paymentUnavailable: return "订单已创建，暂时无法付款，请先核对历史订单，勿重复下单。"
        }
    }

    @MainActor
    func reconcile(
        isCurrent: () -> Bool,
        showHistory: () -> Void,
        notify: (String) -> Void,
        refreshFirstPage: () async -> Bool?
    ) async {
        guard isCurrent(), !Task.isCancelled else { return }
        showHistory()
        notify(notice)
        // nil means a newer request/session owns the result, or the task was cancelled.
        guard let refreshed = await refreshFirstPage(), !refreshed,
              isCurrent(), !Task.isCancelled else { return }
        notify(notice + "订单刷新失败，当前记录可能不是最新，请点「刷新」重试。")
    }
}
