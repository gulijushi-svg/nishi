import Foundation

public enum NoticeFormat {
    private static let shanghaiTimeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current

    public static func stripHtml(_ raw: String) -> String {
        NishiRollout.execute(
            .xuexitong,
            native: { stripHtmlNative(raw) },
            generated: { NishiXuexitong.stripHtmlNotice(raw) }
        )
    }

    internal static func stripHtmlNative(_ raw: String) -> String {
        if raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "" }
        var text = raw
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
            .replacingOccurrences(of: "(?i)<br\\s*/?>", with: "\n", options: .regularExpression)
            .replacingOccurrences(of: "(?i)</p\\s*>", with: "\n", options: .regularExpression)
            .replacingOccurrences(of: "(?i)</div\\s*>", with: "\n", options: .regularExpression)
            .replacingOccurrences(of: "(?i)<script[\\s\\S]*?</script>", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "(?i)<style[\\s\\S]*?</style>", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&apos;", with: "'")
            .replacingOccurrences(of: "&amp;", with: "&")

        if let regex = try? NSRegularExpression(pattern: "&#(\\d+);") {
            let ns = text as NSString
            let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).reversed()
            for m in matches {
                if let code = Int(ns.substring(with: m.range(at: 1))),
                   let scalar = UnicodeScalar(code) {
                    text = (text as NSString).replacingCharacters(in: m.range, with: String(Character(scalar)))
                }
            }
        }

        return text
            .components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .joined(separator: "\n")
            .replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public static func classify(title: String, content: String) -> NoticeCategory {
        NishiRollout.execute(
            .xuexitong,
            native: { classifyNative(title: title, content: content) },
            generated: { NoticeRolloutBridge.toNativeCategory(NishiXuexitong.classify(title, content)) }
        )
    }

    internal static func classifyNative(title: String, content: String) -> NoticeCategory {
        let text = "\(title)\n\(content)"
        if text.range(of: "签到|手势签到|位置签到|签到码|扫码签到", options: .regularExpression) != nil {
            return .signin
        }
        if text.range(of: "作业|测验|测试|实验报告|提交|截止|习题|考试|小组任务", options: .regularExpression) != nil {
            return .homework
        }
        if text.range(of: "公告|通知|调课|停课|补课|讲座|活动|课程安排|课件|资料|附件|安装方法|学习资料", options: .regularExpression) != nil {
            return .announcement
        }
        return .other
    }

    public static func extractDeadline(title: String, content: String) -> String? {
        NishiRollout.execute(
            .xuexitong,
            native: { extractDeadlineNative(title: title, content: content) },
            generated: { NishiXuexitong.extractDeadline(title, content) }
        )
    }

