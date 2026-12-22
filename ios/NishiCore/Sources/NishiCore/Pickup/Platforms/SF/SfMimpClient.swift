import Foundation

/// 顺丰 MIMP H5 独立登录与校园取件客户端（与 Android SfMimpClient 1:1 对齐）。
public final class SfMimpClient: Sendable {
    public static let mimpBase = "https://mcs-mimp-web.sf-express.com"
    public static let mimpCreateIdentityCode =
        "\(mimpBase)/mcs-mimp/commonPost/~memberManage~studentService~createIdentityCode"
    public static let mimpQueryWaitingWaybill =
        "\(mimpBase)/mcs-mimp/commonPost/~memberManage~studentService~queryStudentWaittingWaybill"

    private static let mimpSecret = "wwesldfs29aniversaryvdld29"
    private static let mimpSysCode = "MCS-MIMP-CORE"
    private static let mimpChannel = "weixin"
    private static let mimpPlatform = "OTHER"
    private static let mimpOrigin = "https://mcs-mimp-web.sf-express.com"
    private static let mimpReferer =
        "https://mcs-mimp-web.sf-express.com/origin/a/mimp-member-right/campusZoneId"
    private static let userAgent =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36"

    private static let authExpiredCodes: Set<String> = [
        "401", "10001", "10002", "100111", "NOT_LOGIN", "USER_NOT_LOGIN", "SESSION_EXPIRED", "S0001",
    ]
    private static let authExpiredKeywords = [
        "登录", "失效", "超时", "未认证", "会话", "session", "login", "token",
    ]

    private let http: any PickupHTTPTransport
    private let onCookieRefreshed: (@Sendable (String, String) -> Void)?
    private let nowMs: @Sendable () -> Int64

    public init(
        http: any PickupHTTPTransport = URLSessionPickupHTTPTransport(),
        onCookieRefreshed: (@Sendable (String, String) -> Void)? = nil,
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.http = http
        self.onCookieRefreshed = onCookieRefreshed
        self.nowMs = nowMs
    }

    // MARK: - ① 发码

    /// POST /mcs-mimp/sendValidCode body {"sendMobile":..,"captcha_args":{极验四件套}}
    @discardableResult
    public func sendValidCode(phone: String, gt: [String: String]) async throws -> [String: PickupJSON] {
        let payload: PickupJSON = .object([
            "sendMobile": .string(phone),
            "captcha_args": .object([
                "lot_number": .string(gt["lot_number"] ?? ""),
                "captcha_output": .string(gt["captcha_output"] ?? ""),
                "pass_token": .string(gt["pass_token"] ?? ""),
                "gen_time": .string(gt["gen_time"] ?? ""),
            ]),
        ])
        let request = try mimpRequest(apiPath: "/mcs-mimp/sendValidCode", body: payload.toJSONString())
        let env = try await exec(request)
        try mimpBizCheck(env, what: "发送验证码失败")
        return env
    }

    // MARK: - ② 登录

    /// POST /mcs-mimp/loginByMobile，成功后从 Set-Cookie 收集 MIMP 会话并拼成 Cookie 串。
    public func loginByMobile(phone: String, smsCode: String) async throws -> String {
        let payload: PickupJSON = .object([
            "channel": .string("WEIXIN"),
            "mobile": .string(phone),
            "validCode": .string(smsCode),
            "from": .string("weixin"),
        ])
        let request = try mimpRequest(apiPath: "/mcs-mimp/loginByMobile", body: payload.toJSONString())
        let resp: PickupHTTPResponse
        do {
            resp = try await http.send(request, followRedirects: false)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: .sf, cause: error)
        }
        guard resp.isSuccessful else {
            throw PlatformError.networkError(platform: .sf, cause: PickupTransportError("HTTP \(resp.statusCode)"))
        }
        let env = try parseJsonObject(resp.bodyString)
        try mimpBizCheck(env, what: "登录失败")

