import Foundation

/// 对外只给固定提示。平台响应、跳转参数、手机号和 Cookie 不进入日志或提示。
public enum TaobaoLoginIssue: String, Sendable, Equatable, Hashable {
    case codeFormat = "CODE_FORMAT"
    case codeExpired = "CODE_EXPIRED"
    case codeInvalid = "CODE_INVALID"
    case rateLimit = "RATE_LIMIT"
    case sessionExpired = "SESSION_EXPIRED"
    case accountSelection = "ACCOUNT_SELECTION"
    case verifyOnWeb = "VERIFY_ON_WEB"
    case incomplete = "INCOMPLETE"
    case unsupportedResponse = "UNSUPPORTED_RESPONSE"
    case saveFailed = "SAVE_FAILED"

    public var prompt: String {
        switch self {
        case .codeFormat: return "请输入收到的 4 位数字验证码"
        case .codeExpired: return "短信验证码已过期，请重新获取"
        case .codeInvalid: return "验证码未通过，请核对最近收到的短信"
        case .rateLimit: return "淘宝限制了请求次数，请稍后再试"
        case .sessionExpired: return "本次登录已过期，请重新登录"
        case .accountSelection: return "请通过淘宝网页登录选择账号"
        case .verifyOnWeb: return "请通过淘宝网页登录完成安全验证"
        case .incomplete: return "短信登录未完成授权，请改用淘宝网页登录"
        case .unsupportedResponse: return "无法识别淘宝登录响应，请改用网页登录"
        case .saveFailed: return "本机无法保存登录信息，请检查设备存储和屏幕锁"
        }
    }
}

public struct TaobaoLoginException: Error, LocalizedError, Sendable, Equatable {
    public let issue: TaobaoLoginIssue

    public init(issue: TaobaoLoginIssue) {
        self.issue = issue
    }

    public var errorDescription: String? {
        issue.prompt
    }
}

/// 多账号候选项（multiAccountSelect 页 mutiAccountDOS 逐对象解析）
public struct TbAccountOption: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let uniqId: String
    public let nick: String
    public let avatarUrl: String
    public let mostFrequent: Bool
    public let lastActiveTime: String

    public var id: String { uniqId }

    public init(
        uniqId: String,
        nick: String,
        avatarUrl: String,
        mostFrequent: Bool,
        lastActiveTime: String
    ) {
        self.uniqId = uniqId
        self.nick = nick
        self.avatarUrl = avatarUrl
        self.mostFrequent = mostFrequent
        self.lastActiveTime = lastActiveTime
    }
}

/// 短信登录结果
public enum SmsLoginOutcome: Sendable {
    case done(TaobaoCookieStore)
    case needSelectAccount([TbAccountOption])
    case riskCheck(String)
}

/// 选账号收尾结果
public enum SelectOutcome: Sendable {
    case done(TaobaoCookieStore)
    case riskCheck(String)
}