    internal static func extractDeadlineNative(title: String, content: String) -> String? {
        let text = "\(title)\n\(content)"
        let patterns = [
            "(?:截止|结束)时间[：:\\s]*([^\\n，。；;]{1,28})",
            "截止(?:时间|日期)?[：:\\s]*([^\\n，。；;]{1,28})",
            "(?:请)?于\\s*([^\\n，。；;]{1,24}?)\\s*(?:前|之前)",
            "([本今明后]?周[一二三四五六日天]\\s*(?:\\d{1,2}[:：]\\d{2})?)",
            "(\\d{1,2}月\\d{1,2}日(?:\\s*\\d{1,2}[:：]\\d{2})?)",
        ]
        for pattern in patterns {
            guard let regex = try? NSRegularExpression(pattern: pattern) else { continue }
            let ns = text as NSString
            if let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) {
                let raw = ns.substring(with: m.range(at: 1))
                    .trimmingCharacters(in: CharacterSet(charactersIn: " ：:，,。；;\t"))
                if !raw.isEmpty { return String(raw.prefix(28)) }
            }
        }
        return nil
    }

    public static func parseTime(_ raw: String, now: Date = Date()) -> Int64 {
        let nowMillis = Int64(now.timeIntervalSince1970 * 1000)
        return NishiRollout.execute(
            .xuexitong,
            native: { parseTimeNative(raw, now: now) },
            generated: { NishiXuexitong.parseTime(raw, nowMillis) }
        )
    }

    internal static func parseTimeNative(_ raw: String, now: Date = Date()) -> Int64 {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return 0 }
        let fullFormats = [
            "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm",
            "yyyy/MM/dd HH:mm:ss", "yyyy/MM/dd HH:mm",
            "yyyy-MM-dd", "yyyy/MM/dd",
        ]
        for format in fullFormats {
            let df = formatter(format)
            if let d = df.date(from: text) {
                return Int64(d.timeIntervalSince1970 * 1000)
            }
        }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = shanghaiTimeZone
        let currentYear = cal.component(.year, from: now)
        for format in ["MM-dd HH:mm", "MM/dd HH:mm", "M月d日 HH:mm", "MM-dd", "MM/dd", "M月d日"] {
            let df = formatter(format)
            df.defaultDate = cal.date(from: DateComponents(year: currentYear, month: 1, day: 1))
            if var d = df.date(from: text) {
                if let cutoff = cal.date(byAdding: .day, value: 30, to: now), d > cutoff {
                    d = cal.date(byAdding: .year, value: -1, to: d) ?? d
                }
                return Int64(d.timeIntervalSince1970 * 1000)
            }
        }
        return 0
    }

    public static func relativeTime(_ millis: Int64, nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> String {
        NishiRollout.execute(
            .xuexitong,
            native: { relativeTimeNative(millis, nowMillis: nowMillis) },
            generated: { NishiXuexitong.relativeTime(millis, nowMillis) }
        )
    }

    internal static func relativeTimeNative(_ millis: Int64, nowMillis: Int64) -> String {
        if millis <= 0 { return "" }
        let diff = nowMillis - millis
        let date = Date(timeIntervalSince1970: Double(millis) / 1000.0)
        if diff < 0 { return formatter("M月d日 HH:mm").string(from: date) }
        let minutes = diff / 60_000
        if minutes < 1 { return "刚刚" }
        if minutes < 60 { return "\(minutes)分钟前" }
        if minutes < 24 * 60 { return "\(minutes / 60)小时前" }
        if minutes < 48 * 60 { return "昨天 " + formatter("HH:mm").string(from: date) }
        if minutes < 7 * 24 * 60 { return "\(minutes / (24 * 60))天前" }
        return formatter("M月d日").string(from: date)
    }

    public static func cleanTitle(_ title: String, category: NoticeCategory) -> String {
        NishiRollout.execute(
            .xuexitong,
            native: { cleanTitleNative(title, category: category) },
            generated: { NishiXuexitong.cleanTitle(title, NoticeRolloutBridge.toGeneratedCategory(category)) }
        )
    }

    internal static func cleanTitleNative(_ title: String, category: NoticeCategory) -> String {
        let text = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return "" }
        let stripped = text
            .replacingOccurrences(of: "^\\s*[\\[【]\\s*(作业|签到|公告|通知|测验|考试)\\s*[\\]】]\\s*[:：]?\\s*", with: "", options: .regularExpression)
            .replacingOccurrences(of: "^\\s*(作业|签到|公告|通知|测验|考试)\\s*[:：]\\s*", with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return stripped.isEmpty ? text : stripped
    }

    private static func formatter(_ pattern: String) -> DateFormatter {
        let df = DateFormatter()
        df.locale = Locale(identifier: "zh_CN")
        df.timeZone = shanghaiTimeZone
        df.dateFormat = pattern
        return df
    }
}

public enum NoticeExtract {
    private static let shanghaiZone = TimeZone(identifier: "Asia/Shanghai") ?? .current

    public static func statusOf(deadline: Int64?, nowMillis: Int64) -> TaskStatus {
        NishiRollout.execute(
            .xuexitong,
            native: { statusOfNative(deadline: deadline, nowMillis: nowMillis) },
            generated: { NoticeRolloutBridge.toNativeTaskStatus(NishiXuexitong.statusOf(deadline, nowMillis)) }
        )
    }

    private static func statusOfNative(deadline: Int64?, nowMillis: Int64) -> TaskStatus {
        guard let deadline else { return .undated }
        if deadline < nowMillis { return .closed }
        if deadline - nowMillis <= 24 * 3_600_000 { return .urgent }
        return .open
    }

    public static func buildTasks(
        notices: [XuexitongNotice],
        nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) -> [TaskItem] {
        NishiRollout.execute(
            .xuexitong,
            native: { buildTasksNative(notices: notices, nowMillis: nowMillis) },
            generated: {
                NishiXuexitong.buildTasks(notices.map(NoticeRolloutBridge.toGeneratedNotice), nowMillis)
                    .map(NoticeRolloutBridge.toNativeTaskItem)
            }
        )
    }

