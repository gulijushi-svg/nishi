// @Request
public struct Request<Value: Sendable>: Sendable {
    public let method: String
    public let url: String
    public let query: [String: String]
    public let form: [String: String]
    public let headers: [String: String]
    public let expired: @Sendable (Int, String) -> Bool
    public let parse: @Sendable (String) -> Value
}

// @Envelope
public struct Envelope {
    public let payload: Any?
    public let message: String
    public let malformed: Bool
    public let blank: Bool

    init(_ payload: Any? = nil, _ message: String = "", malformed: Bool = false, blank: Bool = false) {
        self.payload = payload
        self.message = message
        self.malformed = malformed
        self.blank = blank
    }
}

// @trim
// Match Kotlin Char.isWhitespace exactly, including U+001C…U+001F.
private static let _nsSpaces = CharacterSet(charactersIn:
    "\u{9}\u{A}\u{B}\u{C}\u{D}\u{1C}\u{1D}\u{1E}\u{1F} \u{A0}\u{1680}" +
    "\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200A}" +
    "\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}")

static func _nsTrim(_ text: String) -> String { text.trimmingCharacters(in: _nsSpaces) }

// @blank trim

// @unwrapJson
static func _nsUnwrapJson(_ raw: String, _ maxDepth: Int) -> Any? {
    var text = raw
    for _ in 0..<max(0, maxDepth) {
        guard let doc = try? JSONSerialization.jsonObject(with: Data(text.utf8), options: [.fragmentsAllowed]) else {
            return nil
        }
        guard let nested = doc as? String else { return doc }
        text = nested
    }
    return nil
}

// @objectJson
static func _nsObjectJson(_ raw: String?) -> Any? {
    guard let raw, let doc = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) else { return nil }
    return doc as? [String: Any]
}

// @peelBody Envelope unwrapJson firstText
static func _nsPeelBody(_ root: Any, _ levels: Int, _ depth: Int, _ keys: [String]) -> Envelope {
    var current = root
    var message = ""
    for _ in 0..<max(0, levels) {
        guard let obj = current as? [String: Any] else { return Envelope() }
        let next = _nsFirstText(obj, keys)
        if !next.isEmpty { message = next }
        guard let body = obj["body"] else { return Envelope(obj, message) }
        if let raw = body as? String {
            guard let decoded = _nsUnwrapJson(raw, depth) else {
                let blank = _nsTrim(raw).isEmpty
                return Envelope(nil, message, malformed: true, blank: blank)
            }
            current = decoded
        } else if body is [String: Any] {
            current = body
        } else {
            return Envelope(nil, message)
        }
    }
    return Envelope()
}

// @isObject
static func _nsIsObject(_ value: Any?) -> Bool { value is [String: Any] }

// @field
private static func _nsField(_ obj: Any?, _ key: String) -> Any? {
    (obj as? [String: Any])?[key]
}

// @has field
static func _nsHas(_ obj: Any?, _ key: String) -> Bool { _nsField(obj, key) != nil }

// @boolean
// Foundation boxes JSON booleans as signed chars, including true as NSNumber(1).
private static func _nsBoolean(_ number: NSNumber) -> Bool {
    String(cString: number.objCType) == "c"
}

// @text field boolean trim
static func _nsText(_ obj: Any?, _ key: String) -> String {
    guard let value = _nsField(obj, key), !(value is NSNull) else { return "" }
    if let n = value as? NSNumber, _nsBoolean(n) { return n.boolValue ? "true" : "false" }
    if value is [Any] || value is [String: Any],
       let data = try? JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes]) {
        return String(decoding: data, as: UTF8.self)
    }
    let text = _nsTrim(String(describing: value))
    return text == "null" ? "" : text
}

// @firstText text
static func _nsFirstText(_ obj: Any?, _ keys: [String]) -> String {
    for key in keys {
        let value = _nsText(obj, key)
        if !value.isEmpty { return value }
    }
    return ""
}

// @firstArray field
static func _nsFirstArray(_ obj: Any?, _ keys: [String]) -> [Any]? {
    for key in keys {
        if let items = _nsField(obj, key) as? [Any] { return items }
    }
    return nil
}

