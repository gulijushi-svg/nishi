import Foundation

/// 这里只验证单件包裹的取件码，不对各平台的动态身份码做格式转换。
public enum PickupCodes {
    private static let formatRegex = try! NSRegularExpression(pattern: "^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$")
    private static let maskedRegex = try! NSRegularExpression(pattern: "[Xx]{2,}")

    public static func usable(_ code: String?) -> Bool {
        guard let code else { return false }
        let length = code.count
        guard (3...16).contains(length) else { return false }
        guard code.unicodeScalars.contains(where: { $0.value >= 48 && $0.value <= 57 }) else { return false }
        let ns = code as NSString
        let range = NSRange(location: 0, length: ns.length)
        guard formatRegex.firstMatch(in: code, range: range) != nil else { return false }
        guard maskedRegex.firstMatch(in: code, range: range) == nil else { return false }
        let allDigits = code.unicodeScalars.allSatisfy { $0.value >= 48 && $0.value <= 57 }
        if allDigits && length > 8 { return false }
        return true
    }

    public static func match(_ result: PickupCode?, no: String, platform: PickupPlatform) -> PickupCode? {
        guard let result else { return nil }
        guard result.platform == platform,
              result.expressId.caseInsensitiveCompare(no) == .orderedSame,
              usable(result.code),
              result.code.caseInsensitiveCompare(no) != .orderedSame else {
            return nil
        }
        return result
    }
}
