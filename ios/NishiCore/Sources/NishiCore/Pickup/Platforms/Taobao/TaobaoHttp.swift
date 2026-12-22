import Foundation

/// 与 Android `TB_UA` 一致的桌面 UA
public let taobaoDefaultUserAgent =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"

/// 淘宝 HTTPS 来源校验传输包装器：拒绝向非 `.taobao.com` 或非 HTTPS 地址发送凭据请求。
public final class TaobaoOriginGuardedTransport: PickupHTTPTransport, Sendable {
    private let base: any PickupHTTPTransport

    public init(base: any PickupHTTPTransport) {
        self.base = base
    }

    public func send(_ request: URLRequest, followRedirects: Bool) async throws -> PickupHTTPResponse {
        guard let url = request.url, PickupPlatform.taobao.acceptsLoginUrl(url) else {
            throw PickupTransportError("淘宝登录地址无效")
        }
        return try await base.send(request, followRedirects: followRedirects)
    }
}

/// 扁平保序 Cookie 存储（与 Android TaobaoCookieStore 1:1 对齐）。
/// 只取 Set-Cookie 首个分号前的键值对，值为 deleted 或空时删除；不区分域/路径。
public final class TaobaoCookieStore: @unchecked Sendable {
    private let lock = NSLock()
    private var orderedKeys: [String] = []
    private var values: [String: String] = [:]

    public init(initial: [(String, String)] = []) {
        for (k, v) in initial {
            if values[k] == nil { orderedKeys.append(k) }
            values[k] = v
        }
    }

    /// 解析 Set-Cookie 头列表
    public func store(_ setCookieHeaders: [String]) {
        lock.lock()
        defer { lock.unlock() }
        for line in setCookieHeaders {
            let pair = line.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false)
                .first.map(String.init)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard let eq = pair.firstIndex(of: "="), eq > pair.startIndex else { continue }
            let name = String(pair[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let value = String(pair[pair.index(after: eq)...])
            if value == "deleted" || value.isEmpty {
                values.removeValue(forKey: name)
                orderedKeys.removeAll { $0 == name }
            } else {
                if values[name] == nil { orderedKeys.append(name) }
                values[name] = value
            }
        }
    }

    /// 拼 Cookie 请求头（`k=v; k2=v2`）
    public func header() -> String {
        lock.lock()
        defer { lock.unlock() }
        return orderedKeys.compactMap { k in values[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
    }

    public subscript(name: String) -> String? {
        get {
            lock.lock()
            defer { lock.unlock() }
            return values[name]
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            if let newValue {
                if values[name] == nil { orderedKeys.append(name) }
                values[name] = newValue
            } else {
                values.removeValue(forKey: name)
                orderedKeys.removeAll { $0 == name }
            }
        }
    }

    /// 网页返回的分号后不一定有空格，值本身也可能含等号。
    @discardableResult
    public func mergeHeader(_ header: String) -> TaobaoCookieStore {
        lock.lock()
        defer { lock.unlock() }
        for segment in header.split(separator: ";", omittingEmptySubsequences: false) {
            guard let eq = segment.firstIndex(of: "="), eq > segment.startIndex else { continue }
            let name = String(segment[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty else { continue }
            let value = String(segment[segment.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if values[name] == nil { orderedKeys.append(name) }
            values[name] = value
        }
        return self
    }

    public static func parse(_ cookieString: String) -> TaobaoCookieStore {
        TaobaoCookieStore().mergeHeader(cookieString)
    }
}

/// 淘宝 HTTP 辅助方法（与 Android TaobaoHttp.kt 对齐）
public enum TaobaoHttp {
    private static let unreservedAllowed = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    )

    public static func urlEncode(_ raw: String) -> String {
        raw.addingPercentEncoding(withAllowedCharacters: unreservedAllowed) ?? raw
    }

    public static func formBody(_ fields: [(String, String)]) -> Data {
        let encoded = fields.map { "\(urlEncode($0.0))=\(urlEncode($0.1))" }.joined(separator: "&")
        return Data(encoded.utf8)
    }

    public static func get(
        http: any PickupHTTPTransport,
        url urlString: String,
        cookie: String,
        referer: String,
        ua: String = taobaoDefaultUserAgent,
        followRedirects: Bool = true
    ) async throws -> PickupHTTPResponse {
        guard let url = URL(string: urlString) else {
            throw PlatformError.networkError(platform: .taobao, cause: PickupTransportError("无效 URL"))
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue(ua, forHTTPHeaderField: "User-Agent")
        request.setValue(referer, forHTTPHeaderField: "Referer")
        if !cookie.isEmpty {
            request.setValue(cookie, forHTTPHeaderField: "Cookie")
        }
        return try await send(http: http, request: request, followRedirects: followRedirects)
    }

    public static func getNoRedirect(
        http: any PickupHTTPTransport,
        url urlString: String,
        cookie: String,
        referer: String,
        ua: String = taobaoDefaultUserAgent
    ) async throws -> PickupHTTPResponse {
        try await get(
            http: http,
            url: urlString,
            cookie: cookie,
            referer: referer,
            ua: ua,
            followRedirects: false
        )
    }

    public static func postForm(
        http: any PickupHTTPTransport,
        url urlString: String,
        fields: [(String, String)],
        cookie: String,
        referer: String,
        origin: String?,
        ua: String = taobaoDefaultUserAgent,
        followRedirects: Bool = false
    ) async throws -> PickupHTTPResponse {
        guard let url = URL(string: urlString) else {
            throw PlatformError.networkError(platform: .taobao, cause: PickupTransportError("无效 URL"))
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(ua, forHTTPHeaderField: "User-Agent")
        request.setValue(referer, forHTTPHeaderField: "Referer")
        request.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        if let origin {
            request.setValue(origin, forHTTPHeaderField: "Origin")
        }
        if !cookie.isEmpty {
            request.setValue(cookie, forHTTPHeaderField: "Cookie")
        }
        request.httpBody = formBody(fields)
        return try await send(http: http, request: request, followRedirects: followRedirects)
    }

    private static func send(
        http: any PickupHTTPTransport,
        request: URLRequest,
        followRedirects: Bool
    ) async throws -> PickupHTTPResponse {
        do {
            return try await http.send(request, followRedirects: followRedirects)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: .taobao, cause: error)
        }
    }
}