    private static func buildTasksNative(
        notices: [XuexitongNotice],
        nowMillis: Int64
    ) -> [TaskItem] {
        var groupOrder: [String] = []
        var groups: [String: [XuexitongNotice]] = [:]

        for notice in notices {
            guard kindOf(notice) != nil else { continue }
            let taskRef = taskRefOf(notice)
            let course = firstGroup("(?m)^课程名称\\s*[:：]\\s*(.+)$", in: notice.content)
            let hwName = firstGroup("(?m)^(?:作业名称|作业标题)\\s*[:：]\\s*(.+)$", in: notice.content)
            let examName = firstGroup("(?m)^(?:考试名称|试卷名称)\\s*[:：]\\s*(.+)$", in: notice.content)
            let name = !hwName.isEmpty ? hwName : (!examName.isEmpty ? examName : notice.attachmentName)

            let key: String
            if !taskRef.isEmpty {
                key = "t:\(taskRef)"
            } else if !course.isEmpty && !name.isEmpty {
                key = "c:\(course)|\(name)"
            } else {
                key = "n:\(notice.id)"
            }
            if groups[key] == nil { groupOrder.append(key) }
            groups[key, default: []].append(notice)
        }

        return groupOrder.compactMap { key -> TaskItem? in
            guard let list = groups[key] else { return nil }
            let sorted = list.sorted { $0.timeMillis > $1.timeMillis }
            guard let latest = sorted.first else { return nil }
            let kind = kindOf(latest) ?? .homework
            let course = sorted.lazy.map { firstGroup("(?m)^课程名称\\s*[:：]\\s*(.+)$", in: $0.content) }.first { !$0.isEmpty } ?? ""
            let nameFromBody = sorted.lazy.map { n -> String in
                let hw = firstGroup("(?m)^(?:作业名称|作业标题)\\s*[:：]\\s*(.+)$", in: n.content)
                return hw.isEmpty ? firstGroup("(?m)^(?:考试名称|试卷名称)\\s*[:：]\\s*(.+)$", in: n.content) : hw
            }.first { !$0.isEmpty }
            let title = (nameFromBody ?? (!latest.attachmentName.isEmpty ? latest.attachmentName : NoticeFormat.cleanTitleNative(latest.title, category: latest.category)))
                .trimmingCharacters(in: .whitespacesAndNewlines)

            let (deadline, estimated) = deadlineOf(sorted)
            let notSubmitted = sorted.contains { $0.content.contains("仍未提交") || $0.content.contains("未提交") }
            let windowDays = (deadline != nil && latest.timeMillis > 0) ? ((deadline! - latest.timeMillis) / 86_400_000) : 0

            return TaskItem(
                key: key,
                kind: kind,
                courseName: course,
                title: title.isEmpty ? latest.title : title,
                deadlineMillis: deadline,
                deadlineEstimated: estimated && deadline != nil,
                status: statusOfNative(deadline: deadline, nowMillis: nowMillis),
                submitState: notSubmitted ? .notSubmitted : .unknown,
                reminderCount: list.count,
                latest: latest,
                longWindow: windowDays > 30
            )
        }.sorted { a, b in
            let rA = statusRank(a.status), rB = statusRank(b.status)
            if rA != rB { return rA < rB }
            if a.longWindow != b.longWindow { return !a.longWindow && b.longWindow }
            let dA = a.deadlineMillis ?? Int64.max, dB = b.deadlineMillis ?? Int64.max
            if dA != dB { return dA < dB }
            return a.latest.timeMillis > b.latest.timeMillis
        }
    }

    public static func buildChanges(notices: [XuexitongNotice], now: Date = Date()) -> [ScheduleChange] {
        let nowMillis = Int64(now.timeIntervalSince1970 * 1000)
        return NishiRollout.execute(
            .xuexitong,
            native: { buildChangesNative(notices: notices, now: now) },
            generated: {
                NishiXuexitong.buildChanges(notices.map(NoticeRolloutBridge.toGeneratedNotice), nowMillis)
                    .map(NoticeRolloutBridge.toNativeScheduleChange)
            }
        )
    }

