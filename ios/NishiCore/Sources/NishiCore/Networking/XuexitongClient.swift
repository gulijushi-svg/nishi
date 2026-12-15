import CryptoKit
import Foundation

public final class XuexitongClient: XuexitongServicing, @unchecked Sendable {
    private let passportBase: String
    private let noticeBase: String
    private let scheduleBase: String
    private let cookieStore: MemoryCookieStore
    private let delegate: RedirectCookieDelegate
    private let session: URLSession

    public init(
        passportBase: String = "https://passport2.chaoxing.com",
        noticeBase: String = "https://notice.chaoxing.com",
        scheduleBase: String = "https://kb.chaoxing.com",
        cookieStore: MemoryCookieStore = MemoryCookieStore()
    ) {
        self.passportBase = passportBase
        self.noticeBase = noticeBase
        self.scheduleBase = scheduleBase
        self.cookieStore = cookieStore
        self.delegate = RedirectCookieDelegate(cookieStore: cookieStore)
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        cfg.httpCookieAcceptPolicy = .never
        cfg.httpShouldSetCookies = false
        self.session = URLSession(configuration: cfg, delegate: delegate, delegateQueue: nil)
    }

    public func dumpCookies() async -> String {
        await cookieStore.dump()
    }

    public func login(account: String, password: String) async throws {
        let encryptedAccount = try XuexitongCrypto.encrypt(account)
        let encryptedPassword = try XuexitongCrypto.encrypt(password)
        let bodyData = FormEncoding.encode([
            ("fid", "-1"),
            ("uname", encryptedAccount),
            ("password", encryptedPassword),
            ("refer", "https%3A%2F%2Fi.chaoxing.com"),
            ("t", "true"),
            ("forbidotherlogin", "0"),
            ("validate", ""),
            ("doubleFactorLogin", "0"),
            ("independentId", "0"),
        ])
        guard let url = URL(string: passportBase.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/fanyalogin") else {
            throw NishiError.invalidInput("无效的登录地址")
        }
        let (data, httpResp) = try await perform(url: url, method: "POST", body: bodyData, referer: nil)
        guard (200..<300).contains(httpResp.statusCode) else {
            throw NishiError.server("登录服务暂时不可用（\(httpResp.statusCode)）")
        }
        let text = String(data: data, encoding: .utf8) ?? ""
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            if text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("<") {
                throw NishiError.server("学习通触发了安全验证，请稍后重试或先在官方 App 登录一次")
            }
            throw NishiError.network("登录响应异常，请检查网络")
        }
        let ok = (json["status"] as? Bool) ?? false
        if !ok {
            let msg = (json["msg2"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            throw NishiError.server(msg.isEmpty ? "账号或密码错误" : msg)
        }
    }

    public func fetchNotices(maxPages: Int = 2) async throws -> [XuexitongNotice] {
        var result: [XuexitongNotice] = []
        var lastId = ""
        var page = 0
        let limitPages = max(1, maxPages)
        var visited = Set<String>()

        while page < limitPages {
            try Task.checkCancellation()
            let form = FormEncoding.encode([
                ("type", "0"), ("notice_type", "0"), ("lastValue", lastId), ("sort", "0"),
                ("folderUUID", ""), ("kw", ""), ("startTime", ""), ("endTime", ""),
                ("gKw", ""), ("gName", ""), ("year", ""), ("tag", ""),
                ("fidsCode", ""), ("filterSenderPuids", ""), ("filterTags", ""),
            ])
            guard let url = URL(string: noticeBase.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/pc/notice/getNoticeList") else {
                throw NishiError.invalidInput("无效的通知地址")
            }
            let (data, httpResp) = try await perform(url: url, method: "POST", body: form, referer: "https://notice.chaoxing.com/pc/notice/myNotice")
            let json = try Self.readPayload(data, response: httpResp, service: "学习通通知")
            guard (json["status"] as? Bool) == true else {
                let msg = (json["msg"] as? String) ?? ""
                if msg.contains("登录") || msg.contains("失效") || msg.contains("未授权") {
                    throw NishiError.sessionExpired("学习通登录已失效，请重新登录")
                }
                throw NishiError.server(msg.isEmpty ? "通知接口返回失败" : msg)
            }
            guard let noticesObj = json["notices"] as? [String: Any],
                  let list = noticesObj["list"] as? [[String: Any]] else {
                throw NishiError.server("学习通通知列表不完整，请稍后重试")
            }
            for item in list {
                result.append(parseNotice(item))
            }
            let next = clean(noticesObj["lastGetId"])
            let lastPage = (noticesObj["lastPage"] as? Bool) ?? false
            page += 1
            if lastPage || next.isEmpty || list.isEmpty || !visited.insert(next).inserted {
                break
            }
            lastId = next
        }

        var seen = Set<String>()
        return result.filter { seen.insert($0.id).inserted }
    }

    public func fetchSchedule(week: Int? = nil) async throws -> XuexitongTimetable {
        var pairs: [(String, String)] = []
        if let week { pairs.append(("week", String(week))) }
        let form = FormEncoding.encode(pairs)
        let base = scheduleBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: base + "/pc/curriculum/getMyLessons") else {
            throw NishiError.invalidInput("无效的课表地址")
        }
        let (data, httpResp) = try await perform(url: url, method: "POST", body: form, referer: base + "/pc/curriculum/index")
        let json = try Self.readPayload(data, response: httpResp, service: "学习通课表")
        let resCode = (json["result"] as? Int) ?? -1
        guard resCode == 1 else {
            let msg = (json["msg"] as? String) ?? ""
            if msg.contains("登录") || msg.contains("失效") || msg.contains("未授权") {
                throw NishiError.sessionExpired("学习通登录已失效，请重新登录")
            }
            throw NishiError.server(msg.isEmpty ? "学习通课表接口返回失败" : msg)
        }

        guard let payload = json["data"] as? [String: Any],
              let lessonArray = payload["lessonArray"] as? [[String: Any]] else {
            throw NishiError.server("学习通课程列表不完整，请稍后重试")
        }
        let curriculum = payload["curriculum"] as? [String: Any] ?? [:]
        let lessons: [XuexitongLesson] = lessonArray.compactMap { item in
            let parsed = parseLesson(item, fallbackWeek: week)
            return parsed.name.isEmpty ? nil : parsed
        }
        let className = clean(curriculum["className"]).isEmpty ? clean(curriculum["class_name"]) : clean(curriculum["className"])
        let firstWeekDate = int64Val(curriculum["firstWeekDate"]) > 0 ? int64Val(curriculum["firstWeekDate"]) : int64Val(curriculum["firstWeekDateReal"])
        let curWeek = intVal(curriculum["realCurrentWeek"]) > 0 ? intVal(curriculum["realCurrentWeek"]) : intVal(curriculum["currentWeek"])
        let maxWeek = intVal(curriculum["maxWeek"]) > 0 ? intVal(curriculum["maxWeek"]) : 20

        return XuexitongTimetable(
            schoolYear: clean(curriculum["schoolYear"]),
            semester: clean(curriculum["semester"]),
            userName: clean(curriculum["userName"]),
            className: className,
            firstWeekDate: firstWeekDate,
            currentWeek: curWeek,
            maxWeek: maxWeek,
            sectionTimes: parseSectionTimes(curriculum),
            lessons: lessons
        )
    }

