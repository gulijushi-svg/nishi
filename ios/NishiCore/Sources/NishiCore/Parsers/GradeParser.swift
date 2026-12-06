import Foundation

public enum GradeParser {
    private enum GradeColumn {
        case courseId, title, teacher, className, credit, category, nature, grade, gradePoint, gradeNature, college
    }

    public static func parseJSON(data rawData: Data, nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> GradeSnapshot? {
        guard let raw = try? JSONSerialization.jsonObject(with: rawData) as? [String: Any] else { return nil }
        return parseJSON(raw: raw, nowMillis: nowMillis)
    }

    public static func parseJSON(raw: [String: Any], nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> GradeSnapshot? {
        let dataObj: [String: Any]
        if let dict = raw["data"] as? [String: Any] {
            dataObj = dict
        } else if let str = raw["data"] as? String,
                  let d = str.data(using: .utf8),
                  let dict = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            dataObj = dict
        } else {
            dataObj = raw
        }

        guard let items = findItems(in: dataObj) ?? findItems(in: raw) else { return nil }
        let xnm = Int(first(raw, keys: ["xnm"]))
            ?? Int(first(dataObj, keys: ["xnm"]))
            ?? TermCalculator.autoTerm().xnm
        let term = termOf(first(raw, keys: ["xqm", "term"]).isEmpty ? first(dataObj, keys: ["xqm", "term"]) : first(raw, keys: ["xqm", "term"]))

        var records: [GradeRecord] = []
        for itemAny in items {
            guard let item = itemAny as? [String: Any] else { continue }
            let title = first(item, keys: ["kcmc", "courseName", "title", "KCMC"])
            if title.isEmpty { continue }
            let grade = first(item, keys: ["cj", "grade", "CJ", "score"])
            let score = ["cj", "grade", "score", "CJ"].lazy.compactMap { numberOrNil(first(item, keys: [$0])) }.first
            records.append(
                GradeRecord(
                    courseId: first(item, keys: ["kch_id", "kch", "course_id", "KCH", "KCH_ID"]),
                    title: title,
                    teacher: first(item, keys: ["jsxm", "jsxx", "teacher", "JSXM"]),
                    className: first(item, keys: ["jxbmc", "bjmc", "class_name", "JXBMC"]),
                    credit: numberOrNil(first(item, keys: ["xf", "credit", "XF"])) ?? 0.0,
                    category: first(item, keys: ["kclbmc", "kklxmc", "category", "KCLBMC"]),
                    nature: first(item, keys: ["kcxzmc", "kcxz", "nature", "KCXZMC"]),
                    grade: grade,
                    score: score,
                    gradePoint: numberOrNil(first(item, keys: ["jd", "gradePoint", "grade_point", "JD"])),
                    gradeNature: first(item, keys: ["ksxz", "grade_nature", "KSXZ"]),
                    college: first(item, keys: ["kkbmmc", "college", "KKBMMC"])
                )
            )
        }

        let student = (dataObj["xsxx"] as? [String: Any])
            ?? (dataObj["student"] as? [String: Any])
            ?? (items.first as? [String: Any])

        return GradeSnapshot(
            xnm: xnm,
            term: term,
            fetchedAt: nowMillis,
            studentName: first(student, keys: ["xm", "studentName", "name", "XM"]),
            records: records
        ).withFallbackGradePoints()
    }

    public static func parseMultiTermJSON(
        data rawData: Data,
        fallbackTerm: TermSpec = TermCalculator.autoTerm(),
        nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) -> [GradeSnapshot] {
        guard let raw = try? JSONSerialization.jsonObject(with: rawData) as? [String: Any] else { return [] }
        return parseMultiTermJSON(raw: raw, fallbackTerm: fallbackTerm, nowMillis: nowMillis)
    }

    public static func parseMultiTermJSON(
        raw: [String: Any],
        fallbackTerm: TermSpec = TermCalculator.autoTerm(),
        nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) -> [GradeSnapshot] {
        let dataObj: [String: Any]
        if let dict = raw["data"] as? [String: Any] {
            dataObj = dict
        } else if let str = raw["data"] as? String,
                  let d = str.data(using: .utf8),
                  let dict = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            dataObj = dict
        } else {
            dataObj = raw
        }

        guard let items = findItems(in: dataObj) ?? findItems(in: raw), !items.isEmpty else { return [] }
        let topXnm = extractYear(first(raw, keys: ["xnm", "XNM"]))
            ?? extractYear(first(dataObj, keys: ["xnm", "XNM"]))
            ?? fallbackTerm.xnm
        let topTermRaw = first(raw, keys: ["xqm", "XQM", "term"]).isEmpty
            ? first(dataObj, keys: ["xqm", "XQM", "term"])
            : first(raw, keys: ["xqm", "XQM", "term"])
        let topTerm = topTermRaw.isEmpty ? fallbackTerm.term : termOf(topTermRaw)

        let globalStudent = (dataObj["xsxx"] as? [String: Any])
            ?? (dataObj["student"] as? [String: Any])
            ?? (items.first as? [String: Any])
        let globalStudentName = first(globalStudent, keys: ["xm", "studentName", "name", "XM"])

        var grouped: [TermSpec: [GradeRecord]] = [:]
        var namesByTerm: [TermSpec: String] = [:]

        for itemAny in items {
            guard let item = itemAny as? [String: Any] else { continue }
            let title = first(item, keys: ["kcmc", "courseName", "title", "KCMC"])
            if title.isEmpty { continue }

            let itemXnm = extractYear(first(item, keys: ["xnm", "XNM", "xnmmc", "XNMMC"])) ?? topXnm
            let itemTerm: Int
            let rawXqm = first(item, keys: ["xqm", "XQM", "term"])
            if !rawXqm.isEmpty {
                itemTerm = termOf(rawXqm)
            } else {
                let xqmmc = first(item, keys: ["xqmmc", "XQMMC"])
                if xqmmc == "2" { itemTerm = 2 }
                else if xqmmc == "3" { itemTerm = 3 }
                else if xqmmc == "1" { itemTerm = 1 }
                else { itemTerm = topTerm }
            }
            let spec = TermSpec(xnm: itemXnm, term: itemTerm)
            let grade = first(item, keys: ["cj", "grade", "CJ", "score"])
            let score = ["cj", "grade", "score", "CJ"].lazy.compactMap { numberOrNil(first(item, keys: [$0])) }.first
            grouped[spec, default: []].append(
                GradeRecord(
                    courseId: first(item, keys: ["kch_id", "kch", "course_id", "KCH", "KCH_ID"]),
                    title: title,
                    teacher: first(item, keys: ["jsxm", "jsxx", "teacher", "JSXM"]),
                    className: first(item, keys: ["jxbmc", "bjmc", "class_name", "JXBMC"]),
                    credit: numberOrNil(first(item, keys: ["xf", "credit", "XF"])) ?? 0.0,
                    category: first(item, keys: ["kclbmc", "kklxmc", "category", "KCLBMC"]),
                    nature: first(item, keys: ["kcxzmc", "kcxz", "nature", "KCXZMC"]),
                    grade: grade,
                    score: score,
                    gradePoint: numberOrNil(first(item, keys: ["jd", "gradePoint", "grade_point", "JD"])),
                    gradeNature: first(item, keys: ["ksxz", "grade_nature", "KSXZ"]),
                    college: first(item, keys: ["kkbmmc", "college", "KKBMMC"])
                )
            )
            if namesByTerm[spec] == nil {
                let itemName = first(item, keys: ["xm", "studentName", "name", "XM"])
                if !itemName.isEmpty { namesByTerm[spec] = itemName }
            }
        }

        return grouped
            .map { spec, records in
                GradeSnapshot(
                    xnm: spec.xnm,
                    term: spec.term,
                    fetchedAt: nowMillis,
                    studentName: namesByTerm[spec] ?? globalStudentName,
                    records: records
                ).withFallbackGradePoints()
            }
            .sorted { TermSpec(xnm: $0.xnm, term: $0.term).rank > TermSpec(xnm: $1.xnm, term: $1.term).rank }
    }