    private static func buildChangesNative(notices: [XuexitongNotice], now: Date) -> [ScheduleChange] {
        var result: [ScheduleChange] = []
        for notice in notices {
            let text = notice.content
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { continue }
            let isChange = text.range(of: "调课|停课|补课|互调|课程调整|上课时间调整|调整到", options: .regularExpression) != nil
                || notice.title.range(of: "调课|停课|补课|调整", options: .regularExpression) != nil
            if !isChange { continue }

            let ref = notice.timeMillis > 0 ? Date(timeIntervalSince1970: Double(notice.timeMillis) / 1000.0) : now
            let course = firstGroup("(?m)^课程名称\\s*[:：]\\s*(.+)$", in: text)
                .ifEmpty { firstGroup("《([^》]{2,20})》", in: notice.title) }
                .ifEmpty { firstGroup("《([^》]{2,20})》", in: text) }

            let place = firstGroup("(?:地点在|教室在|地点为|地点|教室|在)\\s*([^\\s，。；,;]{2,20}?(?:楼|室|馆|中心)[A-Za-z]?\\d{0,4})", in: text)
                .ifEmpty { firstGroup("([A-Za-z]{0,3}\\d{2,4}\\s*实验室)", in: text) }

            let excerpt = text.components(separatedBy: "\n")
                .first { $0.range(of: "调课|停课|调整|互调", options: .regularExpression) != nil }?
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .prefix(60)
                .description ?? ""

            if text.contains("互调") {
                result.append(ScheduleChange(noticeId: notice.id, courseName: course, kind: .swap, toDate: nil, toStartPeriod: nil, toEndPeriod: nil, fromStartPeriod: nil, fromEndPeriod: nil, place: place, excerpt: excerpt, notice: notice))
                continue
            }
            if text.range(of: "停课|不上课|暂停上课|取消", options: .regularExpression) != nil
                && text.range(of: "调整到|调到|改为", options: .regularExpression) == nil {
                result.append(ScheduleChange(noticeId: notice.id, courseName: course, kind: .cancel, toDate: nil, toStartPeriod: nil, toEndPeriod: nil, fromStartPeriod: nil, fromEndPeriod: nil, place: place, excerpt: excerpt, notice: notice))
                continue
            }

            let movePart = firstGroup("(?:调整到|调到|改到|改为|改在|移至|换到)(.*)", in: text)
            let target = movePart.isEmpty ? text : movePart
            let targetDate = dateOf(target, ref: ref) ?? dateOf(text, ref: ref)
            let targetPeriods = periodsOf(firstGroup("([0-9][0-9.、,，\\-]*)\\s*节", in: target))
                ?? periodsOf(firstGroup("(?:上午|下午|晚上)\\s*([0-9][0-9.、,，\\-]*)\\s*节", in: target))
            let before = text.components(separatedBy: "调整到").first ?? text
            let fromPeriods = periodsOf(firstGroup("(?:上午|下午|晚上)\\s*([0-9][0-9.、,，\\-]*)\\s*节", in: before))

            let kind: ChangeKind = (targetDate != nil && targetPeriods != nil) ? .move : .syncHint
            result.append(
                ScheduleChange(
                    noticeId: notice.id,
                    courseName: course,
                    kind: kind,
                    toDate: kind == .move ? targetDate : nil,
                    toStartPeriod: kind == .move ? targetPeriods?.0 : nil,
                    toEndPeriod: kind == .move ? targetPeriods?.1 : nil,
                    fromStartPeriod: fromPeriods?.0,
                    fromEndPeriod: fromPeriods?.1,
                    place: place,
                    excerpt: excerpt,
                    notice: notice
                )
            )
        }
        return result.sorted { $0.notice.timeMillis > $1.notice.timeMillis }
    }

    private static func kindOf(_ notice: XuexitongNotice) -> TaskKind? {
        switch notice.attachmentKind {
        case "work": return .homework
        case "exam": return .exam
        default: return nil
        }
    }

    private static func taskRefOf(_ notice: XuexitongNotice) -> String {
        guard let range = notice.attachmentUrl.range(of: "taskrefId=") else { return "" }
        let rest = String(notice.attachmentUrl[range.upperBound...])
        return rest.split(whereSeparator: { $0 == "&" || $0 == "#" }).first.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? ""
    }

