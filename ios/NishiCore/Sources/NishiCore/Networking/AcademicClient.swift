import Foundation

public final class AcademicClient: AcademicServicing, @unchecked Sendable {
    public static let defaultBaseUrl = "https://jwgl.zznu.edu.cn/jwglxt/"

    private let baseUrl: String
    private let targetHost: String
    private let cookieStore: MemoryCookieStore
    private let delegate: RedirectCookieDelegate
    private let session: URLSession

    public init(baseUrl: String = defaultBaseUrl, cookieStore: MemoryCookieStore = MemoryCookieStore()) {
        self.baseUrl = baseUrl.hasSuffix("/") ? baseUrl : baseUrl + "/"
        self.targetHost = URL(string: self.baseUrl)?.host?.lowercased() ?? "jwgl.zznu.edu.cn"
        self.cookieStore = cookieStore
        self.delegate = RedirectCookieDelegate(cookieStore: cookieStore)
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        cfg.httpCookieAcceptPolicy = .never
        cfg.httpShouldSetCookies = false
        self.session = URLSession(configuration: cfg, delegate: delegate, delegateQueue: nil)
    }

    public func seedSessionCookie(_ cookieHeader: String) async {
        await cookieStore.seedFromHeader(cookieHeader, host: targetHost)
    }

    public func dumpCookieHeader() async -> String {
        await cookieStore.headerForHost(targetHost)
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
        let (postData, postResp) = try await perform(url: postUrl, method: "POST", body: formBody(pairs), referer: loginUrlStr, xhr: false)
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
        let header = await cookieStore.headerForHost(targetHost)
        if header.isEmpty {
            throw NishiError.server("教务登录未返回有效 Cookie，请改用网页登录导入")
        }
    }

    public func fetchGrades(term: TermSpec) async throws -> GradeSnapshot {
        let xqm = xqmOf(term.term)
        let endpoints = [
            (page: baseUrl + "cjcx/cjcx_cxXsgrcj.html?gnmkdm=N305005", query: baseUrl + "cjcx/cjcx_cxXsgrcj.html?gnmkdm=N305005&doType=query"),
            (page: baseUrl + "cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005", query: baseUrl + "cjcx/cjcx_cxDgXscj.html?gnmkdm=N305005&doType=query"),
        ]
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let form = formBody([
            ("xnm", String(term.xnm)), ("xqm", xqm), ("_search", "false"),
            ("nd", String(ts)), ("queryModel.showCount", "100"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", ""), ("queryModel.sortOrder", "asc"), ("time", "0"),
        ])

        for ep in endpoints {
            guard let qUrl = URL(string: ep.query) else { continue }
            do {
                let (data, resp) = try await perform(url: qUrl, method: "POST", body: form, referer: ep.page, xhr: true)
                try validateSessionResponse(resp, bodyData: data)
                let bodyText = String(data: data, encoding: .utf8) ?? ""
                if let snap = parseGradePayload(bodyText, term: term, xqm: xqm) {
                    return snap
                }
            } catch let err as NishiError {
                if case .sessionExpired = err { throw err }
            } catch {
                continue
            }
        }
        throw NishiError.server("当前学期暂无成绩，或成绩接口暂未适配")
    }

    public func fetchExams(term: TermSpec) async throws -> [ExamRecord] {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let urlStr = baseUrl + "kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105"
        guard let url = URL(string: urlStr) else { throw NishiError.invalidInput("无效考试地址") }
        let form = formBody([
            ("xnm", String(term.xnm)), ("xqm", xqmOf(term.term)), ("_search", "false"),
            ("nd", String(ts)), ("queryModel.showCount", "100"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", ""), ("queryModel.sortOrder", "asc"), ("time", "0"),
        ])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = obj["items"] as? [[String: Any]] else {
            return []
        }
        return items.map { o in
            ExamRecord(
                title: (o["kcmc"] as? String) ?? "",
                time: (o["kssj"] as? String) ?? "",
                place: (o["cdmc"] as? String) ?? "",
                seat: (o["zwh"] as? String) ?? "",
                teacher: (o["jsxx"] as? String) ?? "",
                examName: (o["ksmc"] as? String) ?? "",
                credit: (o["xf"] as? String) ?? ""
            )
        }
    }

    public func fetchNotifications() async throws -> [AcademicNotice] {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        guard let url = URL(string: baseUrl + "xtgl/index_cxDbsy.html?doType=query") else {
            throw NishiError.invalidInput("无效通知地址")
        }
        let form = formBody([
            ("sfyy", "0"), ("flag", "1"), ("_search", "false"), ("nd", String(ts)),
            ("queryModel.showCount", "1000"), ("queryModel.currentPage", "1"),
            ("queryModel.sortName", "cjsj"), ("queryModel.sortOrder", "desc"), ("time", "0"),
        ])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = obj["items"] as? [[String: Any]] else {
            return []
        }
        return items.map { o in
            let raw = (o["xxnr"] as? String) ?? ""
            let parts = raw.split(separator: ":", maxSplits: 1).map(String.init)
            let title = ((o["xxbt"] as? String) ?? "").isEmpty ? ((o["bt"] as? String) ?? "") : ((o["xxbt"] as? String) ?? "")
            return AcademicNotice(
                title: title,
                content: parts.count == 2 ? parts[1] : raw,
                type: parts.count == 2 ? parts[0] : "",
                time: (o["cjsj"] as? String) ?? ""
            )
        }
    }

    public func fetchSelectedCourses(term: TermSpec) async throws -> [SelectedCourse] {
        guard let url = URL(string: baseUrl + "xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512") else {
            throw NishiError.invalidInput("无效选课地址")
        }
        let form = formBody([("xkxnm", String(term.xnm)), ("xkxqm", xqmOf(term.term))])
        let (data, resp) = try await perform(url: url, method: "POST", body: form, referer: baseUrl + "xtgl/index_initMenu.html", xhr: true)
        try validateSessionResponse(resp, bodyData: data)
        guard let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return arr.map { o in
            SelectedCourse(
                courseId: (o["kch"] as? String) ?? "",
                classId: (o["jxb_id"] as? String) ?? "",
                doId: (o["do_jxb_id"] as? String) ?? "",
                title: (o["kcmc"] as? String) ?? "",
                teacher: (o["jsxx"] as? String) ?? "",
                credit: (o["xf"] as? String) ?? "",
                category: (o["kklxmc"] as? String) ?? "",
                place: (o["jxdd"] as? String) ?? "",
                time: (o["sksj"] as? String) ?? ""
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
        if xhr { req.setValue("XMLHttpRequest", forHTTPHeaderField: "X-Requested-With") }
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
    }

    private func parseGradePayload(_ body: String, term: TermSpec, xqm: String) -> GradeSnapshot? {
        let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("{"), let data = trimmed.data(using: .utf8),
           let inner = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            let wrapped: [String: Any] = ["xnm": String(term.xnm), "xqm": xqm, "data": inner]
            if let snap = GradeParser.parseJSON(raw: wrapped) { return snap }
        }
        if body.contains("<"), let snap = GradeParser.parseHTML(html: body, xnm: term.xnm, term: term.term) {
            return snap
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

    private func formBody(_ pairs: [(String, String)]) -> Data {
        var comps = URLComponents()
        comps.queryItems = pairs.map { URLQueryItem(name: $0.0, value: $0.1) }
        return (comps.percentEncodedQuery ?? "").data(using: .utf8) ?? Data()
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