// @decimal field boolean trim
private static func _nsDecimal(_ obj: Any?, _ key: String) -> Double? {
    let raw = _nsField(obj, key)
    if let n = raw as? NSNumber { return _nsBoolean(n) ? nil : n.doubleValue }
    guard let value = raw as? String else { return nil }
    var text = _nsTrim(value)
    if ["NaN", "+NaN", "-NaN", "Infinity", "+Infinity", "-Infinity"].contains(text) {
        return Double(text)
    }
    // Match JVM decimal suffixes without accepting Swift's extra spellings or hex integers.
    if let last = text.last, "fFdD".contains(last) { text.removeLast() }
    guard text.utf8.allSatisfy({ (48...57).contains($0) || [43, 45, 46, 69, 101].contains($0) }) else { return nil }
    return Double(text)
}

// @number decimal
static func _nsNumber(_ obj: Any?, _ key: String) -> Double? {
    guard let n = _nsDecimal(obj, key), n.isFinite else { return nil }
    return n
}

// @toInt32
static func _nsToInt32(_ value: Double) -> Int {
    if !value.isFinite { return 0 }
    var wrapped = value.rounded(.towardZero).truncatingRemainder(dividingBy: 4294967296.0)
    if wrapped >= 2147483648.0 { wrapped -= 4294967296.0 }
    if wrapped < -2147483648.0 { wrapped += 4294967296.0 }
    return Int(wrapped)
}

// @intField decimal strictInt toInt32
static func _nsIntField(_ obj: Any?, _ key: String) -> Int? {
    if let n = _nsField(obj, key) as? NSNumber, !_nsBoolean(n) { return _nsToInt32(n.doubleValue) }
    if let text = _nsField(obj, key) as? String, let integer = _nsStrictInt(text) { return integer }
    guard let n = _nsDecimal(obj, key) else { return nil }
    if n.isNaN { return 0 }
    return Int(min(Double(Int32.max), max(Double(Int32.min), n)))
}

// @div
static func _nsDiv(_ a: Int, _ b: Int) -> Int {
    if b == 0 { return 0 }
    let x = Int32(truncatingIfNeeded: a)
    let y = Int32(truncatingIfNeeded: b)
    if x == Int32.min && y == -1 { return Int(Int32.min) }
    return Int(x / y)
}
static func _nsDiv(_ a: Int64, _ b: Int64) -> Int64 { b == 0 ? 0 : a / b }

// @mod
static func _nsMod(_ a: Int, _ b: Int) -> Int {
    if b == 0 { return 0 }
    let y = Int32(truncatingIfNeeded: b)
    if y == -1 { return 0 }
    return Int(Int32(truncatingIfNeeded: a) % y)
}
static func _nsMod(_ a: Int64, _ b: Int64) -> Int64 { b == 0 ? 0 : a % b }

// @numericEquals field boolean
static func _nsNumericEquals(_ obj: Any?, _ key: String, _ expected: Double) -> Bool {
    guard let value = _nsField(obj, key) as? NSNumber, !_nsBoolean(value) else { return false }
    return value.doubleValue == expected
}

// @stringEquals field trim
static func _nsStringEquals(_ obj: Any?, _ key: String, _ expected: String) -> Bool {
    (_nsField(obj, key) as? String).map(_nsTrim) == expected
}

// @strictInt trim
static func _nsStrictInt(_ raw: String) -> Int? {
    let text = _nsTrim(raw)
    if let n = Int32(text) { return Int(n) }
    guard !text.utf8.allSatisfy({ $0 < 128 }) else { return nil }
    var ascii = ""
    for unit in text.unicodeScalars {
        if unit.value < 128 { ascii.unicodeScalars.append(unit) }
        else if unit.value <= 0xFFFF, unit.properties.numericType == .decimal,
                let digit = unit.properties.numericValue { ascii += String(Int(digit)) }
        else { return nil }
    }
    return Int32(ascii).map { Int($0) }
}

// @extract
static func _nsExtract(_ text: String, _ pattern: String) -> String? {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.dotMatchesLineSeparators]),
          let hit = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
          let range = Range(hit.range, in: text) else { return nil }
    return String(text[range])
}

// @matches extract
static func _nsMatches(_ text: String, _ pattern: String) -> Bool { _nsExtract(text, pattern) != nil }

// @mask
static func _nsMask(_ positions: [Int], _ limit: Int) -> Int64 {
    var bits: Int64 = 0
    for p in positions where p >= 1 && p <= limit { bits |= 1 << (p - 1) }
    return bits == 0 ? 1 : bits
}

