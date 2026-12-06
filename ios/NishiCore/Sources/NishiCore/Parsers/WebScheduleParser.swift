import Foundation

public enum WebScheduleParser {
    public static func parse(data: Data, nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> CachedSchedule? {
        guard let rawObj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        return parse(raw: rawObj, nowMillis: nowMillis)
    }

    public static func parse(raw: [String: Any], nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> CachedSchedule? {
        let dataObj: [String: Any]?
        if let dict = raw["data"] as? [String: Any] {
            dataObj = dict
        } else if let str = raw["data"] as? String,
                  let strData = str.data(using: .utf8),
                  let dict = try? JSONSerialization.jsonObject(with: strData) as? [String: Any] {
            dataObj = dict
        } else {
            dataObj = nil
        }
        guard let data = dataObj else { return nil }
        guard let kbList = findKbList(in: data), !kbList.isEmpty else { return nil }

        let xnm = intString(raw["xnm"]) ?? TermCalculator.autoTerm().xnm
        let term = termOf(stringValue(raw["xqm"]))
        let xsxx = (data["xsxx"] as? [String: Any]) ?? findStudent(in: data)
        let student = parseStudent(from: xsxx ?? [:]) ?? StudentInfo()
        let className = student.className

        var blocks: [CourseBlock] = []
        for itemAny in kbList {
            guard let item = itemAny as? [String: Any] else { continue }
            let name = first(item, keys: ["kcmc", "kcm", "courseName"])
            if name.isEmpty { continue }

            let day = intString(item["xqj"]) ?? dayOf(stringValue(item["xqjmc"]))
            guard let day else { continue }

            let sectionText = first(item, keys: ["jcs", "jc", "classSessions"])
            let sections = parseSections(sectionText)
            if sections.isEmpty { continue }

            let weekText = first(item, keys: ["zcd", "kkzc", "zc", "classWeek"])
            let weeks = parseWeeks(weekText)
            if weeks.isEmpty { continue }

            let room = first(item, keys: ["cdmc", "classroomName", "jxcd"])
            let teacher = first(item, keys: ["xm", "jsxm", "teacher"])
            let campus = first(item, keys: ["xqmc", "campus"])

            for (start, end) in sections {
                blocks.append(
                    CourseBlock(
                        name: name,
                        place: room,
                        teacher: teacher,
                        campus: campus,
                        dayOfWeek: min(max(day, 1), 7),
                        startPeriod: start,
                        endPeriod: end,
                        weeks: weeks,
                        weeksText: weekText,
                        className: className
                    )
                )
            }
        }
        if blocks.isEmpty { return nil }

        var mergedKeys: [String] = []
        var mergedMap: [String: CourseBlock] = [:]
        for block in blocks {
            let key = "\(block.name)|\(block.dayOfWeek)|\(block.startPeriod)|\(block.endPeriod)|\(block.place)|\(block.teacher)"
            if let old = mergedMap[key] {
                let combinedWeeks = Array(Set(old.weeks + block.weeks)).sorted()
                mergedMap[key] = CourseBlock(
                    name: old.name,
                    place: old.place,
                    teacher: old.teacher,
                    campus: old.campus,
                    dayOfWeek: old.dayOfWeek,
                    startPeriod: old.startPeriod,
                    endPeriod: old.endPeriod,
                    weeks: combinedWeeks,
                    weeksText: old.weeksText,
                    className: old.className
                )
            } else {
                mergedKeys.append(key)
                mergedMap[key] = block
            }
        }

        let sorted = mergedKeys.compactMap { mergedMap[$0] }.sorted {
            if $0.dayOfWeek != $1.dayOfWeek { return $0.dayOfWeek < $1.dayOfWeek }
            return $0.startPeriod < $1.startPeriod
        }

        return CachedSchedule(
            xnm: xnm,
            term: term,
            fetchedAt: nowMillis,
            student: student,
            courses: sorted
        )
    }

    public static func parseSections(_ raw: String) -> [(Int, Int)] {
        if raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return [] }
        var out: [(Int, Int)] = []
        let parts = raw.components(separatedBy: CharacterSet(charactersIn: ",，;；"))
        for part0 in parts {
            var text = part0.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.hasSuffix("节") { text.removeLast() }
            text = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty { continue }

            if text.contains("-") {
                let nums = extractInts(from: text)
                if nums.count >= 2 {
                    let a = min(max(nums[0], 1), 24)
                    let b = min(max(nums[1], a), 24)
                    out.append((a, b))
                }
                continue
            }

            let digits = text.filter(\.isNumber)
            if digits.isEmpty { continue }
            if digits.count >= 2 && digits.count % 2 == 0 && digits.hasPrefix("0") {
                var idx = digits.startIndex
                var nums: [Int] = []
                while idx < digits.endIndex {
                    let next = digits.index(idx, offsetBy: 2)
                    if let n = Int(digits[idx..<next]) { nums.append(n) }
                    idx = next
                }
                var i = 0
                while i + 1 < nums.count {
                    out.append((min(max(nums[i], 1), 24), min(max(nums[i + 1], 1), 24)))
                    i += 2
                }
            } else if let n = Int(digits) {
                let clamped = min(max(n, 1), 24)
                out.append((clamped, clamped))
            }
        }
        return out
    }

    public static func parseWeeks(_ raw: String) -> [Int] {
        let text = raw
            .replacingOccurrences(of: "{", with: "")
            .replacingOccurrences(of: "}", with: "")
            .replacingOccurrences(of: "第", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return Array(1...16) }

        var result = Set<Int>()
        for part0 in text.components(separatedBy: CharacterSet(charactersIn: ",，;；")) {
            let part = part0.trimmingCharacters(in: .whitespacesAndNewlines)
            if part.isEmpty { continue }
            let odd = part.contains("(单)") || part.contains("(单周)") || part.hasSuffix("单")
            let even = part.contains("(双)") || part.contains("(双周)") || part.hasSuffix("双")
            let nums = extractInts(from: part)
            guard let firstNum = nums.first else { continue }
            let start = min(max(firstNum, 1), 30)
            let end = min(max(nums.count > 1 ? nums[1] : start, start), 30)
            for w in start...end {
                if odd && w % 2 == 0 { continue }
                if even && w % 2 == 1 { continue }
                result.insert(w)
            }
        }
        return result.sorted()
    }

    private static func termOf(_ raw: String) -> Int {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines) {
        case "3": return 1
        case "12": return 2
        case "16": return 3
        default:
            if let n = Int(raw.trimmingCharacters(in: .whitespacesAndNewlines)) {
                return n > 2 ? 1 : n
            }
            return 1
        }
    }