    public func fetchFullSchedule() async throws -> CachedSchedule {
        try await Self.fullSchedule { week in try await self.fetchSchedule(week: week) }
    }

    private struct LessonKey: Hashable {
        let id: String
        let name: String
        let weekday: Int
        let period: Int
        let length: Int
        let place: String
        let teacher: String

        init(_ lesson: XuexitongLesson) {
            id = lesson.lessonId
            name = lesson.name
            weekday = lesson.dayOfWeek
            period = lesson.beginNumber
            length = lesson.length
            place = lesson.location
            teacher = lesson.teacher
        }
    }

    static func fullSchedule(
        fetchWeek: (Int?) async throws -> XuexitongTimetable
    ) async throws -> CachedSchedule {
        try Task.checkCancellation()
        let initial = try await fetchWeek(nil)
        let maxWeek = min(max(1, initial.maxWeek), 30)
        var lessons: [LessonKey: (lesson: XuexitongLesson, weeks: Set<Int>)] = [:]
        var emptyWeeks = 0
        for week in 1...maxWeek {
            try Task.checkCancellation()
            let timetable = (week == initial.currentWeek) ? initial : (try await fetchWeek(week))
            if timetable.lessons.isEmpty {
                emptyWeeks += 1
                if emptyWeeks == 4 { break }
                continue
            }
            emptyWeeks = 0
            for lesson in timetable.lessons {
                let key = LessonKey(lesson)
                var entry = lessons[key] ?? (lesson, [])
                entry.weeks.formUnion(lesson.weeks)
                entry.weeks.insert(week)
                lessons[key] = entry
            }
        }
        try Task.checkCancellation()
        let blocks = lessons.values.map { entry in
            let sortedWeeks = entry.weeks.filter { $0 > 0 }.sorted()
            return CourseBlock(
                name: entry.lesson.name,
                place: entry.lesson.location,
                teacher: entry.lesson.teacher,
                campus: "",
                dayOfWeek: entry.lesson.dayOfWeek,
                startPeriod: entry.lesson.beginNumber,
                endPeriod: entry.lesson.beginNumber + entry.lesson.length - 1,
                weeks: sortedWeeks,
                weeksText: compressWeeks(sortedWeeks),
                className: initial.className,
                lessonId: entry.lesson.lessonId
            )
        }.sorted {
            if $0.dayOfWeek != $1.dayOfWeek { return $0.dayOfWeek < $1.dayOfWeek }
            if $0.startPeriod != $1.startPeriod { return $0.startPeriod < $1.startPeriod }
            return $0.id < $1.id
        }
        let term = TermCalculator.autoTerm()
        let xnm = initial.schoolYear.range(of: "[0-9]{4}", options: .regularExpression)
            .flatMap { Int(initial.schoolYear[$0]) } ?? term.xnm
        let semester = initial.semester.range(of: "[0-9]+", options: .regularExpression)
            .flatMap { Int(initial.semester[$0]) }
        return CachedSchedule(
            xnm: xnm,
            term: semester.flatMap { (1...3).contains($0) ? $0 : nil } ?? 1,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000),
            student: StudentInfo(name: initial.userName, className: initial.className),
            courses: blocks,
            firstWeekDate: initial.firstWeekDate > 0 ? initial.firstWeekDate : nil,
            sectionTimes: initial.sectionTimes,
            maxWeek: maxWeek
        )
    }

    // MARK: - Helpers

    // An HTML 5xx / rate-limit response is not proof of an invalid session.
    static func readPayload(_ data: Data, response: HTTPURLResponse, service: String) throws -> [String: Any] {
        let code = response.statusCode
        if code == 401 { throw NishiError.sessionExpired("学习通登录已失效，请重新登录") }
        if code == 429 { throw NishiError.server("学习通访问频繁，请稍后再试") }
        guard (200..<300).contains(code) else {
            throw NishiError.server("\(service)服务暂时不可用（\(code)），请稍后重试")
        }
        if response.url?.host?.contains("passport") == true {
            throw NishiError.sessionExpired("学习通登录已失效，请重新登录")
        }
        if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { return json }
        let text = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix("<") {
            if text.contains("登录") || text.localizedCaseInsensitiveContains("fanyalogin") {
                throw NishiError.sessionExpired("学习通登录已失效，请重新登录")
            }
            throw NishiError.server("\(service)返回了非预期页面，请检查网络后重试")
        }
        throw NishiError.server("\(service)接口返回异常，请稍后重试")
    }

    private func perform(url: URL, method: String, body: Data?, referer: String?) async throws -> (Data, HTTPURLResponse) {
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        if let referer { req.setValue(referer, forHTTPHeaderField: "Referer") }
        let cookieHeader = await cookieStore.header(for: url)
        if !cookieHeader.isEmpty { req.setValue(cookieHeader, forHTTPHeaderField: "Cookie") }
        if let body {
            req.httpBody = body
            req.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        }
        let (data, resp) = try await session.data(for: req)
        try Task.checkCancellation()
        guard let httpResp = resp as? HTTPURLResponse else {
            throw NishiError.network("无效的服务器响应")
        }
        await cookieStore.saveFromResponse(httpResp, url: httpResp.url ?? url)
        return (data, httpResp)
    }

    private func parseLesson(_ item: [String: Any], fallbackWeek: Int?) -> XuexitongLesson {
        let begin = max(1, intVal(item["beginNumber"]))
        let length = max(1, intVal(item["length"]))
        var weeks = parseWeeks(clean(item["weeks"]))
        if weeks.isEmpty, let fw = fallbackWeek { weeks = [fw] }
        let lessonId = clean(item["lessonId"]).isEmpty ? clean(item["id"]) : clean(item["lessonId"])
        let name = clean(item["name"]).isEmpty ? clean(item["courseName"]) : clean(item["name"])
        let day = (1...7).contains(intVal(item["dayOfWeek"])) ? intVal(item["dayOfWeek"]) : 1
        return XuexitongLesson(
            lessonId: lessonId,
            name: name,
            location: clean(item["location"]),
            teacher: clean(item["teacherName"]),
            dayOfWeek: day,
            beginNumber: begin,
            length: length,
            weeks: weeks
        )
    }

    private func parseSectionTimes(_ curriculum: [String: Any]) -> [PeriodTime] {
        guard let arr = curriculum["lessonTimeConfigArray"] as? [String],
              let regex = try? NSRegularExpression(pattern: "(\\d{1,2}):(\\d{2})\\s*[-–]\\s*(\\d{1,2}):(\\d{2})") else {
            return []
        }
        return arr.enumerated().compactMap { idx, str in
            let ns = str as NSString
            guard let m = regex.firstMatch(in: str, range: NSRange(location: 0, length: ns.length)),
                  let sh = Int(ns.substring(with: m.range(at: 1))),
                  let sm = Int(ns.substring(with: m.range(at: 2))),
                  let eh = Int(ns.substring(with: m.range(at: 3))),
                  let em = Int(ns.substring(with: m.range(at: 4))) else { return nil }
            return PeriodTime(period: idx + 1, startHour: sh, startMinute: sm, endHour: eh, endMinute: em)
        }
    }

    private func parseWeeks(_ raw: String) -> Set<Int> {
        if raw.isEmpty { return [] }
        var out = Set<Int>()
        for part0 in raw.components(separatedBy: CharacterSet(charactersIn: ",，;；")) {
            let part = part0.trimmingCharacters(in: .whitespacesAndNewlines)
            if let regex = try? NSRegularExpression(pattern: "^(\\d+)\\s*-\\s*(\\d+)$") {
                let ns = part as NSString
                if let m = regex.firstMatch(in: part, range: NSRange(location: 0, length: ns.length)),
                   let s = Int(ns.substring(with: m.range(at: 1))),
                   let e = Int(ns.substring(with: m.range(at: 2))), s <= e {
                    out.formUnion(s...e)
                    continue
                }
            }
            if let numRegex = try? NSRegularExpression(pattern: "\\d+") {
                let ns = part as NSString
                for m in numRegex.matches(in: part, range: NSRange(location: 0, length: ns.length)) {
                    if let n = Int(ns.substring(with: m.range)), n > 0 { out.insert(n) }
                }
            }
        }
        return out.filter { $0 > 0 }
    }

    private func parseNotice(_ item: [String: Any]) -> XuexitongNotice {
        let title = NoticeFormat.stripHtml(clean(item["title"]))
        let content = NoticeFormat.stripHtml(clean(item["content"]))
        let sender = NoticeFormat.stripHtml(clean(item["createrName"]))
        let timeText = clean(item["completeTime"])
        let id = ["idCode", "uuid", "id", "noticeId", "noticeid", "notice_id", "noticeID"]
            .lazy.map { self.clean(item[$0]) }.first { !$0.isEmpty }
            ?? sha256Prefix("\(title)|\(timeText)|\(sender)")
        let attachment = parseAttachment(clean(item["attachment"]))
        return XuexitongNotice(
            id: id,
            title: title,
            content: content,
            sender: sender,
            timeText: timeText,
            timeMillis: NoticeFormat.parseTime(timeText),
            serverUnread: isUnread(item["isread"]),
            category: NoticeFormat.classify(title: title, content: content),
            deadline: NoticeFormat.extractDeadline(title: title, content: content),
            attachmentName: attachment?.name ?? "",
            attachmentUrl: attachment?.url ?? "",
            attachmentKind: attachment?.kind ?? "",
            attachmentSize: attachment?.size ?? ""
        )
    }

    private func parseAttachment(_ raw: String) -> (name: String, url: String, kind: String, size: String)? {
        if raw.isEmpty || raw == "[]" || raw == "null" { return nil }
        guard let data = raw.data(using: .utf8),
              let parsed = try? JSONSerialization.jsonObject(with: data) else { return nil }
        let first: [String: Any]?
        if let arr = parsed as? [[String: Any]] {
            first = arr.first
        } else {
            first = parsed as? [String: Any]
        }
        guard let first else { return nil }
        if let web = first["att_web"] as? [String: Any] {
            let name = clean(web["title"]).isEmpty ? clean(web["atypeName"]) : clean(web["title"])
            let kind = clean(web["examOrWork"]).isEmpty ? "work" : clean(web["examOrWork"])
            return (name, clean(web["url"]), kind, "")
        }
        if let disk = first["att_clouddisk"] as? [String: Any] {
            return (clean(disk["name"]), clean(disk["downPath"]), "file", clean(disk["fileSize"]))
        }
        return nil
    }

    private func isUnread(_ val: Any?) -> Bool {
        guard let val, !(val is NSNull) else { return true }
        if let b = val as? Bool { return !b }
        if let n = val as? NSNumber { return n.intValue == 0 }
        if let s = val as? String { return s == "0" || s.caseInsensitiveCompare("false") == .orderedSame }
        return true
    }

    private func clean(_ any: Any?) -> String {
        guard let any, !(any is NSNull) else { return "" }
        let s = String(describing: any).trimmingCharacters(in: .whitespacesAndNewlines)
        return s == "null" ? "" : s
    }

    private func intVal(_ any: Any?) -> Int {
        if let n = any as? Int { return n }
        if let n = any as? NSNumber { return n.intValue }
        return Int(clean(any)) ?? 0
    }

    private func int64Val(_ any: Any?) -> Int64 {
        if let n = any as? Int64 { return n }
        if let n = any as? NSNumber { return n.int64Value }
        return Int64(clean(any)) ?? 0
    }

    private func sha256Prefix(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return String(digest.map { String(format: "%02x", $0) }.joined().prefix(32))
    }

    private static let userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
}