// @pairKey
static func _nsPairKey(_ a: String, _ b: String) -> String { String(a.utf16.count) + ":" + a + b }

// @groupBy
static func _nsGroupBy<T, K: Hashable, R>(
    _ rows: [T], _ key: (T) -> K, _ project: (T, [T]) -> R
) -> [R] {
    var indices: [K: Int] = [:]
    var groups: [[T]] = []
    for row in rows {
        let k = key(row)
        if let i = indices[k] { groups[i].append(row) }
        else {
            indices[k] = groups.count
            groups.append([row])
        }
    }
    return groups.map { project($0[0], $0) }
}

// @priority
static func _nsPriority<T>(_ rows: [T], _ rank: (T) -> Int) -> T? {
    var best: T?
    var score = Int.max
    for row in rows {
        let candidate = rank(row)
        if best == nil || candidate < score {
            best = row
            score = candidate
        }
    }
    return best
}

// @distinctBy
static func _nsDistinctBy<T, K: Hashable>(_ rows: [T], _ key: (T) -> K) -> [T] {
    var seen = Set<K>()
    return rows.filter { seen.insert(key($0)).inserted }
}

// @sumBy
static func _nsSumBy<T>(_ rows: [T], _ value: (T) -> Int) -> Int {
    Int(rows.reduce(Int32(0)) { $0 &+ Int32(truncatingIfNeeded: value($1)) })
}

// @compare
static func _nsCompare<T: Comparable>(_ a: T, _ b: T) -> Int { a == b ? 0 : (a < b ? -1 : 1) }

static func _nsCompareText(_ a: String, _ b: String) -> Int {
    if a.utf16.elementsEqual(b.utf16) { return 0 }
    return a.utf16.lexicographicallyPrecedes(b.utf16) ? -1 : 1
}

// @naturalCompare
static func _nsNaturalCompare(_ a: String, _ b: String) -> Int {
    let left = Array(a.utf16), right = Array(b.utf16)
    func digit(_ unit: UInt16) -> Bool {
        guard let scalar = UnicodeScalar(unit) else { return false }
        return CharacterSet.decimalDigits.contains(scalar)
    }
    func lower(_ unit: UInt16) -> UInt16 {
        guard let scalar = UnicodeScalar(unit) else { return unit }
        return String(scalar).lowercased().utf16.first ?? unit
    }
    var i = 0, j = 0
    while i < left.count && j < right.count {
        if digit(left[i]) && digit(right[j]) {
            while i < left.count && left[i] == 48 { i += 1 }
            while j < right.count && right[j] == 48 { j += 1 }
            let startA = i, startB = j
            while i < left.count && digit(left[i]) { i += 1 }
            while j < right.count && digit(right[j]) { j += 1 }
            let length = i - startA
            if length != j - startB { return length - (j - startB) }
            for k in 0..<length where left[startA + k] != right[startB + k] {
                return Int(left[startA + k]) - Int(right[startB + k])
            }
        } else {
            let x = lower(left[i]), y = lower(right[j])
            if x != y { return x < y ? -1 : 1 }
            i += 1
            j += 1
        }
    }
    return (left.count - i) - (right.count - j)
}

// @Url
public struct Url: Codable, Equatable, Sendable {
    public let scheme: String
    public let host: String
    public let port: Int?
    public let hasUserInfo: Bool
    public let rawAuthority: String
    public let path: String
    public let rawQuery: String
    public let fragment: String

    public init(
        scheme: String,
        host: String,
        port: Int? = nil,
        hasUserInfo: Bool = false,
        rawAuthority: String = "",
        path: String = "",
        rawQuery: String = "",
        fragment: String = ""
    ) {
        self.scheme = scheme
        self.host = host
        self.port = port
        self.hasUserInfo = hasUserInfo
        self.rawAuthority = rawAuthority
        self.path = path
        self.rawQuery = rawQuery
        self.fragment = fragment
    }
}

// @takeStr
static func _nsTakeStr(_ text: String, _ count: Int) -> String {
    let n = max(0, min(count, text.utf16.count))
    let end = text.utf16.index(text.utf16.startIndex, offsetBy: n)
    return String(text.utf16[..<end]) ?? ""
}