    private static func dayOf(_ text: String) -> Int? {
        let map: [Character: Int] = ["一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7]
        for ch in text {
            if let day = map[ch] { return day }
        }
        return nil
    }

    private static func findKbList(in data: [String: Any], depth: Int = 0) -> [Any]? {
        if depth > 5 { return nil }
        for key in ["kbList", "kbxx", "tmp_list"] {
            if let arr = data[key] as? [Any] { return arr }
        }
        for value in data.values {
            if let dict = value as? [String: Any], let found = findKbList(in: dict, depth: depth + 1) {
                return found
            }
            if let arr = value as? [Any] {
                for item in arr {
                    if let dict = item as? [String: Any], let found = findKbList(in: dict, depth: depth + 1) {
                        return found
                    }
                }
            }
        }
        return nil
    }

    private static func findStudent(in data: [String: Any]) -> [String: Any]? {
        for key in ["xsxx", "student", "studentInfo"] {
            if let dict = data[key] as? [String: Any] { return dict }
        }
        return nil
    }

    private static func first(_ dict: [String: Any]?, keys: [String]) -> String {
        guard let dict else { return "" }
        for key in keys {
            let val = stringValue(dict[key])
            if !val.isEmpty { return val }
        }
        return ""
    }

    private static func stringValue(_ any: Any?) -> String {
        guard let any, !(any is NSNull) else { return "" }
        let s = String(describing: any).trimmingCharacters(in: .whitespacesAndNewlines)
        return s == "null" ? "" : s
    }

    private static func intString(_ any: Any?) -> Int? {
        if let n = any as? Int { return n }
        if let n = any as? NSNumber { return n.intValue }
        return Int(stringValue(any))
    }

    public static func parseSelectedTerm(in html: String) -> TermSpec? {
        guard let xnmRaw = selectedOptionValue(in: html, selectId: "xnm"),
              let xqmRaw = selectedOptionValue(in: html, selectId: "xqm") else {
            return nil
        }
        let yearDigits = extractInts(from: xnmRaw).first { $0 >= 2000 && $0 <= 2100 }
        guard let xnm = yearDigits else { return nil }
        return TermSpec(xnm: xnm, term: termOf(xqmRaw))
    }

    public static func parseStudent(from data: Data) -> StudentInfo? {
        guard let raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return parseStudent(from: raw)
    }

    public static func parseStudent(from raw: [String: Any]) -> StudentInfo? {
        let container: [String: Any]
        if let dict = raw["data"] as? [String: Any] {
            container = dict
        } else if let str = raw["data"] as? String,
                  let d = str.data(using: .utf8),
                  let dict = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            container = dict
        } else {
            container = raw
        }
        let obj = (container["xsxx"] as? [String: Any])
            ?? findStudent(in: container)
            ?? container
        let info = StudentInfo(
            name: first(obj, keys: ["XM", "xm", "name", "studentName"]),
            studentId: first(obj, keys: ["XH_ID", "XH", "xh_id", "xh", "studentId", "student_id"]),
            className: first(obj, keys: ["BJMC", "bjmc", "bj", "className", "class_name"]),
            department: first(obj, keys: ["JGMC", "jgmc", "YXMC", "yxmc", "department"]),
            major: first(obj, keys: ["ZYMCM", "zymcm", "ZYMC", "zymc", "major"]),
            grade: first(obj, keys: ["NJDM_ID", "njdm_id", "NJMC", "njmc", "grade"])
        )
        let hasAny = !info.name.isEmpty || !info.studentId.isEmpty || !info.className.isEmpty
            || !info.department.isEmpty || !info.major.isEmpty || !info.grade.isEmpty
        return hasAny ? info : nil
    }