/// 淘宝协议短信登录客户端（与 Android TaobaoLoginClient 1:1 对齐）。
public final class TaobaoLoginClient: @unchecked Sendable {
    private static let loginCheckUrlRegex = try! NSRegularExpression(
        pattern: #"https://passport\.taobao\.com/iv/[^"'\s]+havana_iv_token=[A-Za-z0-9\-_]+"#
    )
    private static let csrfIdRegex = try! NSRegularExpression(pattern: #""csrfId":"([0-9a-f]+)""#)
    private static let csrfAltRegex = try! NSRegularExpression(pattern: #"_csrf["'=:\s]+([0-9a-f]{32})"#)
    private static let accountObjRegex = try! NSRegularExpression(pattern: #"\{[^{}]*(?:\{[^{}]*\})?[^{}]*\}"#)
    private static let returnUrlRegex = try! NSRegularExpression(pattern: #""returnUrl"\s*:\s*"([^"]+)""#)
    private static let mostFreqRegex = try! NSRegularExpression(pattern: #""isMostFrequently"\s*:\s*true"#)

    private static let loginUA =
        "Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"
    private static let loginPageUrl =
        "https://login.m.taobao.com/havanaone/login/login.htm?bizEntrance=taobao_h5&bizName=taobao&loginFrom=wap_tb"
    private static let sendSmsUrl =
        "https://login.m.taobao.com/havanaone/loginLegacy/sms/sendSms.do?bizEntrance=taobao_h5&bizName=taobao"
    private static let loginUrl =
        "https://login.m.taobao.com/havanaone/loginLegacy/sms/login.do?bizEntrance=taobao_h5&bizName=taobao"

    private let http: any PickupHTTPTransport
    private let nowMs: @Sendable () -> Int64
    private let lock = NSLock()

    /// 会话 Cookie（send → login 同会话）
    public let cookies = TaobaoCookieStore()

    private var csrf: String = ""
    private var _smsToken: String = ""
    private var _pendingAccounts: [TbAccountOption] = []
    private var selectReturnUrl: String = ""

    public var smsToken: String {
        lock.lock()
        defer { lock.unlock() }
        return _smsToken
    }

    public var pendingAccounts: [TbAccountOption] {
        lock.lock()
        defer { lock.unlock() }
        return _pendingAccounts
    }

    public init(
        http: any PickupHTTPTransport,
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.http = http
        self.nowMs = nowMs
    }

    public func cookieHeader() -> String {
        cookies.header()
    }

    @discardableResult
    public func mergeWebviewCookies(_ header: String) -> TaobaoCookieStore {
        cookies.mergeHeader(header)
    }

    /// 步骤 1：GET 登录页，种 Cookie + 解析 `_csrf`
    public func openLoginPage() async throws {
        let resp = try await get(url: Self.loginPageUrl)
        let html = resp.bodyString
        guard let token = Self.firstGroup(in: html, regex: Self.csrfIdRegex)
            ?? Self.firstGroup(in: html, regex: Self.csrfAltRegex) else {
            throw PlatformError.parseFailed(
                platform: .taobao,
                detail: "登录页未解析到 _csrf（会话级字段禁止写死，见文档 §3.4）"
            )
        }
        lock.withLock {
            csrf = token
        }
    }

    /// 步骤 2：POST sendSms.do 发送 4 位短信验证码
    public func sendSms(phone: String) async throws {
        let currentCsrf: String = lock.withLock { csrf }
        if currentCsrf.isEmpty {
            try await openLoginPage()
        }
        var fields = commonFields()
        fields.append(("phoneCode", "86"))
        fields.append(("loginId", phone))
        fields.append(("loginId2", ""))
        fields.append(("countryCode", "CN"))
        fields.append(("codeLength", "4"))

        let resp = try await post(url: Self.sendSmsUrl, fields: fields)
        let reply = try SmsReply(body: resp.bodyString)
        try reply.checkError()
        guard let token = reply.field("smsToken") else {
            throw TaobaoLoginException(issue: .unsupportedResponse)
        }
        lock.withLock {
            _smsToken = token
        }
    }

    /// 步骤 3：POST sms/login.do 完成登录
    public func login(phone: String, smsCode: String) async throws -> SmsLoginOutcome {
        let currentSmsToken = smsToken
        if currentSmsToken.isEmpty {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        guard smsCode.count == 4,
              smsCode.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }) else {
            throw TaobaoLoginException(issue: .codeFormat)
        }

        var fields = commonFields()
        fields.append(("loginId", phone))
        fields.append(("loginId2", ""))
        fields.append(("phoneCode", "86"))
        fields.append(("countryCode", "CN"))
        fields.append(("smsCode", smsCode))
        fields.append(("smsToken", currentSmsToken))
        fields.append(("keepLogin", "false"))
        fields.append(("contextToken", ""))

        let response = try await post(url: Self.loginUrl, fields: fields)
        let next: String?
        if response.isRedirect {
            guard let location = response.location else {
                throw TaobaoLoginException(issue: .incomplete)
            }
            next = location
        } else {
            let reply = try SmsReply(body: response.bodyString)
            try reply.checkError()
            let redirect = reply.field("redirectUrl")
            if redirect == nil &&
                reply.field("loginResult") != "success" &&
                reply.field("hasError") != "false" &&
                reply.field("success") != "true" {
                throw TaobaoLoginException(issue: .unsupportedResponse)
            }
            next = redirect
        }

        if let next {
            let url = try resolveLoginPage(base: Self.loginUrl, next: next)
            let pathPart = url.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
                .first.map(String.init) ?? url
            if pathPart.hasSuffix("/multiAccountSelect.htm") {
                try await parseAccountSelectPage(selectUrl: url)
                return .needSelectAccount(pendingAccounts)
            }
            if let riskUrl = try await followLoginPages(start: url) {
                return .riskCheck(riskUrl)
            }
        }

        try requireSession()
        return .done(cookies)
    }

    /// 用户选中账号后收尾：GET returnUrl + "&uniqId="
    public func selectAccount(uniqId: String) async throws -> SelectOutcome {
        let (returnUrl, accounts): (String, [TbAccountOption]) = lock.withLock {
            (selectReturnUrl, _pendingAccounts)
        }
        if returnUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            !accounts.contains(where: { $0.uniqId == uniqId }) {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        let resolvedBase = try resolveLoginPage(base: Self.loginPageUrl, next: returnUrl)
        let separator = resolvedBase.contains("?") ? "&" : "?"
        let targetUrl = "\(resolvedBase)\(separator)uniqId=\(TaobaoHttp.urlEncode(uniqId))"
        guard URL(string: targetUrl) != nil else {
            throw TaobaoLoginException(issue: .accountSelection)
        }
        if let riskUrl = try await followLoginPages(start: targetUrl) {
            return .riskCheck(riskUrl)
        }
        try requireSession()
        lock.withLock {
            _pendingAccounts = []
            selectReturnUrl = ""
        }
        return .done(cookies)
    }

    // MARK: - Internal flow helpers

    private func requireSession() throws {
        let cookie2 = cookies["cookie2"] ?? ""
        let unb = cookies["unb"] ?? ""
        if cookie2.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            unb.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw TaobaoLoginException(issue: .incomplete)
        }
    }

    private func resolveLoginPage(base: String, next: String) throws -> String {
        guard let baseUrl = URL(string: base),
              let resolved = URL(string: next, relativeTo: baseUrl)?.absoluteURL,
              PickupPlatform.taobao.acceptsLoginUrl(resolved) else {
            throw TaobaoLoginException(issue: .verifyOnWeb)
        }
        return resolved.absoluteString
    }

    /// 短信登录和选账号使用同一套跳转处理。遇到安全验证交给用户，终点页面只访问一次。
    private func followLoginPages(start: String) async throws -> String? {
        var url = start
        var visited = Set<String>()
        for _ in 0..<5 {
            guard visited.insert(url).inserted else {
                throw TaobaoLoginException(issue: .verifyOnWeb)
            }
            let pathPart = url.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
                .first.map(String.init) ?? url
            if pathPart.contains("/iv/verify_modes") {
                return url
            }
            let result = try await TaobaoHttp.getNoRedirect(
                http: http,
                url: url,
                cookie: cookies.header(),
                referer: Self.loginPageUrl,
                ua: Self.loginUA
            )
            cookies.store(result.setCookies)
            if result.isRedirect {
                guard let location = result.location else {
                    throw TaobaoLoginException(issue: .incomplete)
                }
                url = try resolveLoginPage(base: url, next: location)
                continue
            }
            guard result.isSuccessful else {
                throw TaobaoLoginException(issue: .verifyOnWeb)
            }
            let body = result.bodyString
            if body.contains("window.ivModel") || body.contains("list_strategy_tpl") || body.contains("/iv/verify_modes") {
                return url
            }
            if let next = Self.firstMatch(in: body, regex: Self.loginCheckUrlRegex) {
                url = try resolveLoginPage(base: url, next: next)
                continue
            }
            return nil
        }
        throw TaobaoLoginException(issue: .verifyOnWeb)
    }

    private func parseAccountSelectPage(selectUrl: String) async throws {
        let page = try await get(url: selectUrl).bodyString
        let nsPage = page as NSString
        let matches = Self.accountObjRegex.matches(in: page, range: NSRange(location: 0, length: nsPage.length))
        var accounts: [TbAccountOption] = []
        for match in matches {
            let chunk = nsPage.substring(with: match.range)
            guard chunk.contains("\"uniqId\"") else { continue }
            let uniqId = Self.extractQuotedField("uniqId", from: chunk)
            if uniqId.isEmpty { continue }
            let nsChunk = chunk as NSString
            let mostFrequent = Self.mostFreqRegex.firstMatch(
                in: chunk,
                range: NSRange(location: 0, length: nsChunk.length)
            ) != nil || chunk.contains("\"isMostFrequently\":true")
            accounts.append(
                TbAccountOption(
                    uniqId: uniqId,
                    nick: Self.extractQuotedField("taobaoNick", from: chunk),
                    avatarUrl: Self.extractQuotedField("imageUrl", from: chunk),
                    mostFrequent: mostFrequent,
                    lastActiveTime: Self.extractQuotedField("lastActiveTime", from: chunk)
                )
            )
        }
        guard !accounts.isEmpty,
              let rawReturn = Self.firstGroup(in: page, regex: Self.returnUrlRegex) else {
            throw TaobaoLoginException(issue: .accountSelection)
        }
        let cleanedReturn = rawReturn.replacingOccurrences(of: "\\/", with: "/")
        lock.withLock {
            selectReturnUrl = cleanedReturn
            _pendingAccounts = accounts
        }
    }

    private func commonFields() -> [(String, String)] {
        let currentCsrf: String = {
            lock.lock()
            defer { lock.unlock() }
            return csrf
        }()
        return [
            ("isIframe", "false"),
            ("banThirdPartyCookie", "false"),
            ("documentReferer", ""),
            ("defaultView", "sms"),
            ("ua", ""),
            ("umidGetStatusVal", ""),
            ("screenPixel", "399x683"),
            ("navlanguage", "zh-CN"),
            ("navUserAgent", Self.loginUA),
            ("navPlatform", "Linux armv8l"),
            ("hitRSA2048Gray", "true"),
            ("bizEntrance", "taobao_h5"),
            ("bizName", "taobao"),
            ("_csrf", currentCsrf),
            ("lang", "zh_CN"),
            ("umidToken", ""),
            ("umidTag", "NOT_INIT"),
            ("weiBoMpBridge", ""),
            ("jsVersion", "0.10.37"),
            ("deviceId", cookies["cna"] ?? ""),
            ("pageTraceId", "215046e1\(nowMs())a324ad"),
        ]
    }

    private func get(url: String) async throws -> PickupHTTPResponse {
        let resp = try await TaobaoHttp.get(
            http: http,
            url: url,
            cookie: cookies.header(),
            referer: Self.loginPageUrl,
            ua: Self.loginUA,
            followRedirects: true
        )
        cookies.store(resp.setCookies)
        guard resp.isSuccessful else {
            throw PlatformError.networkError(
                platform: .taobao,
                cause: PickupTransportError("登录页 HTTP \(resp.statusCode)")
            )
        }
        return resp
    }

    private func post(url: String, fields: [(String, String)]) async throws -> PickupHTTPResponse {
        let resp = try await TaobaoHttp.postForm(
            http: http,
            url: url,
            fields: fields,
            cookie: cookies.header(),
            referer: Self.loginPageUrl,
            origin: "https://login.m.taobao.com",
            ua: Self.loginUA,
            followRedirects: false
        )
        cookies.store(resp.setCookies)
        if resp.statusCode == 429 {
            throw TaobaoLoginException(issue: .rateLimit)
        }
        if !resp.isSuccessful && !(url == Self.loginUrl && resp.isRedirect) {
            throw PlatformError.networkError(
                platform: .taobao,
                cause: PickupTransportError("登录接口 HTTP \(resp.statusCode)")
            )
        }
        return resp
    }

    // MARK: - Regex & Reply helpers

    private static func firstMatch(in text: String, regex: NSRegularExpression) -> String? {
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else {
            return nil
        }
        return ns.substring(with: match.range)
    }

    private static func firstGroup(in text: String, regex: NSRegularExpression) -> String? {
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              match.numberOfRanges > 1 else {
            return nil
        }
        let range = match.range(at: 1)
        guard range.location != NSNotFound else { return nil }
        return ns.substring(with: range)
    }

    private static func extractQuotedField(_ key: String, from chunk: String) -> String {
        let escaped = NSRegularExpression.escapedPattern(for: key)
        guard let regex = try? NSRegularExpression(pattern: "\"\(escaped)\"\\s*:\\s*\"([^\"]*)\""),
              let raw = firstGroup(in: chunk, regex: regex) else {
            return ""
        }
        return raw.replacingOccurrences(of: "\\/", with: "/")
    }

    /// 读取短信接口的新旧响应。只解析约定的对象层级，交由 JSON 解码处理转义。
    private struct SmsReply {
        private let records: [[String: PickupJSON]]

        init(body: String) throws {
            guard let root = try? PickupJSON.parseObject(body) else {
                throw TaobaoLoginException(issue: .unsupportedResponse)
            }
            var list: [[String: PickupJSON]] = [root]
            for field in ["content", "data"] {
                if let obj = root.optObject(field) {
                    list.append(obj)
                    if let nested = obj.optObject("data") {
                        list.append(nested)
                    }
                }
            }
            self.records = list
        }

        func field(_ key: String) -> String? {
            for item in records {
                if let value = item.nonBlankStr(key) {
                    return value
                }
            }
            return nil
        }

        func checkError() throws {
            let message = field("titleMsg") ?? field("errorMsg") ?? field("message") ?? ""
            let failed = records.contains { item in
                item.optStr("hasError") == "true" || item.optStr("success") == "false"
            }
                || ["fail", "error"].contains(field("loginResult") ?? "")
                || field("errorMsg") != nil
                || (field("titleMsg") != nil && field("loginResult") != "success" && field("redirectUrl") == nil)
            guard failed else { return }

            if ["安全验证", "安全校验", "人机验证", "滑块", "风险"].contains(where: { message.contains($0) }) {
                throw TaobaoLoginException(issue: .verifyOnWeb)
            }
            if ["频繁", "次数", "上限"].contains(where: { message.contains($0) }) {
                throw TaobaoLoginException(issue: .rateLimit)
            }
            if message.contains("过期") || message.contains("失效") {
                throw TaobaoLoginException(issue: .codeExpired)
            }
            if message.contains("校验码") || message.contains("验证码") {
                throw TaobaoLoginException(issue: .codeInvalid)
            }
            throw TaobaoLoginException(issue: .incomplete)
        }
    }
}
