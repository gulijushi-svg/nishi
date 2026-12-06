import Foundation

public final class AcademicClient: AcademicServicing, @unchecked Sendable {
    public static let defaultBaseUrl = "https://jwgl.zznu.edu.cn/jwglxt/"

    private let baseUrl: String
    private let targetHost: String
    private let cookieStore: MemoryCookieStore
    private let delegate: RedirectCookieDelegate
    private let session: URLSession

    public convenience init(baseUrl: String = defaultBaseUrl, cookieStore: MemoryCookieStore = MemoryCookieStore()) {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 25
        self.init(baseUrl: baseUrl, cookieStore: cookieStore, configuration: config)
    }

    init(baseUrl: String, cookieStore: MemoryCookieStore = MemoryCookieStore(), configuration: URLSessionConfiguration) {
        self.baseUrl = baseUrl.hasSuffix("/") ? baseUrl : baseUrl + "/"
        self.targetHost = URL(string: self.baseUrl)?.host?.lowercased() ?? "jwgl.zznu.edu.cn"
        self.cookieStore = cookieStore
        self.delegate = RedirectCookieDelegate(cookieStore: cookieStore)
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpShouldSetCookies = false
        self.session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
    }

    public func seedSessionCookie(_ cookieHeader: String) async {
        await cookieStore.seedFromHeader(cookieHeader, host: targetHost)
    }

    public func dumpCookieHeader() async -> String {
        guard let url = URL(string: baseUrl) else { return "" }
        return await cookieStore.header(for: url)
    }

    public func login(account: String, password: String) async throws {
        let trimmedAccount = account.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedAccount.isEmpty, !password.isEmpty else {
            throw NishiError.invalidInput("请输入学号和密码")
        }
        await cookieStore.clear()
        let loginUrlStr = baseUrl + "xtgl/login_slogin.html"
        guard let loginUrl = URL(string: loginUrlStr) else { throw NishiError.invalidInput("无效教务地址") }
        let (pageData, pageResp) = try await perform(url: loginUrl, method: "GET", body: nil, referer: nil, xhr: false)
        guard (200..<300).contains(pageResp.statusCode) else {
            throw NishiError.server("教务系统暂时无法访问（HTTP \(pageResp.statusCode)）")
        }
        let loginPage = String(data: pageData, encoding: .utf8) ?? ""
        guard let csrf = inputValue(in: loginPage, name: "csrftoken") else {
            throw NishiError.server("教务登录页缺少 csrftoken")
        }
        let mmsfjm = inputValue(in: loginPage, name: "mmsfjm")?.trimmingCharacters(in: .whitespaces)
        let encryptedPassword: String
        if mmsfjm == "0" {
            encryptedPassword = password
        } else {
            let ts = Int64(Date().timeIntervalSince1970 * 1000)
            guard let keyUrl = URL(string: baseUrl + "xtgl/login_getPublicKey.html?time=\(ts)") else {
                throw NishiError.invalidInput("无效公钥地址")
            }
            let (keyData, _) = try await perform(url: keyUrl, method: "GET", body: nil, referer: loginUrlStr, xhr: true)
            guard let keyJson = try? JSONSerialization.jsonObject(with: keyData) as? [String: Any],
                  let mod = keyJson["modulus"] as? String,
                  let exp = keyJson["exponent"] as? String else {
                throw NishiError.server("获取教务公钥失败")
            }
            encryptedPassword = try AcademicRSA.encrypt(password: password, modulusBase64: mod, exponentBase64: exp)
        }

        var pairs: [(String, String)] = [
            ("csrftoken", csrf),
            ("language", "zh_CN"),
            ("ydType", ""),
            ("yhm", trimmedAccount),
            ("mm", encryptedPassword),
        ]
        if loginPage.range(of: "id=[\"']hidMm[\"']", options: [.regularExpression, .caseInsensitive]) != nil {
            pairs.append(("mm", encryptedPassword))
        }
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        guard let postUrl = URL(string: "\(loginUrlStr)?time=\(ts)") else { throw NishiError.invalidInput("无效登录地址") }
        let (postData, postResp) = try await perform(url: postUrl, method: "POST", body: FormEncoding.encode(pairs), referer: loginUrlStr, xhr: false)
        let loginBody = String(data: postData, encoding: .utf8) ?? ""
        let finalUrl = postResp.url?.absoluteString ?? ""

        if let tip = extractTip(from: loginBody) {
            if tip.contains("用户名或密码") { throw NishiError.server("用户名或密码不正确") }
            if tip.contains("验证码") { throw NishiError.server("需要验证码，请改用网页登录导入") }
            if tip.contains("密码") || tip.contains("不存在") || tip.contains("锁定") || tip.contains("最大登录失败次数") {
                throw NishiError.server(tip.isEmpty ? "教务登录失败，请检查账号密码" : tip)
            }
        }
        if isLoginPage(loginBody) && !loginBody.contains("index_initMenu") && !finalUrl.contains("index_initMenu") {
            throw NishiError.server("教务登录失败：请检查账号密码或改用网页登录导入")
        }
        let header = await cookieStore.header(for: loginUrl)
        if header.isEmpty {
            throw NishiError.server("教务登录未返回有效 Cookie，请改用网页登录导入")
        }
    }