// @sliceStr
static func _nsSliceStr(_ text: String, _ start: Int, _ end: Int) -> String {
    let len = text.utf16.count
    let s = max(0, min(start, len))
    let e = max(s, min(end, len))
    let from = text.utf16.index(text.utf16.startIndex, offsetBy: s)
    let to = text.utf16.index(text.utf16.startIndex, offsetBy: e)
    return String(text.utf16[from..<to]) ?? ""
}

// @indexOf
static func _nsIndexOf(_ text: String, _ needle: String) -> Int {
    if needle.isEmpty { return 0 }
    guard let range = text.range(of: needle) else { return -1 }
    return text.utf16.distance(from: text.utf16.startIndex, to: range.lowerBound)
}

// @split
static func _nsSplit(_ text: String, _ sep: String) -> [String] {
    if sep.isEmpty {
        return text.utf16.map { String(decoding: [$0], as: UTF16.self) }
    }
    return text.components(separatedBy: sep)
}

// @replace
static func _nsReplace(_ text: String, _ old: String, _ replacement: String) -> String {
    if old.isEmpty { return text }
    return text.replacingOccurrences(of: old, with: replacement)
}

// @matchesCI
static func _nsMatchesCI(_ text: String, _ pattern: String) -> Bool {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.dotMatchesLineSeparators, .caseInsensitive]) else {
        return false
    }
    return regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
}

// @extractGroup
static func _nsExtractGroup(_ text: String, _ pattern: String, _ group: Int) -> String? {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines]),
          let hit = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
          group >= 0, group < hit.numberOfRanges else { return nil }
    let ns = hit.range(at: group)
    guard ns.location != NSNotFound, let range = Range(ns, in: text) else { return nil }
    return String(text[range])
}

// @extractGroupCI
static func _nsExtractGroupCI(_ text: String, _ pattern: String, _ group: Int) -> String? {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines, .caseInsensitive]),
          let hit = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
          group >= 0, group < hit.numberOfRanges else { return nil }
    let ns = hit.range(at: group)
    guard ns.location != NSNotFound, let range = Range(ns, in: text) else { return nil }
    return String(text[range])
}

// @extractAll
static func _nsExtractAll(_ text: String, _ pattern: String, _ group: Int) -> [String] {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines]) else { return [] }
    let hits = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
    var out: [String] = []
    for hit in hits where group >= 0 && group < hit.numberOfRanges {
        let ns = hit.range(at: group)
        if ns.location != NSNotFound, let range = Range(ns, in: text) {
            out.append(String(text[range]))
        }
    }
    return out
}

// @extractAllCI
static func _nsExtractAllCI(_ text: String, _ pattern: String, _ group: Int) -> [String] {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines, .caseInsensitive]) else { return [] }
    let hits = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
    var out: [String] = []
    for hit in hits where group >= 0 && group < hit.numberOfRanges {
        let ns = hit.range(at: group)
        if ns.location != NSNotFound, let range = Range(ns, in: text) {
            out.append(String(text[range]))
        }
    }
    return out
}

// @replaceRegex
static func _nsReplaceRegex(_ text: String, _ pattern: String, _ replacement: String) -> String {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines]) else { return text }
    let template = NSRegularExpression.escapedTemplate(for: replacement)
    return regex.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: template)
}

// @replaceFirstRegex
static func _nsReplaceFirstRegex(_ text: String, _ pattern: String, _ replacement: String) -> String {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines]),
          let hit = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
          let range = Range(hit.range, in: text) else { return text }
    var out = text
    out.replaceSubrange(range, with: replacement)
    return out
}

