import Foundation

/// 短信/粘贴通知识别出的一条取件信息（与 Android SmsCodeExtractor.SmsPickup 1:1 对齐）
public struct SmsPickup: Codable, Sendable, Equatable, Hashable, Identifiable {
    /// 去重键：code|station|日期天
    public let id: String
    /// 取件码
    public let code: String
    /// 快递公司（可空串，UI 展示"未知快递"）
    public let carrier: String
    /// 站点/驿站
    public let station: String
    /// 仅保留明确标注或带快递前缀的运单号，不保存短信原文
    public let trackingNo: String?
    /// 短信/粘贴时间戳（毫秒）
    public let receivedAt: Int64

    public init(
        id: String,
        code: String,
        carrier: String,
        station: String,
        trackingNo: String?,
        receivedAt: Int64
    ) {
        self.id = id
        self.code = code
        self.carrier = carrier
        self.station = station
        self.trackingNo = trackingNo
        self.receivedAt = receivedAt
    }

    public func updating(
        id: String? = nil,
        code: String? = nil,
        carrier: String? = nil,
        station: String? = nil,
        trackingNo: String?? = nil,
        receivedAt: Int64? = nil
    ) -> SmsPickup {
        SmsPickup(
            id: id ?? self.id,
            code: code ?? self.code,
            carrier: carrier ?? self.carrier,
            station: station ?? self.station,
            trackingNo: trackingNo ?? self.trackingNo,
            receivedAt: receivedAt ?? self.receivedAt
        )
    }
}

/// 短信/通知取件码本地提取器（与 Android SmsCodeExtractor 规则 1:1 对齐，供 iOS「粘贴取件通知」流程使用）。
/// 不保存短信原文，仅提取并保留结构化字段。
public enum SmsCodeExtractor {
    public static let retentionMs: Int64 = 7 * 86_400_000
    public static let maxItems = 100
    public static let encPrefix = "enc:v1:"

    /// 有序快递公司关键词表（保持与 Android linkedMapOf 相同的优先匹配顺序）
    private static let carriers: [(keyword: String, name: String)] = [
        ("顺丰", "顺丰速运"),
        ("圆通", "圆通速递"),
        ("中通", "中通快递"),
        ("申通", "申通快递"),
        ("韵达", "韵达快递"),
        ("百世", "百世快递"),
        ("极兔", "极兔速递"),
        ("邮政", "中国邮政"),
        ("EMS", "EMS"),
        ("京东", "京东物流"),
        ("菜鸟", "菜鸟驿站"),
        ("丰巢", "丰巢"),
        ("德邦", "德邦快递"),
        ("宅急送", "宅急送"),
    ]

    private static let guidedRegex = try! NSRegularExpression(
        pattern: #"(?:取件码|提货码|凭码|出货码|取货码|取件密码)[\s:：为是【（(「“#]{0,6}([0-9A-Za-z][0-9A-Za-z-]{2,11})(?![0-9A-Za-z*＊-])"#
    )
    private static let byCodeRegex = try! NSRegularExpression(
        pattern: #"凭\s*([0-9A-Za-z][0-9A-Za-z-]{2,11})\s*(?:取件|提货|取货)"#
    )
    private static let segmentedRegex = try! NSRegularExpression(
        pattern: #"(?<![A-Za-z0-9*＊-])(\d{1,3}-\d{1,3}-\d{2,6}|[A-Za-z]-?\d{1,3}-\d{2,6}|[A-Za-z]\d{1,2}-\d{1,3}-\d{2,6})(?![A-Za-z0-9*＊-])"#
    )
    private static let namedStationRegex = try! NSRegularExpression(
        pattern: #"菜鸟驿站|快递驿站|妈妈驿站|丰巢智能柜|多多驿站"#
    )
    private static let stationNameRegex = try! NSRegularExpression(
        pattern: #"(?:[\u4e00-\u9fa5]{2,12}(?:驿站|快递点|代收点|便利店|智能柜))"#
    )
    public static let verificationRegex = try! NSRegularExpression(
        pattern: #"验证码|校验码|验证如下|动态码|登录码|安全码|动态密码|一次性密码|OTP"#,
        options: [.caseInsensitive]
    )
    private static let calendarDateRegex = try! NSRegularExpression(
        pattern: #"^(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12][0-9]|3[01])-(?:19|20)[0-9]{2}$"#
    )