    public func fetchSchedule(term: TermSpec? = nil) async throws -> CachedSchedule {
        guard let base = URL(string: baseUrl) else {
            throw NishiError.invalidInput("无效教务地址")
        }
        var discoveredTerm: TermSpec?
        if let indexUrl = URL(string: "kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default", relativeTo: base)?.absoluteURL {
            do {
                let (data, resp) = try await perform(
                    url: indexUrl,
                    method: "GET",
                    body: nil,
                    referer: baseUrl + "xtgl/index_initMenu.html",
                    xhr: false
                )
                try validateSessionResponse(resp, bodyData: data)
                let html = String(data: data, encoding: .utf8) ?? ""
                discoveredTerm = WebScheduleParser.parseSelectedTerm(in: html)
            } catch NishiError.sessionExpired(let msg) {
                throw NishiError.sessionExpired(msg)
            } catch {
                try Task.checkCancellation()
                if (error as? URLError)?.code == .cancelled { throw error }
            }
        }

        var candidateTerms: [TermSpec] = []
        var seenTerms = Set<String>()
        for candidate in [discoveredTerm, term, TermCalculator.autoTerm()].compactMap({ $0 }) {
            if seenTerms.insert(candidate.id).inserted {
                candidateTerms.append(candidate)
            }
        }
        let primaryTerm = candidateTerms.first ?? TermCalculator.autoTerm()
        var fallbackStudent: StudentInfo?

        for candidate in candidateTerms {
            try Task.checkCancellation()
            let xqm = xqmOf(candidate.term)
            let endpoints: [(path: String, referer: String, fields: [(String, String)])] = [
                (
                    "kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151",
                    baseUrl + "kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default",
                    [("xnm", String(candidate.xnm)), ("xqm", xqm), ("kzlx", "ck"), ("xsdm", ""), ("kclbdm", ""), ("kclxdm", "")]
                ),
                (
                    "kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151",
                    baseUrl + "kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151",
                    [("xnm", String(candidate.xnm)), ("xqm", xqm)]
                ),
            ]
            for endpoint in endpoints {
                guard let url = URL(string: endpoint.path, relativeTo: base)?.absoluteURL else { continue }
                do {
                    let (data, resp) = try await perform(
                        url: url,
                        method: "POST",
                        body: FormEncoding.encode(endpoint.fields),
                        referer: endpoint.referer,
                        xhr: true
                    )
                    try validateSessionResponse(resp, bodyData: data)
                    if fallbackStudent == nil {
                        fallbackStudent = WebScheduleParser.parseStudent(from: data)
                    }
                    let bodyText = String(data: data, encoding: .utf8) ?? ""
                    let wrapped: [String: Any] = [
                        "xnm": String(candidate.xnm),
                        "xqm": xqm,
                        "data": bodyText,
                    ]
                    if let parsed = WebScheduleParser.parse(raw: wrapped), !parsed.courses.isEmpty {
                        return parsed
                    }
                } catch NishiError.sessionExpired(let msg) {
                    throw NishiError.sessionExpired(msg)
                } catch {
                    try Task.checkCancellation()
                    if (error as? URLError)?.code == .cancelled { throw error }
                }
            }
        }

        if let fallbackStudent {
            return CachedSchedule(
                xnm: primaryTerm.xnm,
                term: primaryTerm.term,
                fetchedAt: Int64(Date().timeIntervalSince1970 * 1000),
                student: fallbackStudent,
                courses: []
            )
        }
        throw NishiError.server("当前学期教务系统暂无课表")
    }

