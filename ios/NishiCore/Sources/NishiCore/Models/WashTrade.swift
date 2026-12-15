import Foundation

public func normalizeWashCategory(_ code: String?) -> String {
    let raw = code?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !raw.isEmpty else { return "" }
    guard let number = Int(raw) else { return raw }
    return String(format: "%02d", number)
}

public func washCategoryKind(_ code: String?) -> String {
    switch normalizeWashCategory(code) {
    case "00": return "洗衣机"
    case "01": return "洗鞋机"
    case "02": return "烘干机"
    case "03": return "吹风机"
    default: return "设备"
    }
}

public func isTimedWashCategory(_ code: String?) -> Bool {
    let category = normalizeWashCategory(code)
    return category == "02" || category == "03"
}

public func washDeviceIsTimed(categoryCode: String?, skus: [WashSku]) -> Bool {
    isTimedWashCategory(categoryCode) || skus.contains { !$0.timeTiers.isEmpty }
}

public func washTimeTiers(extAttr: String?) -> [WashTimeTier] {
    guard let extAttr, !extAttr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          let data = extAttr.data(using: .utf8),
          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let rows = root["perPrice"] as? [Any] else { return [] }
    let tiers: [WashTimeTier] = rows.compactMap { item in
        guard let row = item as? [String: Any] else { return nil }
        guard let minutes = washFlexInt(row["time"]), minutes > 0 else { return nil }
        guard let price = washFlexText(row["price"]) else { return nil }
        return WashTimeTier(minutes: minutes, price: price, enabled: washFlexEnabled(row["status"]))
    }
    return tiers.sorted { $0.minutes > $1.minutes }
}

public func washPortAvailable(stockState: Int?, scanAvailable: Bool?, extAttr: String? = nil) -> Bool {
    if let stockState, stockState != 1 { return false }
    let effectiveScan = scanAvailable ?? washExtAttrScanAvailable(extAttr)
    return effectiveScan != false
}

public func washPortSummary(_ ports: [WashSku]) -> String {
    guard !ports.isEmpty else { return "" }
    let free = ports.filter(\.portAvailable).count
    return free == 0 ? "全部使用中" : "\(free)/\(ports.count) 空闲"
}

public func washMoney(_ raw: String?) -> String {
    let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !text.isEmpty, Decimal(string: text) != nil else { return text.isEmpty ? "--" : text }
    guard text.contains(".") else { return text }
    var trimmed = text
    while trimmed.last == "0" { trimmed.removeLast() }
    if trimmed.last == "." { trimmed.removeLast() }
    return trimmed.isEmpty ? "0" : trimmed
}

public func washPrimaryTradeItem(goodsId: String, skuId: String, quantity: String) -> [String: String] {
    [
        "goodsId": goodsId,
        "skuId": skuId,
        "amount": quantity,
        "num": quantity,
        "soldType": "1",
    ]
}

public func enabledWashTier(_ sku: WashSku, minutes: Int) -> WashTimeTier? {
    sku.timeTiers.first { $0.minutes == minutes && $0.enabled }
}

public func washPaidMessage(categoryCode: String?, portName: String?, minutes: Int?) -> String {
    guard let minutes else { return "支付成功，请按洗衣机面板提示开始洗衣" }
    let kind = washCategoryKind(categoryCode)
    let label = kind == "设备" ? "设备" : kind
    let trimmed = portName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let port = trimmed.isEmpty ? "" : "，请使用\(trimmed)"
    return "支付成功。\(label)会在到账后自动启动\(port)，约 \(minutes) 分钟"
}

private func washExtAttrScanAvailable(_ extAttr: String?) -> Bool? {
    guard let extAttr, !extAttr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          let data = extAttr.data(using: .utf8),
          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return washFlexBoolOrNil(root["scanAvailable"])
}

private func washFlexInt(_ value: Any?) -> Int? {
    switch value {
    case let number as Int: return number
    case let number as NSNumber: return number.intValue
    case let text as String: return Int(text.trimmingCharacters(in: .whitespacesAndNewlines))
    default: return nil
    }
}

private func washFlexText(_ value: Any?) -> String? {
    switch value {
    case let text as String:
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    case let number as NSNumber:
        return number.stringValue
    default:
        return nil
    }
}

private func washFlexBoolOrNil(_ value: Any?) -> Bool? {
    switch value {
    case nil, is NSNull: return nil
    case let flag as Bool: return flag
    case let number as NSNumber: return number.intValue != 0
    case let text as String:
        let normalized = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if ["1", "true", "yes"].contains(normalized) { return true }
        if ["0", "false", "no"].contains(normalized) { return false }
        return nil
    default: return nil
    }
}

private func washFlexEnabled(_ value: Any?) -> Bool {
    washFlexBoolOrNil(value) != false
}

/// 只有手输入口把纯数字当作设备编号；扫码得到的数字仍是 NQT。
public enum WashDeviceInput: Equatable, Sendable {
    case device(Int)
    case scan(String)

    public static func parse(_ raw: String, manual: Bool) -> WashDeviceInput? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if manual, text.utf8.allSatisfy({ (48...57).contains($0) }) {
            guard let id = Int32(text), id > 0 else { return nil }
            return .device(Int(id))
        }
        let fields = text.split(omittingEmptySubsequences: false, whereSeparator: { "?&#".contains($0) })
        let values = fields.filter { $0.prefix(4).lowercased() == "nqt=" }
        let token: String
        if let value = values.first {
            guard values.count == 1, let decoded = String(value.dropFirst(4)).removingPercentEncoding else { return nil }
            token = decoded
        } else {
            guard !text.contains("://"), !text.contains("?"), !text.contains("#") else { return nil }
            token = text
        }
        guard !token.isEmpty, !token.contains("\u{FFFD}"),
              token.rangeOfCharacter(from: .whitespacesAndNewlines.union(.controlCharacters)) == nil else { return nil }
        return .scan(token)
    }
}

public extension WashSku {
    var supportsWashAddons: Bool {
        let mode = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return attach != 0 || (!mode.isEmpty && !mode.contains("桶自洁") && !mode.contains("单脱水"))
    }
}
