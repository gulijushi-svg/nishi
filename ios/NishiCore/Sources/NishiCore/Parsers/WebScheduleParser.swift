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
        let className = stringValue(xsxx?["BJMC"])
        let student = StudentInfo(
            name: stringValue(xsxx?["XM"]),
            studentId: first(xsxx, keys: ["XH_ID", "XH", "xh_id"]),
            className: className,
            department: first(xsxx, keys: ["JGMC", "YXMC", "department"]),
            major: first(xsxx, keys: ["ZYMCM", "ZYMC", "major"]),
            grade: first(xsxx, keys: ["NJDM_ID", "NJMC", "grade"])
        )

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

    private static func extractInts(from text: String) -> [Int] {
        guard let regex = try? NSRegularExpression(pattern: "\\d+") else { return [] }
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap {
            Int(ns.substring(with: $0.range))
        }
    }
}
