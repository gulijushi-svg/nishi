import Foundation

// MARK: - Electricity Parser

public enum ElectricityParser {
    public static func parse(_ raw: String, fetchedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> ElectricityParseResult {
        NishiRollout.execute(
            .electricity,
            native: { parseNative(raw, fetchedAt: fetchedAt) },
            generated: { fromGenerated(NishiElectricity.parse(raw, fetchedAt)) }
        )
    }

    public static func parse(jsonObject: [String: Any], fetchedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> ElectricityParseResult {
        NishiRollout.execute(
            .electricity,
            native: { parseRoot(jsonObject, fetchedAt: fetchedAt) },
            generated: {
                guard JSONSerialization.isValidJSONObject(jsonObject),
                      let data = try? JSONSerialization.data(withJSONObject: jsonObject),
                      let raw = String(data: data, encoding: .utf8) else {
                    return parseRoot(jsonObject, fetchedAt: fetchedAt)
                }
                return fromGenerated(NishiElectricity.parse(raw, fetchedAt))
            }
        )
    }

    private static func parseNative(_ raw: String, fetchedAt: Int64) -> ElectricityParseResult {
        guard let doc = decodeDocument(raw) else { return .malformed }
        return parseRoot(doc, fetchedAt: fetchedAt)
    }

    private static func fromGenerated(_ result: NishiElectricity.ElectricityParseResult) -> ElectricityParseResult {
        switch result {
        case .success(let snapshot):
            return .success(
                ElectricitySnapshot(
                    rooms: snapshot.rooms.map {
                        ElectricityRoom(
                            roomName: $0.roomName,
                            usedKwh: $0.usedKwh,
                            remainingKwh: $0.remainingKwh,
                            isPoweredOn: $0.isPoweredOn,
                            roomVerify: $0.roomVerify
                        )
                    },
                    fetchedAt: snapshot.fetchedAt
                )
            )
        case .notBound: return .notBound
        case .roomNotFound: return .roomNotFound
        case .malformed: return .malformed
        case .unrecognized: return .unrecognized
        }
    }

    private static func parseRoot(_ root: Any, fetchedAt: Int64) -> ElectricityParseResult {
        var current: Any = root
        var outerMessage = ""
        for _ in 0..<3 {
            guard let dict = current as? [String: Any] else { return .unrecognized }
            let msg = firstText(dict, keys: ["message_", "message", "msg"])
            if !msg.isEmpty { outerMessage = msg }
            guard let body = dict["body"] else {
                return parsePayload(dict, fetchedAt: fetchedAt, message: outerMessage)
            }
            if let bodyDict = body as? [String: Any] {
                current = bodyDict
            } else if let bodyStr = body as? String {
                if bodyStr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && isRoomNotFound(outerMessage) {
                    return .roomNotFound
                }
                guard let decoded = decodeDocument(bodyStr) else { return .malformed }
                current = decoded
            } else {
                return unrecognizedOrNotFound(outerMessage)
            }
        }
        return .unrecognized
    }

    private static func parsePayload(_ payload: [String: Any], fetchedAt: Int64, message: String) -> ElectricityParseResult {
        if let listAny = payload["roomlist"] {
            guard let list = listAny as? [Any] else { return unrecognizedOrNotFound(message) }
            if list.isEmpty { return .notBound }
            var rooms: [ElectricityRoom] = []
            for item in list {
                guard let roomDict = item as? [String: Any],
                      let room = parseRoom(roomDict) else {
                    return unrecognizedOrNotFound(message)
                }
                rooms.append(room)
            }
            return .success(ElectricitySnapshot(rooms: rooms, fetchedAt: fetchedAt))
        }
        if text(payload, "existflag") == "0" && payload["detaillist"] == nil && payload["modlist"] == nil {
            return .notBound
        }
        guard let room = parseRoom(payload) else { return unrecognizedOrNotFound(message) }
        return .success(ElectricitySnapshot(rooms: [room], fetchedAt: fetchedAt))
    }

    private static func parseRoom(_ room: [String: Any]) -> ElectricityRoom? {
        let name = text(room, "roomfullname").isEmpty ? text(room, "roomnum") : text(room, "roomfullname")
        if name.isEmpty { return nil }
        if let detail = selectElectricMeter(room["detaillist"] as? [Any]) {
            let used: Double
            if detail["use"] != nil {
                guard let u = number(detail, "use") else { return nil }
                used = u
            } else {
                used = number(detail, "todayuse") ?? 0.0
            }
            guard let remaining = number(detail, "odd") else { return nil }
            return ElectricityRoom(
                roomName: name,
                usedKwh: used,
                remainingKwh: remaining,
                isPoweredOn: isStatusPoweredOn(detail["status"]),
                roomVerify: text(room, "roomverify")
            )
        }
        if let mod = selectElectricMeter((room["modlist"] as? [Any]) ?? (room["modList"] as? [Any])) {
            let used: Double
            if mod["use"] != nil {
                guard let u = number(mod, "use") else { return nil }
                used = u
            } else {
                used = number(mod, "todayuse") ?? number(mod, "todayUse") ?? 0.0
            }
            guard let remaining = number(mod, "odd") ?? number(mod, "remaining") else { return nil }
            return ElectricityRoom(
                roomName: name,
                usedKwh: used,
                remainingKwh: remaining,
                isPoweredOn: isStatusPoweredOn(mod["status"]),
                roomVerify: text(room, "roomverify")
            )
        }
        return nil
    }

    private static func selectElectricMeter(_ array: [Any]?) -> [String: Any]? {
        guard let array, !array.isEmpty else { return nil }
        let items = array.compactMap { $0 as? [String: Any] }
        if items.isEmpty { return nil }
        return items.first { item in
            let bt = text(item, "businesstype").isEmpty ? text(item, "businessType") : text(item, "businesstype")
            let dev = text(item, "devicename").isEmpty ? text(item, "deviceName") : text(item, "devicename")
            return bt == "0" && !dev.contains("空调")
        } ?? items.first { item in
            let bt = text(item, "businesstype").isEmpty ? text(item, "businessType") : text(item, "businesstype")
            let acc = text(item, "accode").isEmpty ? text(item, "ecardacccode") : text(item, "accode")
            return bt == "0" || acc.hasPrefix("51101") || acc.hasPrefix("51102")
        } ?? items.first
    }

    private static func isStatusPoweredOn(_ status: Any?) -> Bool {
        if let num = status as? NSNumber { return num.doubleValue == 1.0 }
        if let str = status as? String { return str.trimmingCharacters(in: .whitespacesAndNewlines) == "1" }
        return false
    }

    private static func decodeDocument(_ raw: String) -> Any? {
        var currentText = raw
        for _ in 0..<4 {
            guard let data = currentText.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else {
                return nil
            }
            if let str = obj as? String {
                currentText = str
            } else {
                return obj
            }
        }
        return nil
    }

    private static func unrecognizedOrNotFound(_ message: String) -> ElectricityParseResult {
        isRoomNotFound(message) ? .roomNotFound : .unrecognized
    }

    private static func isRoomNotFound(_ message: String) -> Bool {
        let pattern = "(?:学号|账号|帐户|账户).{0,20}(?:查不到|找不到|查无|不存在|未找到|没有|未绑定|有误|错误|无效)|(?:查不到|找不到|查无|不存在|未找到).{0,20}(?:学号|账号|帐户|账户)|(?:未查询到|没有|查询不到).{0,12}(?:房间|宿舍)"
        return message.range(of: pattern, options: .regularExpression) != nil
    }

    private static func firstText(_ dict: [String: Any], keys: [String]) -> String {
        for k in keys {
            let t = text(dict, k)
            if !t.isEmpty { return t }
        }
        return ""
    }

    private static func text(_ dict: [String: Any], _ key: String) -> String {
        guard let raw = dict[key], !(raw is NSNull) else { return "" }
        let s = String(describing: raw).trimmingCharacters(in: .whitespacesAndNewlines)
        return s == "null" ? "" : s
    }

    private static func number(_ dict: [String: Any], _ key: String) -> Double? {
        guard let raw = dict[key], !(raw is NSNull) else { return nil }
        if let num = raw as? NSNumber {
            let d = num.doubleValue
            return d.isFinite ? d : nil
        }
        if let str = raw as? String, let d = Double(str.trimmingCharacters(in: .whitespacesAndNewlines)), d.isFinite {
            return d
        }
        return nil
    }
}

// MARK: - Electricity Building Search & Binding Parser

public enum ElectricityBuildingSearch {
    private static let chineseDigits: [Character: Character] = [
        "零": "0", "〇": "0", "一": "1", "壹": "1", "二": "2", "两": "2", "贰": "2",
        "三": "3", "叁": "3", "四": "4", "肆": "4", "五": "5", "伍": "5",
        "六": "6", "陆": "6", "七": "7", "柒": "7", "八": "8", "捌": "8", "九": "9", "玖": "9",
    ]

    public static func normalize(_ text: String) -> String {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "" }
        var s = replaceChineseNumbers(text.lowercased())
        for token in ["校区", "学生公寓", "公寓楼", "宿舍楼", "公寓", "宿舍"] {
            s = s.replacingOccurrences(of: token, with: token == "校区" ? "区" : "")
        }
        s = s.replacingOccurrences(of: "[\\s_\\-·()（）]+", with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: "第(?=\\d)", with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: "(\\d+)(?:号楼|号栋|号|栋|楼|#)+", with: "$1#", options: .regularExpression)
        return s
    }

    public static func matches(query: String, zoneName: String, buildName: String) -> Bool {
        let q = normalize(query)
        if q.isEmpty { return true }
        let combined = normalize("\(zoneName) \(buildName)")
        if combined.contains(q) { return true }
        var expanded = combined
        if zoneName.contains("怡馨") || buildName.contains("怡馨") || zoneName.contains("西") || buildName.contains("西") {
            expanded += "西区怡馨"
        }
        if zoneName.contains("尚德") || buildName.contains("尚德") || zoneName.contains("东") || buildName.contains("东") {
            expanded += "东区尚德"
        }
        if expanded.contains(q) { return true }
        let tokens = extractTokens(q)
        return !tokens.isEmpty && tokens.allSatisfy { token in
            if let first = token.first, first.isNumber {
                let escaped = NSRegularExpression.escapedPattern(for: token)
                return expanded.range(of: "(?<!\\d)\(escaped)", options: .regularExpression) != nil
            }
            return expanded.contains(token)
        }
    }

    private static func replaceChineseNumbers(_ input: String) -> String {
        var s = input.replacingOccurrences(of: "二十", with: "20")
        s = replaceRegex("十([一二三四五六七八九])", in: s) { m in "1\(chineseDigits[m.first ?? "一"] ?? "0")" }
        s = replaceRegex("([二三四五六七八九])十([一二三四五六七八九])", in: s) { m in
            let chars = Array(m)
            return "\(chineseDigits[chars[0]] ?? "0")\(chineseDigits[chars[1]] ?? "0")"
        }
        s = replaceRegex("([二三四五六七八九])十", in: s) { m in "\(chineseDigits[m.first ?? "二"] ?? "0")0" }
        s = s.replacingOccurrences(of: "十", with: "10")
        return String(s.map { chineseDigits[$0] ?? $0 })
    }

    private static func replaceRegex(_ pattern: String, in input: String, transform: (String) -> String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return input }
        let ns = input as NSString
        var out = input
        for m in regex.matches(in: input, range: NSRange(location: 0, length: ns.length)).reversed() {
            var captured = ""
            for i in 1..<m.numberOfRanges where m.range(at: i).location != NSNotFound {
                captured += ns.substring(with: m.range(at: i))
            }
            out = (out as NSString).replacingCharacters(in: m.range, with: transform(captured))
        }
        return out
    }