    public static func containsVerificationCode(_ text: String) -> Bool {
        NishiRollout.execute(
            .pickup,
            native: { containsVerificationCodeNative(text) },
            generated: { NishiPickup.containsVerificationCode(text) }
        )
    }

    internal static func containsVerificationCodeNative(_ text: String) -> Bool {
        let ns = text as NSString
        return verificationRegex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) != nil
    }

    /// 跨进程稳定的字符串哈希（与 Java/Kotlin String.hashCode() 算法一致）
    public static func stableHashCode(_ value: String) -> Int32 {
        var h: Int32 = 0
        for unit in value.utf16 {
            h = h &* 31 &+ Int32(unit)
        }
        return h
    }

    public static func deletedKey(for item: SmsPickup) -> String {
        "\(item.receivedAt):v2:\(stableHashCode(item.code)):\(stableHashCode(normalizedId(item.id)))"
    }

    private static func normalStation(_ name: String) -> String {
        firstMatch(in: name, regex: namedStationRegex) ?? name
    }

    public static func normalizedId(_ id: String) -> String {
        let parts = id.split(separator: "|", maxSplits: 2, omittingEmptySubsequences: false)
        guard parts.count == 3 else { return id }
        return "\(parts[0])|\(normalStation(String(parts[1])))|\(parts[2])"
    }

    public static func makeId(code: String, station: String, date: Int64) -> String {
        "\(code)|\(station)|\(date / 86_400_000)"
    }

    /// 从短信/剪贴板粘贴文本提取单条取件信息。
    public static func extract(body: String, date: Int64 = PickupClock.nowMs()) -> SmsPickup? {
        NishiRollout.execute(
            .pickup,
            native: { extractNative(body: body, date: date) },
            generated: { fromGeneratedSms(NishiPickup.extractPickupMessage(body, date)) }
        )
    }

    private static func extractNative(body: String, date: Int64) -> SmsPickup? {
        if body.count > 500 || containsVerificationCodeNative(body) {
            return nil
        }
        let text = body
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "－", with: "-")
            .replacingOccurrences(of: "—", with: "-")
            .replacingOccurrences(of: "–", with: "-")

        let carrier = carriers.first(where: { text.contains($0.keyword) })?.name ?? ""
        let station = firstMatch(in: text, regex: namedStationRegex)
            ?? firstMatch(in: text, regex: stationNameRegex)
            ?? ""

        let code: String?
        if let guided = firstGroup(in: text, regex: guidedRegex, group: 1) {
            code = guided
        } else if let byCode = firstGroup(in: text, regex: byCodeRegex, group: 1) {
            code = byCode
        } else if !carrier.isEmpty || !station.isEmpty || text.contains("快递") || text.contains("包裹") {
            code = allMatches(in: text, regex: segmentedRegex).first(where: { !isCalendarDate($0) })
        } else {
            code = nil
        }

        guard let code, PickupCodes.usableNative(code) else {
            return nil
        }
        let number = WaybillNumbers.extractFromMessageNative(text)
        if let number, code.caseInsensitiveCompare(number) == .orderedSame {
            return nil
        }
        return SmsPickup(
            id: makeId(code: code, station: station, date: date),
            code: code,
            carrier: carrier,
            station: station,
            trackingNo: number,
            receivedAt: date
        )
    }

    /// 解析通知栏推送文案（与 Android 保持一致，对菜鸟/多多/丰巢包名补全默认站点名）。
    public static func extractFromNotification(
        packageName: String,
        title: String,
        text: String,
        whenMs: Int64
    ) -> SmsPickup? {
        NishiRollout.execute(
            .pickup,
            native: {
                extractFromNotificationNative(
                    packageName: packageName,
                    title: title,
                    text: text,
                    whenMs: whenMs
                )
            },
            generated: {
                fromGeneratedSms(NishiPickup.extractPickupNotification(packageName, title, text, whenMs))
            }
        )
    }

    private static func extractFromNotificationNative(
        packageName: String,
        title: String,
        text: String,
        whenMs: Int64
    ) -> SmsPickup? {
        let combined = [title, text]
            .filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            .joined(separator: " ")
        guard !combined.isEmpty, let parsed = extractNative(body: combined, date: whenMs) else {
            return nil
        }
        let defaultStation: String
        switch packageName {
        case "com.cainiao.wireless", "com.taobao.taobao":
            defaultStation = "菜鸟驿站"
        case "com.xunmeng.pinduoduo":
            defaultStation = "多多驿站"
        case "com.fcbox.hivebox":
            defaultStation = "丰巢"
        default:
            defaultStation = ""
        }
        let station = parsed.station.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? defaultStation
            : parsed.station
        let carrier = parsed.carrier.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? defaultStation
            : parsed.carrier
        return parsed.updating(
            id: makeId(code: parsed.code, station: station, date: whenMs),
            carrier: carrier,
            station: station
        )
    }

    /// 过滤过期、已删除记录，规范化站名与 ID，按时间倒序稳定去重并限制最多 100 条。
    public static func retained(
        items: [SmsPickup],
        now: Int64,
        deleted: Set<String> = []
    ) -> [SmsPickup] {
        var legacyTimes = Set<String>()
        var events = Set<String>()
        var removedIds = Set<String>()
        for entry in deleted {
            if entry.contains(":v2:") {
                if let lastColon = entry.lastIndex(of: ":") {
                    events.insert(String(entry[..<lastColon]))
                    removedIds.insert(String(entry[entry.index(after: lastColon)...]))
                }
            } else {
                let ts = entry.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? entry
                legacyTimes.insert(ts)
            }
        }

        let cutoff = now &- retentionMs
        let filtered: [(Int, SmsPickup)] = items.enumerated().compactMap { index, item in
            guard item.receivedAt >= cutoff && item.receivedAt <= now else { return nil }
            let normalized = item.updating(
                id: normalizedId(item.id),
                station: normalStation(item.station)
            )
            let dKey = deletedKey(for: normalized)
            let dEvent: String
            if let lastColon = dKey.lastIndex(of: ":") {
                dEvent = String(dKey[..<lastColon])
            } else {
                dEvent = dKey
            }
            if legacyTimes.contains(String(normalized.receivedAt)) ||
                events.contains(dEvent) ||
                removedIds.contains(String(stableHashCode(normalized.id))) {
                return nil
            }
            return (index, normalized)
        }

        let sorted = filtered.sorted { lhs, rhs in
            if lhs.1.receivedAt != rhs.1.receivedAt {
                return lhs.1.receivedAt > rhs.1.receivedAt
            }
            return lhs.0 < rhs.0
        }

        var seen = Set<String>()
        var result: [SmsPickup] = []
        result.reserveCapacity(min(sorted.count, maxItems))
        for (_, item) in sorted {
            if seen.insert(item.id).inserted {
                result.append(item)
                if result.count >= maxItems { break }
            }
        }
        return result
    }

    /// 仅在用户主动粘贴并确认后移除对应删除标记，保留其他条目的删除标记。
    public static func afterExplicitAdd(deleted: Set<String>, item: SmsPickup) -> Set<String> {
        let key = deletedKey(for: item)
        let idHash: String
        let eventKey: String
        if let lastColon = key.lastIndex(of: ":") {
            eventKey = String(key[..<lastColon])
            idHash = String(key[key.index(after: lastColon)...])
        } else {
            eventKey = key
            idHash = ""
        }
        let legacyMarker = "\(item.receivedAt):\(stableHashCode(item.id))"
        return Set(deleted.filter { entry in
            if entry.contains(":v2:") {
                if let lastColon = entry.lastIndex(of: ":") {
                    let entryEvent = String(entry[..<lastColon])
                    let entryIdHash = String(entry[entry.index(after: lastColon)...])
                    return !(entryIdHash == idHash || entryEvent == eventKey)
                }
                return true
            } else {
                return entry != legacyMarker
            }
        })
    }

    /// 序列化为与 Android 兼容的紧凑格式（不含任何原始短信正文）。
    public static func serialize(_ items: [SmsPickup]) -> String {
        items.map { item in
            [
                item.id,
                item.code,
                item.carrier,
                item.station,
                "no:\(item.trackingNo ?? "")",
                String(item.receivedAt),
            ].joined(separator: "\u{0002}")
        }.joined(separator: "\u{0001}")
    }

    public static func parseItems(_ raw: String?) -> [SmsPickup] {
        guard let raw, !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return []
        }
        return raw.split(separator: "\u{0001}", omittingEmptySubsequences: true).compactMap { record in
            let fields = record.split(separator: "\u{0002}", omittingEmptySubsequences: false).map(String.init)
            guard fields.count >= 6, let receivedAt = Int64(fields[5]) else { return nil }
            let tracking: String?
            if fields[4].hasPrefix("no:") {
                let rawNo = String(fields[4].dropFirst(3))
                tracking = rawNo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : rawNo
            } else {
                tracking = WaybillNumbers.extractFromMessage(fields[4])
            }
            return SmsPickup(
                id: fields[0],
                code: fields[1],
                carrier: fields[2],
                station: fields[3],
                trackingNo: tracking,
                receivedAt: receivedAt
            )
        }
    }

    public static func encodeStoredItems(_ raw: String, encrypt: (String) throws -> String) -> String {
        if let encrypted = try? encrypt(raw) {
            return "\(encPrefix)\(encrypted)"
        }
        return raw
    }

    public static func decodeStoredItems(
        _ stored: String,
        decrypt: (String) throws -> String
    ) -> (raw: String?, needsRewrite: Bool) {
        if stored.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return (nil, false)
        }
        if stored.hasPrefix(encPrefix) {
            let cipher = String(stored.dropFirst(encPrefix.count))
            if let decrypted = try? decrypt(cipher) {
                return (decrypted, false)
            }
            return (nil, true)
        }
        // 明文旧记录在下次读取时自动加密迁移
        return (stored, true)
    }

    private static func fromGeneratedSms(_ item: NishiPickup.SmsPickup?) -> SmsPickup? {
        guard let item else { return nil }
        return SmsPickup(
            id: item.id,
            code: item.code,
            carrier: item.carrier,
            station: item.station,
            trackingNo: item.trackingNo,
            receivedAt: item.receivedAt
        )
    }

    // MARK: - Regex helpers

    private static func isCalendarDate(_ value: String) -> Bool {
        let ns = value as NSString
        return calendarDateRegex.firstMatch(in: value, range: NSRange(location: 0, length: ns.length)) != nil
    }

    private static func firstMatch(in text: String, regex: NSRegularExpression) -> String? {
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else {
            return nil
        }
        return ns.substring(with: match.range)
    }

    private static func firstGroup(in text: String, regex: NSRegularExpression, group: Int) -> String? {
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              match.numberOfRanges > group else {
            return nil
        }
        let range = match.range(at: group)
        guard range.location != NSNotFound else { return nil }
        return ns.substring(with: range)
    }

    private static func allMatches(in text: String, regex: NSRegularExpression) -> [String] {
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).map {
            ns.substring(with: $0.range)
        }
    }
}