// @stripHtml trim
static func _nsStripHtml(_ raw: String) -> String {
    if _nsTrim(raw).isEmpty { return "" }
    var text = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    let patterns: [(String, String, NSRegularExpression.Options)] = [
        ("<br\\s*/?>", "\n", [.caseInsensitive]),
        ("</p\\s*>", "\n", [.caseInsensitive]),
        ("</div\\s*>", "\n", [.caseInsensitive]),
        ("<script[\\s\\S]*?</script>", " ", [.caseInsensitive]),
        ("<style[\\s\\S]*?</style>", " ", [.caseInsensitive]),
        ("<[^>]+>", " ", []),
    ]
    for (pat, repl, opts) in patterns {
        if let re = try? NSRegularExpression(pattern: pat, options: opts) {
            text = re.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text),
                withTemplate: NSRegularExpression.escapedTemplate(for: repl))
        }
    }
    text = text
        .replacingOccurrences(of: "&nbsp;", with: " ")
        .replacingOccurrences(of: "&lt;", with: "<")
        .replacingOccurrences(of: "&gt;", with: ">")
        .replacingOccurrences(of: "&quot;", with: "\"")
        .replacingOccurrences(of: "&#39;", with: "'")
        .replacingOccurrences(of: "&apos;", with: "'")
        .replacingOccurrences(of: "&amp;", with: "&")
    if let numRe = try? NSRegularExpression(pattern: "&#(\\d+);", options: []) {
        let matches = numRe.matches(in: text, range: NSRange(text.startIndex..., in: text))
        for hit in matches.reversed() {
            if let full = Range(hit.range, in: text),
               let digitsRange = Range(hit.range(at: 1), in: text),
               let code = Int(text[digitsRange]),
               let scalar = UnicodeScalar(code & 0xFFFF) {
                text.replaceSubrange(full, with: String(scalar))
            }
        }
    }
    text = text.components(separatedBy: "\n").map(_nsTrim).joined(separator: "\n")
    if let blankRe = try? NSRegularExpression(pattern: "\n{3,}", options: []) {
        text = blankRe.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text), withTemplate: "\n\n")
    }
    return _nsTrim(text)
}

// @mapIndexed
static func _nsMapIndexed<T, R>(_ rows: [T], _ transform: (Int, T) -> R) -> [R] {
    rows.enumerated().map { transform($0.offset, $0.element) }
}

// @jsonField field
static func _nsJsonField(_ obj: Any?, _ key: String) -> Any? {
    guard let value = _nsField(obj, key), !(value is NSNull) else { return nil }
    return value
}

// @jsonText boolean trim
static func _nsJsonText(_ value: Any?) -> String {
    guard let value, !(value is NSNull) else { return "" }
    if let n = value as? NSNumber, _nsBoolean(n) { return n.boolValue ? "true" : "false" }
    if value is [Any] || value is [String: Any],
       let data = try? JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes]) {
        return String(decoding: data, as: UTF8.self)
    }
    let text = _nsTrim(String(describing: value))
    return text == "null" ? "" : text
}

// @jsonArray
static func _nsJsonArray(_ raw: String) -> [Any]? {
    guard let doc = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) else { return nil }
    return doc as? [Any]
}

// @stringField field
static func _nsStringField(_ obj: Any?, _ key: String) -> String? {
    _nsField(obj, key) as? String
}

// @strictLong trim
static func _nsStrictLong(_ raw: String) -> Int64? {
    let text = _nsTrim(raw)
    guard !text.isEmpty else { return nil }
    let bytes = Array(text.utf8)
    let start = (bytes[0] == 43 || bytes[0] == 45) ? 1 : 0
    guard start < bytes.count else { return nil }
    for i in start..<bytes.count where bytes[i] < 48 || bytes[i] > 57 { return nil }
    guard let parsed = Int64(text), parsed >= -9007199254740991, parsed <= 9007199254740991 else { return nil }
    return parsed
}

// @longField field boolean strictLong
static func _nsLongField(_ obj: Any?, _ key: String) -> Int64? {
    let raw = _nsField(obj, key)
    if let n = raw as? NSNumber, !_nsBoolean(n) {
        let d = n.doubleValue
        if !d.isFinite || d.truncatingRemainder(dividingBy: 1.0) != 0.0 { return nil }
        let v = n.int64Value
        return (v >= -9007199254740991 && v <= 9007199254740991) ? v : nil
    }
    if let s = raw as? String { return _nsStrictLong(s) }
    return nil
}

// @flagField field boolean trim
static func _nsFlagField(_ obj: Any?, _ key: String) -> Bool {
    guard let raw = _nsField(obj, key), !(raw is NSNull) else { return false }
    if let n = raw as? NSNumber {
        return _nsBoolean(n) ? n.boolValue : n.doubleValue == 1.0
    }
    if let s = raw as? String {
        let lower = _nsTrim(s).lowercased()
        return lower == "1" || lower == "true"
    }
    return false
}

// @objectValuesByIntKey
static func _nsObjectValuesByIntKey(_ obj: Any?) -> [Any] {
    guard let dict = obj as? [String: Any] else { return [] }
    let keys = dict.keys.sorted { a, b in
        let ai = Int(a), bi = Int(b)
        if let ai, let bi { return ai < bi }
        if ai != nil { return true }
        if bi != nil { return false }
        return a < b
    }
    return keys.map { dict[$0] ?? NSNull() }
}