    private static func extractTokens(_ normalizedQuery: String) -> [String] {
        var tokens: [String] = []
        var rest = normalizedQuery
        for campus in ["西区", "东区", "北区", "南区", "怡馨", "尚德"] where rest.contains(campus) {
            tokens.append(campus)
            rest = rest.replacingOccurrences(of: campus, with: " ")
        }
        if let regex = try? NSRegularExpression(pattern: "\\d+#?|[^\\s]+") {
            let ns = rest as NSString
            for m in regex.matches(in: rest, range: NSRange(location: 0, length: ns.length)) {
                let v = ns.substring(with: m.range).trimmingCharacters(in: .whitespaces)
                if !v.isEmpty { tokens.append(v) }
            }
        }
        return tokens
    }
}

// MARK: - Water Device ID Parser

public enum DeviceIdParser {
    public static func normalize(_ raw: String) -> String {
        let input = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if input.isEmpty { return "" }
        let decoded = input.removingPercentEncoding ?? input

        let keyPattern = "(?:[?&#;,\\s{]|^)[\"']?(?:did|deviceId|device_id|id)[\"']?\\s*(?:=|:)\\s*[\"']?([^&#/,}\\s\"']+)"
        let fromKey = firstGroup(keyPattern, in: decoded, caseInsensitive: true)
        let fromPath = fromKey == nil ? extractFromUrlPath(decoded) : nil

        var value = (fromKey ?? fromPath ?? decoded).trimmingCharacters(in: .whitespacesAndNewlines)
        for quote in ["\"", "'"] {
            if value.hasPrefix(quote) && value.hasSuffix(quote) && value.count >= 2 {
                value = String(value.dropFirst().dropLast())
            }
        }
        if value.hasPrefix("did:") || value.hasPrefix("DID:") {
            value = String(value.dropFirst(4))
        }
        return String(value.prefix(160))
    }

