import Foundation

/// 菜鸟出库码和淘宝身份码使用同一淘宝账号，两个码不可混用。
public protocol CainiaoOutboundProvider: Sendable {
    func fetchCainiaoOutbound(cred: PickupCredential) async throws -> IdentityCode
}

/// 淘宝身份码与菜鸟出库码响应校验与解析器（与 Android CainiaoIdentity 1:1 对齐）。
public enum CainiaoIdentity {
    private static let validBarcodeRegex = try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{6,80}$")
    private static let issuedStationCodeRegex = try! NSRegularExpression(pattern: "^[A-Z]{2}[A-Za-z0-9]{8,62}$")

    private static func objectOf(_ value: PickupJSON?) -> [String: PickupJSON]? {
        guard let value else { return nil }
        switch value {
        case .object(let dict):
            return dict
        case .string(let text):
            guard text.count <= 32_768 else { return nil }
            return try? PickupJSON.parseObject(text)
        default:
            return nil
        }
    }

    private static func requires(_ obj: [String: PickupJSON], _ name: String) -> Bool {
        guard let raw = obj.optStr(name)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() else {
            return false
        }
        return raw == "true" || raw == "1"
    }

    private static func denies(_ obj: [String: PickupJSON], _ name: String) -> Bool {
        guard let raw = obj.optStr(name)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() else {
            return false
        }
        return raw == "false" || raw == "0"
    }

    private static func invalid() throws -> Never {
        throw PlatformError.parseFailed(platform: .taobao, detail: "平台未返回可用的取件身份码")
    }

    public static func missingProfile(_ value: String) -> Bool {
        value.localizedCaseInsensitiveContains("waybill-5026") || value.contains("手淘用户不存在")
    }

    // Only explicit signals are actionable. A missing payload alone does not mean an unbound account.
    private static func requireAuthorized(_ records: [[String: PickupJSON]]) throws {
        if records.contains(where: { requires($0, "needLogin") }) {
            throw PlatformError.needRelogin(platform: .taobao)
        }
        let requirement: StationRequirement?
        if records.contains(where: { requires($0, "needBindPhone") }) {
            requirement = .mobile
        } else if records.contains(where: { requires($0, "needVerify") }) {
            requirement = .verification
        } else if records.contains(where: { row in
            ["errorCode", "code", "errorMsg", "errorMessage", "message"].contains { key in
                missingProfile(row.optStr(key) ?? "")
            }
        }) {
            requirement = .profile
        } else if records.contains(where: { requires($0, "needAuth") }) {
            requirement = .authorization
        } else {
            requirement = nil
        }
        if let requirement {
            throw PlatformError.needActivate(platform: .taobao, detail: "请在官方页面确认", requirement: requirement)
        }
        if records.contains(where: { denies($0, "success") || denies($0, "isSuccess") }) {
            try invalid()
        }
    }

    /// Shared business status for the read-only login probe and parcel responses.
    public static func checkAccess(_ response: [String: PickupJSON]) throws {
        let outer = objectOf(response["data"])
        let data = objectOf(outer?["data"])
        let model = objectOf((data ?? outer)?["model"])
        let records = [response, outer, data, model].compactMap { $0 }
        try requireAuthorized(records)
    }

    /// 淘宝二维码来自 `data.data`，不能将菜鸟出库码、手机号或别的字段作为替代。
    public static func parseTaobao(_ response: [String: PickupJSON], requestedAt: Int64) throws -> IdentityCode {
        let outer = objectOf(response["data"])
        let data = objectOf(outer?["data"])
        let model = objectOf(data?["model"])
        try requireAuthorized([response, outer, data, model].compactMap { $0 })

        guard let value = data?["identityCode"]?.exactStringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              (6...512).contains(value.count),
              value.unicodeScalars.allSatisfy({ $0.value >= 33 && $0.value <= 126 && $0.value != 42 }) else {
            try invalid()
        }
        // 该入口无有效期字段，沿用淘宝页的 180 秒刷新周期，从发起请求时计算。
        guard requestedAt >= 0 && requestedAt <= Int64.max - 180_000 else {
            try invalid()
        }
        return IdentityCode(platform: .taobao, type: .qr, content: value, expireAt: requestedAt + 180_000)
    }

    /// 只使用明确的出库码和有效期。手机号、通用 code、认证状态都不能当作码值。
    public static func parse(_ response: [String: PickupJSON], requestedAt: Int64) throws -> IdentityCode {
        let outer = objectOf(response["data"])
        let data = objectOf(outer?["data"]) ?? outer
        let model = objectOf(data?["model"])
        try requireAuthorized([response, outer, data, model].compactMap { $0 })
        guard let model else { try invalid() }

        // A separate web channel can show an issued barcode even when none of these
        // status flags is set. They are not an explicit needVerify. Keep all access checks
        // above, reject a conflicting / unrecognised code, and never guess its lifetime.
        let uncertain = ["certificated", "weakCertificated", "xnCertificated"].allSatisfy { denies(model, $0) }
        let code = model["identityCode"]?.exactStringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let seconds: Int64? = model.optStr("expireTime").flatMap(Int64.init).flatMap {
            (1...86_400).contains($0) ? $0 : nil
        }

        if uncertain && (seconds == nil || !matches(code, regex: issuedStationCodeRegex)) {
            throw PlatformError.needActivate(
                platform: .taobao,
                detail: "请以菜鸟官方网页为准",
                requirement: .checkWeb
            )
        }
        guard let validSeconds = seconds,
              matches(code, regex: validBarcodeRegex),
              code.unicodeScalars.contains(where: { $0.value >= 48 && $0.value <= 57 }) else {
            try invalid()
        }
        let lifetime = validSeconds * 1_000
        guard requestedAt >= 0 && requestedAt <= Int64.max - lifetime else {
            try invalid()
        }
        return IdentityCode(platform: .taobao, type: .barcode, content: code, expireAt: requestedAt + lifetime)
    }

    private static func matches(_ text: String, regex: NSRegularExpression) -> Bool {
        let ns = text as NSString
        return regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) != nil
    }
}