// @parseUrl Url
static func _nsParseUrl(_ raw: String) -> Url? {
    if raw.isEmpty { return nil }
    for b in raw.utf8 where b <= 0x20 || b == 0x7F { return nil }
    guard let sep = raw.range(of: "://") else { return nil }
    let schemeRaw = String(raw[..<sep.lowerBound])
    guard !schemeRaw.isEmpty,
          let first = schemeRaw.utf8.first,
          (65...90).contains(first) || (97...122).contains(first),
          schemeRaw.utf8.allSatisfy({ (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 43 || $0 == 45 || $0 == 46 }) else {
        return nil
    }
    let rest = String(raw[sep.upperBound...])
    let beforeHash: String
    let fragment: String
    if let hash = rest.firstIndex(of: "#") {
        beforeHash = String(rest[..<hash])
        fragment = String(rest[rest.index(after: hash)...])
    } else {
        beforeHash = rest
        fragment = ""
    }
    let beforeQuery: String
    let rawQuery: String
    if let q = beforeHash.firstIndex(of: "?") {
        beforeQuery = String(beforeHash[..<q])
        rawQuery = String(beforeHash[beforeHash.index(after: q)...])
    } else {
        beforeQuery = beforeHash
        rawQuery = ""
    }
    let rawAuthority: String
    let path: String
    if let slash = beforeQuery.firstIndex(of: "/") {
        rawAuthority = String(beforeQuery[..<slash])
        path = String(beforeQuery[slash...])
    } else {
        rawAuthority = beforeQuery
        path = ""
    }
    if rawAuthority.isEmpty { return nil }
    let hasUserInfo: Bool
    let hostPort: String
    if let at = rawAuthority.firstIndex(of: "@") {
        hasUserInfo = true
        hostPort = String(rawAuthority[rawAuthority.index(after: at)...])
    } else {
        hasUserInfo = false
        hostPort = rawAuthority
    }
    if hostPort.isEmpty || hostPort.contains("@") || hostPort.contains("[") { return nil }
    let hostRaw: String
    let port: Int?
    if let colon = hostPort.lastIndex(of: ":") {
        hostRaw = String(hostPort[..<colon])
        let portStr = String(hostPort[hostPort.index(after: colon)...])
        guard !portStr.isEmpty, portStr.count <= 5, portStr.utf8.allSatisfy({ (48...57).contains($0) }),
              let p = Int(portStr), (0...65535).contains(p) else { return nil }
        port = p
    } else {
        hostRaw = hostPort
        port = nil
    }
    guard !hostRaw.isEmpty, !hostRaw.hasPrefix("."), !hostRaw.hasPrefix("-"),
          hostRaw.utf8.allSatisfy({ (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 46 }) else {
        return nil
    }
    return Url(scheme: schemeRaw.lowercased(), host: hostRaw.lowercased(), port: port, hasUserInfo: hasUserInfo,
        rawAuthority: rawAuthority, path: path, rawQuery: rawQuery, fragment: fragment)
}

// @urlDecode
static func _nsUrlDecode(_ raw: String) -> String {
    raw.replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? raw
}

// @urlEncode
static func _nsUrlEncode(_ raw: String) -> String {
    let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")
    return raw.addingPercentEncoding(withAllowedCharacters: allowed) ?? raw
}

// @base64UrlDecode
static func _nsBase64UrlDecode(_ raw: String) -> String? {
    let compact = raw.filter { !$0.isWhitespace }
    if compact.isEmpty { return nil }
    var standard = compact.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    let rem = standard.count % 4
    if rem != 0 { standard += String(repeating: "=", count: 4 - rem) }
    guard let data = Data(base64Encoded: standard) else { return nil }
    return String(data: data, encoding: .utf8)
}

// @shanghaiCalendar
private static func _nsFloorDiv(_ a: Int64, _ b: Int64) -> Int64 {
    var q = a / b
    if (a ^ b) < 0 && q * b != a { q -= 1 }
    return q
}

private static func _nsDaysInMonth(_ y: Int, _ m: Int) -> Int {
    switch m {
    case 1, 3, 5, 7, 8, 10, 12: return 31
    case 4, 6, 9, 11: return 30
    case 2: return ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) ? 29 : 28
    default: return 0
    }
}

private static func _nsDaysFromCivil(_ y: Int, _ m: Int, _ d: Int) -> Int64 {
    let yr = Int64(m <= 2 ? y - 1 : y)
    let era = _nsFloorDiv(yr, 400)
    let yoe = yr - era * 400
    let doy = (153 * Int64(m + (m > 2 ? -3 : 9)) + 2) / 5 + Int64(d) - 1
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146097 + doe - 719468
}

private static func _nsCivilFromDays(_ z: Int64) -> (Int, Int, Int) {
    let z1 = z + 719468
    let era = _nsFloorDiv(z1, 146097)
    let doe = z1 - era * 146097
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365
    let y = yoe + era * 400
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
    let mp = (5 * doy + 2) / 153
    let d = doy - (153 * mp + 2) / 5 + 1
    let m = mp + (mp < 10 ? 3 : -9)
    return (Int(y + (m <= 2 ? 1 : 0)), Int(m), Int(d))
}

private static func _nsShanghaiParts(_ millis: Int64) -> (Int, Int, Int, Int, Int) {
    let shifted = millis + 28800000
    let days = _nsFloorDiv(shifted, 86400000)
    let tod = shifted - days * 86400000
    let (y, m, d) = _nsCivilFromDays(days)
    return (y, m, d, Int(tod / 3600000), Int((tod % 3600000) / 60000))
}

private static func _nsParseIsoDate(_ date: String) -> (Int, Int, Int)? {
    let parts = date.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
          let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]),
          (1970...2100).contains(y), (1...12).contains(m), (1..._nsDaysInMonth(y, m)).contains(d) else { return nil }
    return (y, m, d)
}