    private static func deadlineOf(_ notices: [XuexitongNotice]) -> (Int64?, Bool) {
        for notice in notices {
            let explicit = firstGroup("(?:结束时间|截止时间|截止日期)\\s*[:：]\\s*(\\d{4}-\\d{2}-\\d{2}\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)", in: notice.content)
            if !explicit.isEmpty, let ms = parseDateTime(explicit) { return (ms, false) }
            let examEnd = secondGroup("考试时间\\s*[:：]\\s*((?:\\d{4}-)?\\d{2}-\\d{2}\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)\\s*(?:至|到|—|－|-)\\s*((?:\\d{4}-)?\\d{2}-\\d{2}\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)", in: notice.content)
            if !examEnd.isEmpty, let ms = parseDateTime(examEnd, refMillis: notice.timeMillis) { return (ms, false) }
        }
        for notice in notices {
            guard let regex = try? NSRegularExpression(pattern: "还有\\s*(?:(\\d{1,3})\\s*个?\\s*小时)?\\s*(?:(\\d{1,2})\\s*分(?:钟)?)?\\s*就要结束") else { continue }
            let ns = notice.content as NSString
            guard let m = regex.firstMatch(in: notice.content, range: NSRange(location: 0, length: ns.length)) else { continue }
            let h = m.range(at: 1).location != NSNotFound ? (Int(ns.substring(with: m.range(at: 1))) ?? 0) : 0
            let min = m.range(at: 2).location != NSNotFound ? (Int(ns.substring(with: m.range(at: 2))) ?? 0) : 0
            if (h > 0 || min > 0) && notice.timeMillis > 0 {
                return (notice.timeMillis + Int64(h) * 3_600_000 + Int64(min) * 60_000, true)
            }
        }
        return (nil, false)
    }

    private static func parseDateTime(_ raw: String, refMillis: Int64 = 0) -> Int64? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for p in ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm"] {
            let df = DateFormatter()
            df.locale = Locale(identifier: "zh_CN")
            df.timeZone = shanghaiZone
            df.dateFormat = p
            if let d = df.date(from: text) { return Int64(d.timeIntervalSince1970 * 1000) }
        }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = shanghaiZone
        let refDate = refMillis > 0 ? Date(timeIntervalSince1970: Double(refMillis) / 1000.0) : Date()
        let year = cal.component(.year, from: refDate)
        for p in ["MM-dd HH:mm:ss", "MM-dd HH:mm"] {
            let df = DateFormatter()
            df.locale = Locale(identifier: "zh_CN")
            df.timeZone = shanghaiZone
            df.dateFormat = p
            df.defaultDate = cal.date(from: DateComponents(year: year, month: 1, day: 1))
            if let d = df.date(from: text) {
                var ms = Int64(d.timeIntervalSince1970 * 1000)
                if refMillis > 0 && ms < refMillis - 60 * 86_400_000 {
                    if let nextYear = cal.date(byAdding: .year, value: 1, to: d) {
                        ms = Int64(nextYear.timeIntervalSince1970 * 1000)
                    }
                }
                return ms
            }
        }
        return nil
    }

    private static func periodsOf(_ raw: String) -> (Int, Int)? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        let digits = text.filter(\.isNumber)
        if digits.isEmpty { return nil }
        if text.contains(where: { "-、,，.".contains($0) }) {
            let parts = text.components(separatedBy: CharacterSet(charactersIn: "-、,，.")).compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
            if let lo = parts.min(), let hi = parts.max(), !parts.isEmpty { return (lo, hi) }
        }
        // Recognize period 13 before splitting compact lists such as "345".
        if digits == "13" { return (13, 13) }
        if digits.count >= 2 {
            let nums = digits.compactMap { Int(String($0)) }.filter { (1...13).contains($0) }
            if nums.count >= 2, let lo = nums.min(), let hi = nums.max() { return (lo, hi) }
        }
        if let single = Int(digits), (1...13).contains(single) { return (single, single) }
        return nil
    }

    private static func dateOf(_ text: String, ref: Date) -> Date? {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = shanghaiZone
        let refDay = cal.startOfDay(for: ref)

        if let regex = try? NSRegularExpression(pattern: "(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*[日号]") {
            let ns = text as NSString
            if let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
               let month = Int(ns.substring(with: m.range(at: 1))),
               let day = Int(ns.substring(with: m.range(at: 2))) {
                let year = cal.component(.year, from: ref)
                if var date = cal.date(from: DateComponents(year: year, month: month, day: day)) {
                    if let pastCutoff = cal.date(byAdding: .day, value: -180, to: refDay), date < pastCutoff {
                        date = cal.date(byAdding: .year, value: 1, to: date) ?? date
                    }
                    return date
                }
            }
        }

        if text.contains("今天") || text.contains("今日") { return refDay }
        if text.contains("明天") || text.contains("明日") { return cal.date(byAdding: .day, value: 1, to: refDay) }
        if text.contains("后天") { return cal.date(byAdding: .day, value: 2, to: refDay) }

        if let regex = try? NSRegularExpression(pattern: "(本周|这周|下周|周|星期|礼拜)\\s*([一二三四五六日天])") {
            let ns = text as NSString
            if let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) {
                let prefix = ns.substring(with: m.range(at: 1))
                let ch = ns.substring(with: m.range(at: 2)).first ?? "一"
                let targetMap: [Character: Int] = ["一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6]
                let target = targetMap[ch] ?? 7
                let current = TermCalculator.isoWeekday(of: refDay)
                let delta = (target - current + 7) % 7
                let addDays = (prefix == "下周") ? (delta == 0 ? 7 : delta + 7) : delta
                return cal.date(byAdding: .day, value: addDays, to: refDay)
            }
        }
        return nil
    }

    private static func statusRank(_ status: TaskStatus) -> Int {
        switch status {
        case .urgent: return 0
        case .open: return 1
        case .undated: return 3
        case .closed: return 4
        }
    }

    private static func firstGroup(_ pattern: String, in text: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return "" }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound else { return "" }
        return ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func secondGroup(_ pattern: String, in text: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return "" }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              m.numberOfRanges > 2, m.range(at: 2).location != NSNotFound else { return "" }
        return ns.substring(with: m.range(at: 2)).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