    private static func extractFromUrlPath(_ value: String) -> String? {
        guard let url = URL(string: value),
              let scheme = url.scheme?.lowercased(),
              ["http", "https", "ilife"].contains(scheme) else { return nil }
        let segments = url.pathComponents
            .filter { $0 != "/" }
            .map { ($0.removingPercentEncoding ?? $0).trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        if segments.isEmpty { return nil }

        let host = url.host?.lowercased() ?? ""
        if host == "hnkzy.com" || host.hasSuffix(".hnkzy.com") {
            if let match = segments.reversed().first(where: isStrongDeviceId) { return match }
        }
        let markers: Set<String> = ["device", "devices", "did", "bind", "binding", "q", "qr"]
        if let idx = segments.lastIndex(where: { markers.contains($0.lowercased()) }) {
            if let match = segments.dropFirst(idx + 1).reversed().first(where: isFlexibleDeviceId) {
                return match
            }
        }
        return segments.last.flatMap { isStrongDeviceId($0) ? $0 : nil }
    }

    private static func isStrongDeviceId(_ value: String) -> Bool {
        value.range(of: "^\\d{8,32}$", options: .regularExpression) != nil
    }

    private static func isFlexibleDeviceId(_ value: String) -> Bool {
        value.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$", options: .regularExpression) != nil
            && value.contains(where: \.isNumber)
    }

    private static func firstGroup(_ pattern: String, in text: String, caseInsensitive: Bool = false) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: caseInsensitive ? [.caseInsensitive] : []) else {
            return nil
        }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound else { return nil }
        return ns.substring(with: m.range(at: 1))
    }
}
