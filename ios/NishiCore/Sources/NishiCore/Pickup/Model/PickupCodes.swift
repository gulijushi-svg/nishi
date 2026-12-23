import Foundation

/// 这里只验证单件包裹的取件码，不对各平台的动态身份码做格式转换。
public enum PickupCodes {
    private static let formatRegex = try! NSRegularExpression(pattern: "^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$")
    private static let maskedRegex = try! NSRegularExpression(pattern: "[Xx]{2,}")

    public static func usable(_ code: String?) -> Bool {
        NishiRollout.execute(
            .pickup,
            native: { usableNative(code) },
            generated: { NishiPickup.usablePickupCode(code) }
        )
    }

    internal static func usableNative(_ code: String?) -> Bool {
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
        NishiRollout.execute(
            .pickup,
            native: { matchNative(result, no: no, platform: platform) },
            generated: {
                let genInput = result.map {
                    NishiPickup.PickupCode(
                        expressId: $0.expressId,
                        platform: toGeneratedPlatform($0.platform),
                        code: $0.code,
                        qrContent: $0.qrContent
                    )
                }
                return NishiPickup.matchPickupCode(genInput, no, toGeneratedPlatform(platform)).map {
                    PickupCode(
                        expressId: $0.expressId,
                        platform: fromGeneratedPlatform($0.platform),
                        code: $0.code,
                        qrContent: $0.qrContent
                    )
                }
            }
        )
    }

    internal static func matchNative(_ result: PickupCode?, no: String, platform: PickupPlatform) -> PickupCode? {
        guard let result else { return nil }
        guard result.platform == platform,
              result.expressId.caseInsensitiveCompare(no) == .orderedSame,
              usableNative(result.code),
              result.code.caseInsensitiveCompare(no) != .orderedSame else {
            return nil
        }
        return result
    }

    internal static func toGeneratedPlatform(_ platform: PickupPlatform) -> NishiPickup.Platform {
        switch platform {
        case .pdd: return .pdd
        case .taobao: return .taobao
        case .sf: return .sf
        }
    }

    internal static func fromGeneratedPlatform(_ platform: NishiPickup.Platform) -> PickupPlatform {
        switch platform {
        case .pdd: return .pdd
        case .taobao: return .taobao
        case .sf: return .sf
        }
    }

    internal static func fromGeneratedCodeType(_ type: NishiPickup.CodeType) -> CodeType {
        switch type {
        case .qr: return .qr
        case .barcode: return .barcode
        case .imageUrl: return .imageUrl
        }
    }

    internal static func fromGeneratedStatus(_ status: NishiPickup.ExpressStatus) -> ExpressStatus {
        switch status {
        case .waitPickup: return .waitPickup
        case .inTransit: return .inTransit
        case .picked: return .picked
        case .timeout: return .timeout
        case .unknown: return .unknown
        }
    }
}
