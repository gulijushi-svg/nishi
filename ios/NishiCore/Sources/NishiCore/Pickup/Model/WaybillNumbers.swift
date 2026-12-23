import Foundation

/// 只取完整单号，不能把手机号、整段短信或被截断的长串发给查询接口。
public enum WaybillNumbers {
    private static let prefixedRegex = try! NSRegularExpression(
        pattern: "(?<![A-Z0-9*＊])(?:SF|YT|JT|JD|ZTO|STO|YD|EMS|DB|KK|DPK|TT|YUNDA|JDVA|JDV|JDX|77|78)[A-Z0-9]{8,18}(?![A-Z0-9*＊])"
    )
    private static let labelledRegex = try! NSRegularExpression(
        pattern: "(?:运单号|快递单号|物流单号|单号)\\s*[:：]?\\s*([A-Z0-9]{6,24})(?![A-Z0-9*＊])"
    )
    private static let genericRegex = try! NSRegularExpression(
        pattern: "(?<![A-Z0-9*＊])[A-Z0-9]{10,20}(?![A-Z0-9*＊])"
    )
    private static let manualRegex = try! NSRegularExpression(pattern: "^[A-Z0-9]{6,24}$")
    private static let phoneRegex = try! NSRegularExpression(pattern: "^(?:86)?1[3-9][0-9]{9}$")
    private static let sfRegex = try! NSRegularExpression(pattern: "^SF[0-9]{12,15}$")

    private static func valid(_ value: String) -> Bool {
        let digitCount = value.unicodeScalars.reduce(into: 0) { count, scalar in
            if scalar.value >= 48 && scalar.value <= 57 { count += 1 }
        }
        guard digitCount >= 6 else { return false }
        let ns = value as NSString
        return phoneRegex.firstMatch(in: value, range: NSRange(location: 0, length: ns.length)) == nil
    }

    /// 已拆出的单号必须完整，不能从带星号的脱敏单号中截出局部查询。
    public static func isComplete(_ value: String) -> Bool {
        NishiRollout.execute(
            .pickup,
            native: { isCompleteNative(value) },
            generated: { NishiPickup.isCompleteWaybill(value) }
        )
    }

    internal static func isCompleteNative(_ value: String) -> Bool {
        let upper = value.uppercased()
        let ns = upper as NSString
        return manualRegex.firstMatch(in: upper, range: NSRange(location: 0, length: ns.length)) != nil && valid(upper)
    }

    public static func extract(_ raw: String) -> String {
        NishiRollout.execute(
            .pickup,
            native: { extractNative(raw) },
            generated: { NishiPickup.extractWaybill(raw) }
        )
    }

    private static func extractNative(_ raw: String) -> String {
        let upper = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if let fromMessage = extractFromMessageNative(upper) {
            return fromMessage
        }
        if isCompleteNative(upper) {
            return upper
        }
        let ns = upper as NSString
        let matches = genericRegex.matches(in: upper, range: NSRange(location: 0, length: ns.length))
        for match in matches {
            let value = ns.substring(with: match.range)
            if valid(value) { return value }
        }
        return ""
    }

    public static func extractFromMessage(_ text: String) -> String? {
        NishiRollout.execute(
            .pickup,
            native: { extractFromMessageNative(text) },
            generated: { NishiPickup.extractWaybillFromMessage(text) }
        )
    }

    internal static func extractFromMessageNative(_ text: String) -> String? {
        let upper = text.uppercased()
        let ns = upper as NSString
        let range = NSRange(location: 0, length: ns.length)

        for match in labelledRegex.matches(in: upper, range: range) where match.numberOfRanges > 1 {
            let capturedRange = match.range(at: 1)
            guard capturedRange.location != NSNotFound else { continue }
            let candidate = ns.substring(with: capturedRange)
            if valid(candidate) { return candidate }
        }
        for match in prefixedRegex.matches(in: upper, range: range) {
            let candidate = ns.substring(with: match.range)
            if valid(candidate) { return candidate }
        }
        return nil
    }

    public static func isSf(_ no: String) -> Bool {
        NishiRollout.execute(
            .pickup,
            native: { isSfNative(no) },
            generated: { NishiPickup.isSfWaybill(no) }
        )
    }

    private static func isSfNative(_ no: String) -> Bool {
        let ns = no as NSString
        return sfRegex.firstMatch(in: no, range: NSRange(location: 0, length: ns.length)) != nil
    }
}