public enum NoticeMerge {
    public static func merge(
        fetched: [XuexitongNotice],
        old: [XuexitongNotice],
        locallyRead: Set<String>,
        firstBaseline: Bool,
        limit: Int = 200
    ) -> NoticeMergeResult {
        NishiRollout.execute(
            .xuexitong,
            native: {
                mergeNative(
                    fetched: fetched,
                    old: old,
                    locallyRead: locallyRead,
                    firstBaseline: firstBaseline,
                    limit: limit
                )
            },
            generated: {
                let merged = NishiXuexitong.mergeNotices(
                    fetched.map(NoticeRolloutBridge.toGeneratedNotice),
                    old.map(NoticeRolloutBridge.toGeneratedNotice),
                    locallyRead,
                    firstBaseline,
                    limit,
                    []
                )
                return NoticeMergeResult(
                    notices: merged.notices.map(NoticeRolloutBridge.toNativeNotice),
                    newUnread: merged.newUnread.map(NoticeRolloutBridge.toNativeNotice),
                    unreadCount: merged.unreadCount
                )
            }
        )
    }

    private static func mergeNative(
        fetched: [XuexitongNotice],
        old: [XuexitongNotice],
        locallyRead: Set<String>,
        firstBaseline: Bool,
        limit: Int
    ) -> NoticeMergeResult {
        let oldIds = Set(old.map(\.id))
        let fetchedIds = Set(fetched.map(\.id))
        let combined = fetched + old.filter { !fetchedIds.contains($0.id) }
        let merged = Array(
            combined.sorted {
                if $0.timeMillis != $1.timeMillis { return $0.timeMillis > $1.timeMillis }
                return $0.id < $1.id
            }.prefix(limit)
        )
        let newUnread = firstBaseline
            ? []
            : fetched.filter { $0.serverUnread && !oldIds.contains($0.id) && !locallyRead.contains($0.id) }
        return NoticeMergeResult(
            notices: merged,
            newUnread: newUnread,
            unreadCount: merged.filter { $0.serverUnread && !locallyRead.contains($0.id) }.count
        )
    }
}

private extension String {
    func ifEmpty(_ fallback: () -> String) -> String {
        isEmpty ? fallback() : self
    }
}

private enum NoticeRolloutBridge {
    private static let shanghaiTimeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current