        var orderedKeys: [String] = []
        var cookies: [String: String] = [:]
        for sc in resp.setCookies {
            if Self.isExpiredSetCookie(sc) { continue }
            let kv = sc.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
            guard let eq = kv.firstIndex(of: "="), eq > kv.startIndex else { continue }
            let k = String(kv[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let v = String(kv[kv.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !k.isEmpty && !v.isEmpty {
                if cookies[k] == nil { orderedKeys.append(k) }
                cookies[k] = v
            }
        }
        let hasSession = cookies.keys.contains {
            $0 == "sessionId" || $0 == "JSESSIONID" || $0 == "_login_user_id_"
        }
        guard hasSession else {
            throw PlatformError.parseFailed(platform: .sf, detail: "登录失败：响应未携带 MIMP 会话 Cookie")
        }
        return orderedKeys.compactMap { k in cookies[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
    }

    // MARK: - ③ 身份码

    /// POST MIMP createIdentityCode（固定密钥签名 + 全量 Cookie），body {}。
    public func createIdentityCode(cookieHeader: String) async throws -> String {
        let request = try signedPostRequest(urlString: Self.mimpCreateIdentityCode, cookieHeader: cookieHeader)
        let env = try await exec(request, currentCookieHeader: cookieHeader)
        if env.optBool("success") == true,
           let code = env.optStr("obj"),
           !code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return code
        }
        try throwMimpAuthOrParseError(env, prefix: "顺丰身份码获取失败")
    }

    // MARK: - ④ 待取快递列表

    /// POST MIMP queryStudentWaittingWaybill（固定密钥签名 + 全量 Cookie），body {}。
    public func queryStudentWaittingWaybill(cookieHeader: String) async throws -> [PickupJSON] {
        let request = try signedPostRequest(urlString: Self.mimpQueryWaitingWaybill, cookieHeader: cookieHeader)
        let env = try await exec(request, currentCookieHeader: cookieHeader)
        if env.optBool("success") == true {
            return env.optArray("obj") ?? []
        }
        try throwMimpAuthOrParseError(env, prefix: "顺丰查询失败")
    }

    // MARK: - Internal helpers

    private func signedPostRequest(urlString: String, cookieHeader: String) throws -> URLRequest {
        guard let url = URL(string: urlString) else {
            throw PlatformError.parseFailed(platform: .sf, detail: "无效请求地址")
        }
        let ts = nowMs()
        let signature = SfSigner.md5Hex("token=\(Self.mimpSecret)&timestamp=\(ts)&sysCode=\(Self.mimpSysCode)")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = Data("{}".utf8)
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json, text/plain, */*", forHTTPHeaderField: "Accept")
        request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
        request.setValue(String(ts), forHTTPHeaderField: "timestamp")
        request.setValue(signature, forHTTPHeaderField: "signature")
        request.setValue(Self.mimpSysCode, forHTTPHeaderField: "sysCode")
        request.setValue(Self.mimpChannel, forHTTPHeaderField: "channel")
        request.setValue(Self.mimpPlatform, forHTTPHeaderField: "platform")
        request.setValue(Self.mimpOrigin, forHTTPHeaderField: "Origin")
        request.setValue(Self.mimpReferer, forHTTPHeaderField: "Referer")
        request.setValue(cookieHeader, forHTTPHeaderField: "Cookie")
        return request
    }

    private func mimpRequest(apiPath: String, body: String) throws -> URLRequest {
        guard let url = URL(string: "\(Self.mimpBase)\(apiPath)") else {
            throw PlatformError.parseFailed(platform: .sf, detail: "无效请求地址")
        }
        let ts = nowMs()
        let signature = SfSigner.md5Hex("token=\(Self.mimpSecret)&timestamp=\(ts)&sysCode=\(Self.mimpSysCode)")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = Data(body.utf8)
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json, text/plain, */*", forHTTPHeaderField: "Accept")
        request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
        request.setValue(String(ts), forHTTPHeaderField: "timestamp")
        request.setValue(signature, forHTTPHeaderField: "signature")
        request.setValue(Self.mimpSysCode, forHTTPHeaderField: "sysCode")
        request.setValue(Self.mimpChannel, forHTTPHeaderField: "channel")
        request.setValue(Self.mimpPlatform, forHTTPHeaderField: "platform")
        request.setValue(Self.mimpOrigin, forHTTPHeaderField: "Origin")
        request.setValue("\(Self.mimpBase)/login", forHTTPHeaderField: "Referer")
        return request
    }

    private func mimpBizCheck(_ env: [String: PickupJSON], what: String) throws {
        if let errCode = env.optStr("errorCode"),
           !errCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
           errCode != "null" {
            let msg = env.optStr("errorMessage") ?? env.optStr("message") ?? errCode
            throw PlatformError.parseFailed(platform: .sf, detail: "\(what)：\(msg)")
        }
        if env.optBool("success") == false {
            let msg = env.optStr("errorMessage") ?? env.optStr("message") ?? "未知错误"
            throw PlatformError.parseFailed(platform: .sf, detail: "\(what)：\(msg)")
        }
    }

    private func throwMimpAuthOrParseError(_ env: [String: PickupJSON], prefix: String) throws -> Never {
        let errCode = (env.optStr("errorCode") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let errMsg = (env.optStr("errorMessage") ?? env.optStr("message") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let isAuthExpired = Self.authExpiredCodes.contains(errCode.uppercased())
            || Self.authExpiredKeywords.contains(where: { errMsg.localizedCaseInsensitiveContains($0) })
            || (errCode.isEmpty && errMsg.isEmpty)
        if isAuthExpired {
            throw PlatformError.needRelogin(platform: .sf)
        }
        throw PlatformError.parseFailed(platform: .sf, detail: "\(prefix)：\(errMsg.isEmpty ? errCode : errMsg)")
    }

    private func exec(_ request: URLRequest, currentCookieHeader: String? = nil) async throws -> [String: PickupJSON] {
        let resp: PickupHTTPResponse
        do {
            resp = try await http.send(request, followRedirects: false)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: .sf, cause: error)
        }

        let baseUrl = resp.url ?? request.url
        let loginRedirect: Bool
        if resp.isRedirect,
           let location = resp.location,
           let baseUrl,
           let resolved = URL(string: location, relativeTo: baseUrl)?.absoluteURL {
            loginRedirect = resolved.path.localizedCaseInsensitiveContains("login")
        } else {
            loginRedirect = false
        }
        if resp.statusCode == 401 || loginRedirect {
            throw PlatformError.needRelogin(platform: .sf)
        }
        guard resp.isSuccessful else {
            throw PlatformError.networkError(platform: .sf, cause: PickupTransportError("HTTP \(resp.statusCode)"))
        }

        let bodyText = resp.bodyString
        let redirectedToLogin = baseUrl?.path.localizedCaseInsensitiveContains("login") ?? false
        if redirectedToLogin || bodyText.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("<") {
            throw PlatformError.needRelogin(platform: .sf)
        }

        let env = try parseJsonObject(bodyText)
        if let currentCookieHeader, env.optBool("success") == true, !resp.setCookies.isEmpty {
            if let merged = Self.mergeSetCookies(existingHeader: currentCookieHeader, setCookies: resp.setCookies) {
                onCookieRefreshed?(currentCookieHeader, merged)
            }
        }
        return env
    }

    private func parseJsonObject(_ text: String) throws -> [String: PickupJSON] {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw PlatformError.parseFailed(platform: .sf, detail: "空响应体")
        }
        do {
            return try PickupJSON.parseObject(text)
        } catch {
            throw PlatformError.parseFailed(platform: .sf, detail: "响应非 JSON 对象")
        }
    }

    public static func isExpiredSetCookie(_ setCookie: String) -> Bool {
        let parts = setCookie.split(separator: ";").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        for attr in parts.dropFirst() {
            if attr.lowercased().hasPrefix("max-age=") {
                let raw = String(attr.dropFirst("max-age=".count)).trimmingCharacters(in: .whitespacesAndNewlines)
                if let maxAge = Int64(raw), maxAge <= 0 { return true }
            }
            if attr.lowercased().hasPrefix("expires=") && attr.contains("1970") {
                return true
            }
        }
        return false
    }

    public static func mergeSetCookies(existingHeader: String, setCookies: [String]) -> String? {
        guard !setCookies.isEmpty else { return nil }
        var orderedKeys: [String] = []
        var map: [String: String] = [:]
        for part in existingHeader.split(separator: ";") {
            guard let eq = part.firstIndex(of: "="), eq > part.startIndex else { continue }
            let k = String(part[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let v = String(part[part.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !k.isEmpty && !v.isEmpty {
                if map[k] == nil { orderedKeys.append(k) }
                map[k] = v
            }
        }
        var changed = false
        for sc in setCookies {
            if isExpiredSetCookie(sc) { continue }
            let kv = sc.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
            guard let eq = kv.firstIndex(of: "="), eq > kv.startIndex else { continue }
            let k = String(kv[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let v = String(kv[kv.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !k.isEmpty && !v.isEmpty && map[k] != v {
                if map[k] == nil { orderedKeys.append(k) }
                map[k] = v
                changed = true
            }
        }
        guard changed else { return nil }
        return orderedKeys.compactMap { k in map[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
    }
}