    public func fetchStudentInfo() async throws -> StudentInfo? {
        guard let base = URL(string: baseUrl) else {
            throw NishiError.invalidInput("无效教务地址")
        }
        let attempts: [(path: String, xhr: Bool)] = [
            ("xsxxxggl/xsxxwh_cxCkDgxsxx.html?doType=query&gnmkdm=N100801", true),
            ("xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801", false),
        ]
        for attempt in attempts {
            guard let url = URL(string: attempt.path, relativeTo: base)?.absoluteURL else { continue }
            do {
                let (data, resp) = try await perform(
                    url: url,
                    method: "GET",
                    body: nil,
                    referer: baseUrl + "xtgl/index_initMenu.html",
                    xhr: attempt.xhr
                )
                try validateSessionResponse(resp, bodyData: data)
                if let jsonStudent = WebScheduleParser.parseStudent(from: data) {
                    return jsonStudent
                }
                let html = String(data: data, encoding: .utf8) ?? ""
                if let htmlStudent = WebScheduleParser.parseStudentHTML(html) {
                    return htmlStudent
                }
            } catch NishiError.sessionExpired(let msg) {
                throw NishiError.sessionExpired(msg)
            } catch {
                try Task.checkCancellation()
                if (error as? URLError)?.code == .cancelled { throw error }
            }
        }
        return nil
    }