    public static func parseStudentFromGradeJSON(data rawData: Data) -> StudentInfo? {
        guard let raw = try? JSONSerialization.jsonObject(with: rawData) as? [String: Any] else { return nil }
        let dataObj: [String: Any]
        if let dict = raw["data"] as? [String: Any] {
            dataObj = dict
        } else if let str = raw["data"] as? String,
                  let d = str.data(using: .utf8),
                  let dict = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            dataObj = dict
        } else {
            dataObj = raw
        }
        let items = findItems(in: dataObj) ?? findItems(in: raw) ?? []
        let source = (dataObj["xsxx"] as? [String: Any])
            ?? (dataObj["student"] as? [String: Any])
            ?? (items.first as? [String: Any])
        guard let source else { return nil }
        let info = StudentInfo(
            name: first(source, keys: ["xm", "XM", "studentName", "name"]),
            studentId: first(source, keys: ["xh_id", "xh", "XH_ID", "XH", "studentId"]),
            className: first(source, keys: ["bj", "bjmc", "BJMC", "className"]),
            department: first(source, keys: ["jgmc", "JGMC", "yxmc", "YXMC"]),
            major: first(source, keys: ["zymc", "ZYMC", "zymcm", "ZYMCM"]),
            grade: first(source, keys: ["njdm_id", "NJDM_ID", "njmc", "NJMC"])
        )
        let hasAny = !info.name.isEmpty || !info.studentId.isEmpty || !info.className.isEmpty
            || !info.department.isEmpty || !info.major.isEmpty || !info.grade.isEmpty
        return hasAny ? info : nil
    }

    private static func extractYear(_ raw: String) -> Int? {
        guard let range = raw.range(of: #"\b20\d{2}\b"#, options: .regularExpression) else { return nil }
        return Int(raw[range])
    }

    public static func parseHTML(html: String, xnm: Int, term: Int, nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> GradeSnapshot? {
        if html.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return nil }
        let tables = extractMatches(pattern: "<table\\b[^>]*>([\\s\\S]*?)</table>", in: html)
        var bestRecords: [GradeRecord]?
        var bestColCount = -1

        for tableHTML in tables {
            guard let parsed = parseTableHTML(tableHTML) else { continue }
            if bestRecords == nil
                || parsed.records.count > (bestRecords?.count ?? 0)
                || (parsed.records.count == bestRecords?.count && parsed.colCount > bestColCount) {
                bestRecords = parsed.records
                bestColCount = parsed.colCount
            }
        }
        guard let records = bestRecords else { return nil }
        return GradeSnapshot(
            xnm: xnm,
            term: (1...3).contains(term) ? term : termOf(String(term)),
            fetchedAt: nowMillis,
            records: records
        ).withFallbackGradePoints()
    }

    private struct Cell {
        let isHeader: Bool
        let text: String
        let colspan: Int
        let rowspan: Int
    }

    private struct Marker {
        let column: GradeColumn?
        let grouped: Bool
    }

    private static func parseTableHTML(_ tableHTML: String) -> (records: [GradeRecord], colCount: Int)? {
        let rowStrings = extractMatches(pattern: "<tr\\b[^>]*>([\\s\\S]*?)</tr>", in: tableHTML)
        guard !rowStrings.isEmpty else { return nil }
        let rows: [[Cell]] = rowStrings.map { parseCells(in: $0) }.filter { !$0.isEmpty }
        guard !rows.isEmpty else { return nil }

        var grid: [[Marker?]] = []
        var started = false
        var lastHeaderRow = -1

        for (rowIndex, cells) in rows.enumerated() {
            if rowIndex > 5 { break }
            let cols = cells.map { columnOf($0.text) }
            let headerLike = cells.contains(where: \.isHeader) || cols.contains(where: { $0 != nil })
            if !headerLike {
                if started { break }
                continue
            }
            if started && gridHasRequiredColumns(grid) && cols.allSatisfy({ $0 == nil }) { break }

            started = true
            lastHeaderRow = rowIndex
            ensureGridCell(&grid, row: rowIndex, col: 0)
            var colIndex = 0
            for (cellIdx, cell) in cells.enumerated() {
                while colIndex < grid[rowIndex].count && grid[rowIndex][colIndex]?.grouped == false {
                    colIndex += 1
                }
                for r in rowIndex..<(rowIndex + cell.rowspan) {
                    for c in colIndex..<(colIndex + cell.colspan) {
                        ensureGridCell(&grid, row: r, col: c)
                        let existing = grid[r][c]
                        if existing == nil || existing?.grouped == true {
                            grid[r][c] = Marker(column: cols[cellIdx], grouped: cell.colspan > 1)
                        }
                    }
                }
                colIndex += cell.colspan
            }
        }

        guard gridHasRequiredColumns(grid) else { return nil }
        var mapped: [Int: GradeColumn] = [:]
        for row in grid.reversed() {
            for (index, marker) in row.enumerated() {
                if let col = marker?.column, mapped[index] == nil {
                    mapped[index] = col
                }
            }
        }

        var records: [GradeRecord] = []
        for row in rows.dropFirst(lastHeaderRow + 1) {
            var values: [GradeColumn: String] = [:]
            var colIndex = 0
            for cell in row {
                if let column = mapped[colIndex] {
                    let val = cleanText(cell.text)
                    if !val.isEmpty || column == .grade {
                        values[column] = val
                    }
                }
                colIndex += cell.colspan
            }
            let title = values[.title] ?? ""
            if title.isEmpty || isSummaryRow(title) { continue }
            let grade = values[.grade] ?? ""
            records.append(
                GradeRecord(
                    courseId: values[.courseId] ?? "",
                    title: title,
                    teacher: values[.teacher] ?? "",
                    className: values[.className] ?? "",
                    credit: numberOrNil(values[.credit] ?? "") ?? 0.0,
                    category: values[.category] ?? "",
                    nature: values[.nature] ?? "",
                    grade: grade,
                    score: numberOrNil(grade),
                    gradePoint: numberOrNil(values[.gradePoint] ?? ""),
                    gradeNature: values[.gradeNature] ?? "",
                    college: values[.college] ?? ""
                )
            )
        }
        return (records, mapped.count)
    }

    private static func parseCells(in rowHTML: String) -> [Cell] {
        guard let regex = try? NSRegularExpression(pattern: "<(th|td)\\b([^>]*)>([\\s\\S]*?)</\\1>", options: [.caseInsensitive]) else {
            return []
        }
        let ns = rowHTML as NSString
        return regex.matches(in: rowHTML, range: NSRange(location: 0, length: ns.length)).map { match in
            let tag = ns.substring(with: match.range(at: 1)).lowercased()
            let attrs = ns.substring(with: match.range(at: 2))
            let inner = ns.substring(with: match.range(at: 3))
            return Cell(
                isHeader: tag == "th",
                text: stripTags(inner),
                colspan: spanAttr("colspan", in: attrs),
                rowspan: spanAttr("rowspan", in: attrs)
            )
        }
    }

    private static func spanAttr(_ name: String, in attrs: String) -> Int {
        guard let regex = try? NSRegularExpression(pattern: "\(name)\\s*=\\s*[\"']?(\\d+)", options: [.caseInsensitive]) else { return 1 }
        let ns = attrs as NSString
        guard let m = regex.firstMatch(in: attrs, range: NSRange(location: 0, length: ns.length)),
              let val = Int(ns.substring(with: m.range(at: 1))) else { return 1 }
        return min(max(val, 1), 50)
    }

    private static func ensureGridCell(_ grid: inout [[Marker?]], row: Int, col: Int) {
        while grid.count <= row { grid.append([]) }
        while grid[row].count <= col { grid[row].append(nil) }
    }

    private static func gridHasRequiredColumns(_ grid: [[Marker?]]) -> Bool {
        let cols = Set(grid.flatMap { $0 }.compactMap { $0?.column })
        return cols.contains(.title) && cols.contains(.grade)
    }

    private static func columnOf(_ text: String) -> GradeColumn? {
        let t = compactHeader(text)
        if t.hasPrefix("课程名称") || t.hasPrefix("课程名") || ["课程", "科目名称", "名称", "kcmc", "coursename"].contains(t) { return .title }
        if ["课程编号", "课程代码", "编号", "kch", "kch_id", "courseid"].contains(t) { return .courseId }
        if ["学分", "课程学分", "xf", "credit"].contains(t) { return .credit }
        if ["考试性质", "考试方式", "考核方式", "成绩性质", "ksxz", "gradenature"].contains(t) { return .gradeNature }
        if ["绩点", "学分绩点", "课程绩点", "jd", "gradepoint"].contains(t) { return .gradePoint }
        if ["成绩", "课程成绩", "分数", "百分制成绩", "cj", "grade", "score"].contains(t) { return .grade }
        if t.hasPrefix("课程性质") || t.hasPrefix("必修/选修") || ["课程属性", "性质", "必修选修", "kcxzmc", "kcxz", "nature"].contains(t) { return .nature }
        if ["课程类别", "课程分类", "课程类型", "类别", "kclbmc", "kklxmc", "category"].contains(t) { return .category }
        if ["任课教师", "授课教师", "教师姓名", "教师", "jsxm", "teacher"].contains(t) { return .teacher }
        if ["教学班", "班级名称", "班级", "jxbmc", "bjmc", "classname"].contains(t) { return .className }
        if ["开课学院", "开课院系", "学院", "kkbmmc", "college"].contains(t) { return .college }
        return nil
    }

    private static func isSummaryRow(_ title: String) -> Bool {
        ["合计", "总计", "平均", "加权平均", "学分合计", "绩点合计", "课程名称", "课程名"].contains(compactHeader(title))
    }

    private static func compactHeader(_ raw: String) -> String {
        cleanText(raw)
            .lowercased()
            .replacingOccurrences(of: "[\\s:：()（）]+", with: "", options: .regularExpression)
    }

    private static func findItems(in data: [String: Any], depth: Int = 0) -> [Any]? {
        if depth > 4 { return nil }
        for key in ["items", "rows", "list", "cjList"] {
            if let arr = data[key] as? [Any] { return arr }
        }
        for value in data.values {
            if let dict = value as? [String: Any], let found = findItems(in: dict, depth: depth + 1) {
                return found
            }
        }
        return nil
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

    private static func first(_ dict: [String: Any]?, keys: [String]) -> String {
        guard let dict else { return "" }
        for key in keys {
            guard let raw = dict[key], !(raw is NSNull) else { continue }
            let val = cleanText(String(describing: raw))
            if !val.isEmpty { return val }
        }
        return ""
    }

    private static func cleanText(_ raw: String) -> String {
        let trimmed = raw.precomposedStringWithCompatibilityMapping
            .replacingOccurrences(of: "\u{00A0}", with: " ")
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed == "null" ? "" : trimmed
    }

    private static func numberOrNil(_ raw: String) -> Double? {
        var text = cleanText(raw)
        if text.hasSuffix("分") { text.removeLast() }
        guard let value = Double(text), value.isFinite else { return nil }
        return value
    }

    private static func stripTags(_ html: String) -> String {
        html.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func extractMatches(pattern: String, in text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return [] }
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).map {
            ns.substring(with: $0.range)
        }
    }
}

private extension GradeSnapshot {
    func withFallbackGradePoints() -> GradeSnapshot {
        if records.contains(where: { $0.gradePoint != nil }) { return self }
        let hasNumeric = records.contains { record in
            guard let score = record.score, (0.0...100.0).contains(score) else { return false }
            return !isLetterGradeRecord(record)
        }
        guard hasNumeric else { return self }
        let updated = records.map { record -> GradeRecord in
            guard let score = record.score, (0.0...100.0).contains(score), !isLetterGradeRecord(record) else {
                return record
            }
            var copy = record
            copy.gradePoint = score < 60.0 ? 0.0 : (score - 50.0) / 10.0
            return copy
        }
        return GradeSnapshot(
            xnm: xnm,
            term: term,
            fetchedAt: fetchedAt,
            studentName: studentName,
            records: updated,
            usedFallbackGradePoint: true
        )
    }

    func isLetterGradeRecord(_ record: GradeRecord) -> Bool {
        ["等级制", "五级制", "两级制", "等级考核"].contains { record.gradeNature.contains($0) }
    }
}