private static func _nsPad(_ value: Int, _ width: Int) -> String {
    let s = String(value)
    return s.count >= width ? s : String(repeating: "0", count: width - s.count) + s
}

// @shanghaiMillis shanghaiCalendar
static func _nsShanghaiMillis(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int, _ second: Int) -> Int64? {
    guard (1970...2100).contains(year), (1...12).contains(month),
          (1..._nsDaysInMonth(year, month)).contains(day),
          (0...23).contains(hour), (0...59).contains(minute), (0...59).contains(second) else { return nil }
    return _nsDaysFromCivil(year, month, day) * 86400000 + Int64(hour * 3600 + minute * 60 + second) * 1000 - 28800000
}

// @shanghaiYear shanghaiCalendar
static func _nsShanghaiYear(_ millis: Int64) -> Int { _nsShanghaiParts(millis).0 }

// @shanghaiMonth shanghaiCalendar
static func _nsShanghaiMonth(_ millis: Int64) -> Int { _nsShanghaiParts(millis).1 }

// @shanghaiDay shanghaiCalendar
static func _nsShanghaiDay(_ millis: Int64) -> Int { _nsShanghaiParts(millis).2 }

// @shanghaiHour shanghaiCalendar
static func _nsShanghaiHour(_ millis: Int64) -> Int { _nsShanghaiParts(millis).3 }

// @shanghaiMinute shanghaiCalendar
static func _nsShanghaiMinute(_ millis: Int64) -> Int { _nsShanghaiParts(millis).4 }

// @shanghaiIsoWeekday shanghaiCalendar
static func _nsShanghaiIsoWeekday(_ year: Int, _ month: Int, _ day: Int) -> Int {
    let days = _nsDaysFromCivil(year, month, day)
    return Int(((days + 3) % 7 + 7) % 7) + 1
}

// @shanghaiAddDays shanghaiCalendar
static func _nsShanghaiAddDays(_ date: String, _ delta: Int) -> String {
    guard let (y, m, d) = _nsParseIsoDate(date) else { return "" }
    let (ny, nm, nd) = _nsCivilFromDays(_nsDaysFromCivil(y, m, d) + Int64(delta))
    return _nsPad(ny, 4) + "-" + _nsPad(nm, 2) + "-" + _nsPad(nd, 2)
}

// @shanghaiDateMillis shanghaiCalendar
static func _nsShanghaiDateMillis(_ date: String) -> Int64? {
    guard let (y, m, d) = _nsParseIsoDate(date) else { return nil }
    return _nsDaysFromCivil(y, m, d) * 86400000 - 28800000
}