    public func fetchAllGrades(preferredTerm: TermSpec) async throws -> [GradeSnapshot] {
        guard let base = URL(string: baseUrl),
              let menu = URL(string: "xtgl/index_initMenu.html", relativeTo: base)?.absoluteURL else {
            throw NishiError.invalidInput("无效教务地址")
        }
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let bulkForm = FormEncoding.encode([
            ("xnm", ""), ("xqm", ""), ("_search", "false"),
            ("nd", String(ts)), ("queryModel.showCount", "500"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", ""), ("queryModel.sortOrder", "asc"), ("time", "0"),
        ])

        let menuHTML = try await gradeText(at: menu)
        let endpoints = AcademicGradeEndpoint.candidates(menuHTML: menuHTML, base: base)
        for endpoint in endpoints {
            if let body = try await gradeText(at: endpoint.query, form: bulkForm, referer: endpoint.page) {
                let snapshots = GradeParser.parseMultiTermJSON(data: Data(body.utf8), fallbackTerm: preferredTerm)
                if !snapshots.isEmpty {
                    return snapshots
                }
            }
        }

        // Fallback to recent explicit terms if bulk empty-filter query returned nothing.
        var recent: [TermSpec] = []
        var cursor = preferredTerm
        for _ in 0..<4 {
            recent.append(cursor)
            if cursor.term > 1 {
                cursor = TermSpec(xnm: cursor.xnm, term: cursor.term - 1)
            } else {
                cursor = TermSpec(xnm: cursor.xnm - 1, term: 2)
            }
        }

        var collected: [GradeSnapshot] = []
        var firstError: Error?
        for t in recent {
            try Task.checkCancellation()
            do {
                let snap = try await fetchGrades(term: t)
                if !snap.records.isEmpty || t == preferredTerm {
                    collected.append(snap)
                }
            } catch NishiError.sessionExpired(let msg) {
                throw NishiError.sessionExpired(msg)
            } catch {
                if firstError == nil { firstError = error }
            }
        }
        if !collected.isEmpty {
            return collected.sorted { TermSpec(xnm: $0.xnm, term: $0.term).rank > TermSpec(xnm: $1.xnm, term: $1.term).rank }
        }
        if let firstError { throw firstError }
        throw NishiError.server("当前学期暂无成绩，或成绩接口暂未适配")
    }

    public func fetchGrades(term: TermSpec) async throws -> GradeSnapshot {
        guard let base = URL(string: baseUrl),
              let menu = URL(string: "xtgl/index_initMenu.html", relativeTo: base)?.absoluteURL else {
            throw NishiError.invalidInput("无效教务地址")
        }
        let xqm = xqmOf(term.term)
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let form = FormEncoding.encode([
            ("xnm", String(term.xnm)), ("xqm", xqm), ("_search", "false"),
            ("nd", String(ts)), ("queryModel.showCount", "100"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", ""), ("queryModel.sortOrder", "asc"), ("time", "0"),
        ])

        let menuHTML = try await gradeText(at: menu)
        for endpoint in AcademicGradeEndpoint.candidates(menuHTML: menuHTML, base: base) {
            if let body = try await gradeText(at: endpoint.query, form: form, referer: endpoint.page),
               let snapshot = parseGradePayload(body, term: term, xqm: xqm) {
                return snapshot
            }
            if let body = try await gradeText(at: endpoint.page),
               let snapshot = parseGradePayload(body, term: term, xqm: xqm) {
                return snapshot
            }
        }
        throw NishiError.server("当前学期暂无成绩，或成绩接口暂未适配")
    }

    private func gradeText(at url: URL, form: Data? = nil, referer: URL? = nil) async throws -> String? {
        try Task.checkCancellation()
        do {
            let (data, response) = try await perform(
                url: url, method: form == nil ? "GET" : "POST", body: form,
                referer: referer?.absoluteString, xhr: form != nil
            )
            try validateSessionResponse(response, bodyData: data)
            return String(data: data, encoding: .utf8)
        } catch NishiError.sessionExpired(let message) {
            throw NishiError.sessionExpired(message)
        } catch {
            try Task.checkCancellation()
            if (error as? URLError)?.code == .cancelled { throw error }
            return nil
        }
    }

    public func fetchExams(term: TermSpec) async throws -> [ExamRecord] {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let urlStr = baseUrl + "kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105"
        guard let url = URL(string: urlStr) else { throw NishiError.invalidInput("无效考试地址") }
        let form = FormEncoding.encode([
            ("xnm", String(term.xnm)), ("xqm", xqmOf(term.term)), ("_search", "false"),
            ("nd", String(ts)), ("queryModel.showCount", "100"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", ""), ("queryModel.sortOrder", "asc"), ("time", "0"),
        ])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        let items = try listItems(data, key: "items", name: "考试")
        return items.map { o in
            ExamRecord(
                title: text(o["kcmc"]),
                time: text(o["kssj"]),
                place: text(o["cdmc"]),
                seat: text(o["zwh"]),
                teacher: text(o["jsxx"]),
                examName: text(o["ksmc"]),
                credit: text(o["xf"])
            )
        }
    }

    public func fetchNotifications() async throws -> [AcademicNotice] {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        guard let url = URL(string: baseUrl + "xtgl/index_cxDbsy.html?doType=query") else {
            throw NishiError.invalidInput("无效通知地址")
        }
        let form = FormEncoding.encode([
            ("sfyy", "0"), ("flag", "1"), ("_search", "false"), ("nd", String(ts)),
            ("queryModel.showCount", "1000"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", "cjsj"), ("queryModel.sortOrder", "desc"), ("time", "0"),
        ])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        let items = try listItems(data, key: "items", name: "公告")
        return items.map { o in
            let raw = text(o["xxnr"])
            let parts = raw.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
            let primaryTitle = text(o["xxbt"])
            let title = primaryTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? text(o["bt"]) : primaryTitle
            return AcademicNotice(
                title: title,
                content: parts.count == 2 ? parts[1] : raw,
                type: parts.count == 2 ? parts[0] : "",
                time: text(o["cjsj"])
            )
        }
    }

    public func fetchSelectedCourses(term: TermSpec) async throws -> [SelectedCourse] {
        guard let url = URL(string: baseUrl + "xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512") else {
            throw NishiError.invalidInput("无效选课地址")
        }
        let form = FormEncoding.encode([("xkxnm", String(term.xnm)), ("xkxqm", xqmOf(term.term))])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        let arr = try listItems(data, key: nil, name: "已选课程")
        return arr.map { o in
            SelectedCourse(
                courseId: text(o["kch"]),
                classId: text(o["jxb_id"]),
                doId: text(o["do_jxb_id"]),
                title: text(o["kcmc"]),
                teacher: text(o["jsxx"]),
                credit: text(o["xf"]),
                category: text(o["kklxmc"]),
                place: text(o["jxdd"]),
                time: text(o["sksj"])
            )
        }
    }

    public func fetchAcademicOverview() async throws -> AcademicOverview {
        guard let url = URL(string: baseUrl + "xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default") else {
            throw NishiError.invalidInput("无效学业概览地址")
        }
        let (data, resp) = try await perform(url: url, method: "GET", body: nil, referer: baseUrl + "xtgl/index_initMenu.html", xhr: false)
        try validateSessionResponse(resp, bodyData: data)
        let body = String(data: data, encoding: .utf8) ?? ""
        let text = NoticeFormat.stripHtml(body)
        return AcademicOverview(
            gpa: firstDouble("(?:GPA|平均学分绩点)[^0-9]{0,20}(\\d+(?:\\.\\d+)?)", in: text),
            requiredCredits: firstDouble("要求学分[^0-9]{0,10}(\\d+(?:\\.\\d+)?)", in: text),
            earnedCredits: firstDouble("获得学分[^0-9]{0,10}(\\d+(?:\\.\\d+)?)", in: text),
            passedCourses: firstInt("通过\\s*(\\d+)\\s*门", in: text),
            failedCourses: firstInt("未通过\\s*(\\d+)\\s*门", in: text),
            rawText: String(text.prefix(300))
        )
    }

    // MARK: - Helpers

    private func perform(url: URL, method: String, body: Data?, referer: String?, xhr: Bool) async throws -> (Data, HTTPURLResponse) {
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue(Self.browserUserAgent, forHTTPHeaderField: "User-Agent")
        if let referer { req.setValue(referer, forHTTPHeaderField: "Referer") }
        if xhr {
            req.setValue("XMLHttpRequest", forHTTPHeaderField: "X-Requested-With")
        } else {
            req.setValue("text/html, application/xhtml+xml, */*;q=0.8", forHTTPHeaderField: "Accept")
        }
        let cookieHeader = await cookieStore.header(for: url)
        if !cookieHeader.isEmpty { req.setValue(cookieHeader, forHTTPHeaderField: "Cookie") }
        if let body {
            req.httpBody = body
            req.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        }
        let (data, resp) = try await session.data(for: req)
        guard let httpResp = resp as? HTTPURLResponse else {
            throw NishiError.network("无效教务响应")
        }
        await cookieStore.saveFromResponse(httpResp, url: httpResp.url ?? url)
        return (data, httpResp)
    }

    private func validateSessionResponse(_ resp: HTTPURLResponse, bodyData: Data) throws {
        let code = resp.statusCode
        let path = resp.url?.path.lowercased() ?? ""
        if code == 401 || code == 901 || code == 902 || code == 910 || path.contains("login_slogin") || path.contains("/authserver/login") {
            throw NishiError.sessionExpired("教务会话已失效，请重新登录")
        }
        let text = String(data: bodyData, encoding: .utf8) ?? ""
        if isLoginPage(text) {
            throw NishiError.sessionExpired("教务会话已失效，请重新登录")
        }
        guard (200..<300).contains(code) else {
            throw NishiError.server("教务服务暂时不可用（HTTP \(code)）")
        }
    }

    private func listItems(_ data: Data, key: String?, name: String) throws -> [[String: Any]] {
        let object = try? JSONSerialization.jsonObject(with: data)
        let value: Any?
        if let key {
            value = (object as? [String: Any])?[key]
        } else {
            value = object
        }
        guard let items = value as? [[String: Any]] else {
            throw NishiError.server("\(name)响应格式异常")
        }
        return items
    }

    private func text(_ value: Any?) -> String {
        if let string = value as? String { return string }
        return (value as? NSNumber)?.stringValue ?? ""
    }

    private func parseGradePayload(_ body: String, term: TermSpec, xqm: String) -> GradeSnapshot? {
        if var json = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any] {
            json["xnm"] = term.xnm
            json["xqm"] = xqm
            if let snapshot = GradeParser.parseJSON(raw: json) { return snapshot }
        }
        guard body.contains("<") else { return nil }
        if let snapshot = GradeParser.parseHTML(html: body, xnm: term.xnm, term: term.term) {
            return snapshot
        }

        let hasTermSelector = body.range(
            of: #"<(?:select|input)\b[^>]*\bid\s*=\s*(?:["'](?:xnm|xqm)["']|(?:xnm|xqm)(?=\s|/?>))"#,
            options: [.regularExpression, .caseInsensitive]
        ) != nil
        let message = NoticeFormat.stripHtml(body)
        let hasEmptyNotice = ["暂无成绩", "没有成绩", "未录入", "无记录"].contains { message.contains($0) }
        if hasTermSelector || hasEmptyNotice {
            return GradeSnapshot(xnm: term.xnm, term: term.term, fetchedAt: Int64(Date().timeIntervalSince1970 * 1000))
        }
        return nil
    }

    private func isLoginPage(_ body: String) -> Bool {
        if body.isEmpty { return false }
        return (body.contains("login_slogin") && body.contains("csrftoken"))
            || body.contains("<h5>用户登录</h5>")
            || (body.contains("用户登录") && body.contains("csrftoken"))
            || body.contains("统一身份认证平台")
    }

    private func xqmOf(_ term: Int) -> String {
        switch term {
        case 1: return "3"
        case 2: return "12"
        case 3: return "16"
        default: return "3"
        }
    }

    private func inputValue(in html: String, name: String) -> String? {
        guard let tagRegex = try? NSRegularExpression(pattern: "<input[^>]*name=[\"']\(NSRegularExpression.escapedPattern(for: name))[\"'][^>]*>", options: [.caseInsensitive]) else {
            return nil
        }
        let ns = html as NSString
        guard let tagMatch = tagRegex.firstMatch(in: html, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let tag = ns.substring(with: tagMatch.range)
        guard let valRegex = try? NSRegularExpression(pattern: "value\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]*))", options: [.caseInsensitive]) else {
            return nil
        }
        let tagNs = tag as NSString
        guard let m = valRegex.firstMatch(in: tag, range: NSRange(location: 0, length: tagNs.length)) else { return nil }
        for i in 1..<m.numberOfRanges where m.range(at: i).location != NSNotFound {
            let v = tagNs.substring(with: m.range(at: i))
            if !v.isEmpty { return v }
        }
        return ""
    }

    private func extractTip(from html: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "<p[^>]*id=[\"']tips[\"'][^>]*>([\\s\\S]*?)</p>") else { return nil }
        let ns = html as NSString
        guard let m = regex.firstMatch(in: html, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return NoticeFormat.stripHtml(ns.substring(with: m.range(at: 1)))
    }

    private func firstDouble(_ pattern: String, in text: String) -> Double? {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return Double(ns.substring(with: m.range(at: 1)))
    }

    private func firstInt(_ pattern: String, in text: String) -> Int? {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return Int(ns.substring(with: m.range(at: 1)))
    }

    private static let browserUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
}