    public static func parseStudentHTML(_ html: String) -> StudentInfo? {
        guard html.contains("<") else { return nil }
        let name = htmlElementText(in: html, id: "col_xm") ?? htmlLabelValue(in: html, labels: ["姓名"]) ?? ""
        let studentId = htmlElementText(in: html, id: "col_xh") ?? htmlLabelValue(in: html, labels: ["学号"]) ?? ""
        let className = htmlElementText(in: html, id: "col_bjmc") ?? htmlElementText(in: html, id: "col_bh_id") ?? htmlLabelValue(in: html, labels: ["班级", "行政班"]) ?? ""
        let department = htmlElementText(in: html, id: "col_jg_id") ?? htmlLabelValue(in: html, labels: ["学院", "院系", "学院名称"]) ?? ""
        let major = htmlElementText(in: html, id: "col_zyh_id") ?? htmlLabelValue(in: html, labels: ["专业", "专业名称"]) ?? ""
        let grade = htmlElementText(in: html, id: "col_njdm_id") ?? htmlLabelValue(in: html, labels: ["年级"]) ?? ""
        let info = StudentInfo(
            name: name,
            studentId: studentId,
            className: className,
            department: department,
            major: major,
            grade: grade
        )
        let hasAny = !info.name.isEmpty || !info.studentId.isEmpty || !info.className.isEmpty
            || !info.department.isEmpty || !info.major.isEmpty || !info.grade.isEmpty
        return hasAny ? info : nil
    }