    static func toNativeCategory(_ category: NishiXuexitong.NoticeCategory) -> NoticeCategory {
        switch category {
        case .homework: return .homework
        case .signin: return .signin
        case .announcement: return .announcement
        case .other: return .other
        }
    }

    static func toGeneratedCategory(_ category: NoticeCategory) -> NishiXuexitong.NoticeCategory {
        switch category {
        case .homework: return .homework
        case .signin: return .signin
        case .announcement: return .announcement
        case .other: return .other
        }
    }

    static func toNativeTaskKind(_ kind: NishiXuexitong.TaskKind) -> TaskKind {
        switch kind {
        case .homework: return .homework
        case .exam: return .exam
        }
    }

    static func toNativeTaskStatus(_ status: NishiXuexitong.TaskStatus) -> TaskStatus {
        switch status {
        case .urgent: return .urgent
        case .open: return .open
        case .closed: return .closed
        case .undated: return .undated
        }
    }

    static func toNativeSubmitState(_ state: NishiXuexitong.SubmitState) -> SubmitState {
        switch state {
        case .unknown: return .unknown
        case .notSubmitted: return .notSubmitted
        }
    }

    static func toNativeChangeKind(_ kind: NishiXuexitong.ChangeKind) -> ChangeKind {
        switch kind {
        case .move: return .move
        case .swap: return .swap
        case .cancel: return .cancel
        case .syncHint: return .syncHint
        }
    }

    static func toGeneratedNotice(_ notice: XuexitongNotice) -> NishiXuexitong.XuexitongNotice {
        NishiXuexitong.XuexitongNotice(
            id: notice.id,
            title: notice.title,
            content: notice.content,
            sender: notice.sender,
            timeText: notice.timeText,
            timeMillis: notice.timeMillis,
            serverUnread: notice.serverUnread,
            category: toGeneratedCategory(notice.category),
            deadline: notice.deadline,
            attachmentName: notice.attachmentName,
            attachmentUrl: notice.attachmentUrl,
            attachmentKind: notice.attachmentKind,
            attachmentSize: notice.attachmentSize
        )
    }

    static func toNativeNotice(_ notice: NishiXuexitong.XuexitongNotice) -> XuexitongNotice {
        XuexitongNotice(
            id: notice.id,
            title: notice.title,
            content: notice.content,
            sender: notice.sender,
            timeText: notice.timeText,
            timeMillis: notice.timeMillis,
            serverUnread: notice.serverUnread,
            category: toNativeCategory(notice.category),
            deadline: notice.deadline,
            attachmentName: notice.attachmentName,
            attachmentUrl: notice.attachmentUrl,
            attachmentKind: notice.attachmentKind,
            attachmentSize: notice.attachmentSize
        )
    }

    static func toNativeTaskItem(_ task: NishiXuexitong.TaskItem) -> TaskItem {
        TaskItem(
            key: task.key,
            kind: toNativeTaskKind(task.kind),
            courseName: task.courseName,
            title: task.title,
            deadlineMillis: task.deadlineMillis,
            deadlineEstimated: task.deadlineEstimated,
            status: toNativeTaskStatus(task.status),
            submitState: toNativeSubmitState(task.submitState),
            reminderCount: task.reminderCount,
            latest: toNativeNotice(task.latest),
            longWindow: task.longWindow
        )
    }

    static func toNativeScheduleChange(_ change: NishiXuexitong.ScheduleChange) -> ScheduleChange {
        ScheduleChange(
            noticeId: change.noticeId,
            courseName: change.courseName,
            kind: toNativeChangeKind(change.kind),
            toDate: parseIsoDate(change.toDate),
            toStartPeriod: change.toStartPeriod,
            toEndPeriod: change.toEndPeriod,
            fromStartPeriod: change.fromStartPeriod,
            fromEndPeriod: change.fromEndPeriod,
            place: change.place,
            excerpt: change.excerpt,
            notice: toNativeNotice(change.notice)
        )
    }

    private static func parseIsoDate(_ raw: String?) -> Date? {
        guard let raw, !raw.isEmpty else { return nil }
        let parts = raw.split(separator: "-")
        guard parts.count == 3,
              let year = Int(parts[0]),
              let month = Int(parts[1]),
              let day = Int(parts[2]) else { return nil }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = shanghaiTimeZone
        return cal.date(from: DateComponents(year: year, month: month, day: day))
    }
}
