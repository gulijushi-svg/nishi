import CryptoKit
import Foundation
import NishiCore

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

/// No token, payment payload or price is stored. The request ID prevents an old
/// callback from clearing a newer purchase after a session transition.
struct PendingWashTrade: Codable, Equatable {
    let id: UUID
    let device: Int
    var references: [String]

    func matches(_ row: WashOrderItem) -> Bool {
        [row.id, row.orderNo].compactMap { $0 }.contains { !$0.isEmpty && references.contains($0) }
    }

    /// Manual release is allowed only after a verified list still cannot identify this trade.
    /// A stored reference that never matches may be confirmed when no unpaid order is visible.
    func mayConfirmMissing(in rows: [WashOrderItem]) -> Bool {
        if rows.contains(where: { $0.orderStatus == 0 }) { return false }
        if references.isEmpty { return rows.allSatisfy { [1, 2, 3].contains($0.orderStatus) } }
        return !rows.contains(where: matches)
    }

    /// Release only when a stored reference matches a terminal order. Never guess from time or amount.
    func resolved(afterLookup rows: [WashOrderItem], details: [WashOrderDetail]) -> Bool {
        if rows.contains(where: matches) { return resolved(by: rows) }
        for detail in details {
            let ids = [detail.id, detail.orderNo].compactMap { $0 }
            guard ids.contains(where: references.contains) else { continue }
            return resolvedDetail(detail)
        }
        return false
    }

    func resolvedDetail(_ detail: WashOrderDetail) -> Bool {
        let ids = [detail.id, detail.orderNo].compactMap { $0 }
        guard ids.contains(where: references.contains), [1, 2, 3].contains(detail.orderStatus) else { return false }
        let items = detail.lineItems ?? []
        return items.isEmpty || items.contains { $0.goodsId == device }
    }

    func resolved(by rows: [WashOrderItem]) -> Bool {
        let matching = rows.filter(matches)
        return !matching.isEmpty && matching.allSatisfy { [1, 2, 3].contains($0.orderStatus) }
    }
}

@MainActor
struct WashTradeJournal {
    private let keychain: any KeychainStoring
    private let key: String
    enum Failure: Error { case pending, superseded }

    init?(keychain: any KeychainStoring, account: String) {
        let identity = account.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !identity.isEmpty else { return nil }
        self.keychain = keychain
        self.key = "wash.pending." + Data(SHA256.hash(data: Data(identity.utf8))).base64EncodedString()
    }

    func load() throws -> PendingWashTrade? {
        let raw: String?
        if let store = keychain as? KeychainStore {
            raw = try store.readString(forKey: key)
        } else {
            raw = keychain.loadString(forKey: key)
        }
        guard let raw else { return nil }
        return try JSONDecoder().decode(PendingWashTrade.self, from: Data(raw.utf8))
    }

    private func persist(_ order: PendingWashTrade) throws {
        let data = try JSONEncoder().encode(order)
        try keychain.saveString(String(decoding: data, as: UTF8.self), forKey: key)
    }

    func reserve(device: Int) throws -> PendingWashTrade {
        guard try load() == nil else { throw Failure.pending }
        let pending = PendingWashTrade(id: UUID(), device: device, references: [])
        try persist(pending)
        return pending
    }

    func attach(_ trade: WashCreateTrade, to request: PendingWashTrade) throws -> PendingWashTrade {
        guard try load() == request else { throw Failure.superseded }
        var updated = request
        updated.references = [trade.orderId, trade.tradeNo]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        try persist(updated)
        return updated
    }

    func release(_ request: PendingWashTrade) throws {
        guard try load() == request else { throw Failure.superseded }
        if let store = keychain as? KeychainStore {
            try store.deleteString(forKey: key)
        } else {
            keychain.delete(forKey: key)
        }
    }
}