    private static func selectedOptionValue(in html: String, selectId: String) -> String? {
        let escaped = NSRegularExpression.escapedPattern(for: selectId)
        let selectPattern = #"(?is)<select\b[^>]*\bid\s*=\s*(?:"\#(escaped)"|'\#(escaped)'|\#(escaped)(?=\s|>))[^>]*>([\s\S]*?)</select>"#
        guard let selectRegex = try? NSRegularExpression(pattern: selectPattern),
              let selectMatch = selectRegex.firstMatch(in: html, range: NSRange(location: 0, length: (html as NSString).length)) else {
            return nil
        }
        let body = (html as NSString).substring(with: selectMatch.range(at: 1))
        let optionPattern = #"(?is)<option\b([^>]*)>"#
        guard let optRegex = try? NSRegularExpression(pattern: optionPattern) else { return nil }
        let bodyNs = body as NSString
        var nonEmptyValues: [String] = []
        var selectedValues: [String] = []
        for m in optRegex.matches(in: body, range: NSRange(location: 0, length: bodyNs.length)) {
            let attrs = bodyNs.substring(with: m.range(at: 1))
            guard let value = attributeValue("value", in: attrs)?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !value.isEmpty else { continue }
            nonEmptyValues.append(value)
            if attrs.range(of: #"(?i)(?:^|\s)selected(?:\s*=|\s|$|/)"#, options: .regularExpression) != nil {
                selectedValues.append(value)
            }
        }
        if let chosen = selectedValues.first { return chosen }
        if nonEmptyValues.count == 1 { return nonEmptyValues.first }
        return nil
    }

    private static func attributeValue(_ name: String, in attrs: String) -> String? {
        let pattern = #"(?i)\b\#(name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let m = regex.firstMatch(in: attrs, range: NSRange(location: 0, length: (attrs as NSString).length)) else {
            return nil
        }
        let ns = attrs as NSString
        for i in 1..<m.numberOfRanges where m.range(at: i).location != NSNotFound {
            let s = ns.substring(with: m.range(at: i))
            if !s.isEmpty { return s }
        }
        return ""
    }

    private static func htmlElementText(in html: String, id: String) -> String? {
        let escaped = NSRegularExpression.escapedPattern(for: id)
        let pattern = #"(?is)<(?:p|span|div|td)\b[^>]*\bid\s*=\s*(?:"\#(escaped)"|'\#(escaped)'|\#(escaped)(?=\s|>))[^>]*>([\s\S]*?)</(?:p|span|div|td)>"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let m = regex.firstMatch(in: html, range: NSRange(location: 0, length: (html as NSString).length)) else {
            return nil
        }
        let value = NoticeFormat.stripHtml((html as NSString).substring(with: m.range(at: 1)))
        return value.isEmpty || value == "null" ? nil : value
    }

    private static func htmlLabelValue(in html: String, labels: [String]) -> String? {
        let joined = labels.map { NSRegularExpression.escapedPattern(for: $0) }.joined(separator: "|")
        let pattern = #"(?is)<label\b[^>]*>\s*(?:\#(joined))\s*[:：]?\s*</label>[\s\S]{0,240}?<(?:p|span|div)\b[^>]*>([\s\S]*?)</(?:p|span|div)>"#
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let m = regex.firstMatch(in: html, range: NSRange(location: 0, length: (html as NSString).length)) else {
            return nil
        }
        let value = NoticeFormat.stripHtml((html as NSString).substring(with: m.range(at: 1)))
        return value.isEmpty || value == "null" ? nil : value
    }

    private static func extractInts(from text: String) -> [Int] {
        guard let regex = try? NSRegularExpression(pattern: "\\d+") else { return [] }
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap {
            Int(ns.substring(with: $0.range))
        }
    }
}
