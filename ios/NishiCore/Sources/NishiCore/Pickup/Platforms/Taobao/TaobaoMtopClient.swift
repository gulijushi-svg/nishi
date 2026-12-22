import Foundation

/// MTOP H5 网关直调客户端（与 Android TaobaoMtopClient 1:1 对齐）。
/// 支持两段式 `_m_h5_tk` 自动刷新（最多重试 1 次），并且始终禁止自动重定向。
public final class TaobaoMtopClient: @unchecked Sendable {
    /// mtop H5 网关
    public static let gateway = "https://h5api.m.taobao.com/h5/"

    /// 直调默认 Referer（身份码 TinyApp 所在域）
    public static let mtopReferer = "https://pages-fast.m.taobao.com/"

    /// 菜鸟出库码接口对齐的 Referer
    public static let h5Referer = "https://h5.m.taobao.com/"

    private let http: any PickupHTTPTransport
    private let nowMs: @Sendable () -> Int64
    private let lock = NSLock()
    /// `_m_h5_tk` 最新值缓存：key = 本次登录时间，value = (tk, tkEnc)
    private var tkCache: [Int64: (String, String?)] = [:]

    public init(
        http: any PickupHTTPTransport,
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.http = http
        self.nowMs = nowMs
    }

    /// mtop 标准调用：ret[0] 以 SUCCESS 开头返回完整响应 JSON 对象。
    public func request(
        cred: PickupCredential,
        api: String,
        version: String,
        data: String,
        referer: String = TaobaoMtopClient.mtopReferer
    ) async throws -> [String: PickupJSON] {
        let cacheKey = cred.capturedAt
        var retriedToken = false

        while true {
            let cachedEntry = readCachedTk(for: cacheKey)
            let token = MtH5Signer.extractToken(
                cachedEntry?.0 ?? TaobaoCookieStore.parse(cred.token)["_m_h5_tk"]
            )
            let t = String(nowMs())
            let sign = MtH5Signer.sign(token: token, t: t, appKey: MtH5Signer.appKey, data: data)

            // URL 参数顺序对齐上游：jsv/appKey/t/sign/api/v/needLogin/type/dataType/data
            let url = "\(Self.gateway)\(api.lowercased())/\(version.lowercased())/"
                + "?jsv=2.7.4&appKey=\(MtH5Signer.appKey)"
                + "&t=\(t)&sign=\(sign)"
                + "&api=\(TaobaoHttp.urlEncode(api))&v=\(TaobaoHttp.urlEncode(version))"
                + "&needLogin=true&type=originaljson&dataType=json&data=\(TaobaoHttp.urlEncode(data))"

            let resp = try await TaobaoHttp.getNoRedirect(
                http: http,
                url: url,
                cookie: cookieHeader(cred: cred, cachedTk: cachedEntry),
                referer: referer
            )
            if resp.statusCode == 429 {
                throw PlatformError.rateLimited(platform: .taobao)
            }
            guard resp.isSuccessful else {
                throw PlatformError.networkError(
                    platform: .taobao,
                    cause: PickupTransportError("mtop 网关 HTTP \(resp.statusCode)")
                )
            }

            let newTk = Self.setCookieValue(resp.setCookies, name: "_m_h5_tk")
            let newTkEnc = Self.setCookieValue(resp.setCookies, name: "_m_h5_tk_enc")
            if let newTk {
                writeCachedTk((newTk, newTkEnc), for: cacheKey)
            }

            let json: [String: PickupJSON]
            do {
                json = try PickupJSON.parseObject(resp.bodyString)
            } catch {
                throw PlatformError.parseFailed(platform: .taobao, detail: "mtop 响应非 JSON")
            }

            let ret = json.optArray("ret")?.first?.primitiveContent ?? ""
            if ret.hasPrefix("SUCCESS") {
                return json
            }
            if ret.contains("TOKEN_EMPTY") || ret.contains("TOKEN_EXPIRED") || ret.contains("TOKEN_EXOIRED") {
                if retriedToken {
                    throw PlatformError.needRelogin(platform: .taobao)
                }
                retriedToken = true
                if newTk == nil {
                    removeCachedTk(for: cacheKey)
                }
                continue
            }
            if ret.contains("SESSION_EXPIRED") {
                throw PlatformError.needRelogin(platform: .taobao)
            }
            if ret.contains("LIMIT") {
                throw PlatformError.rateLimited(platform: .taobao)
            }
            if CainiaoIdentity.missingProfile(ret) {
                throw PlatformError.needActivate(
                    platform: .taobao,
                    detail: "菜鸟驿站暂无档案",
                    requirement: .profile
                )
            }
            throw PlatformError.parseFailed(platform: .taobao, detail: "平台暂未提供可用数据")
        }
    }

    private func cookieHeader(cred: PickupCredential, cachedTk: (String, String?)?) -> String {
        let store = TaobaoCookieStore.parse(cred.token)
        if let (tk, enc) = cachedTk {
            if !tk.isEmpty { store["_m_h5_tk"] = tk }
            if let enc { store["_m_h5_tk_enc"] = enc }
        }
        return store.header()
    }

    private func readCachedTk(for key: Int64) -> (String, String?)? {
        lock.lock()
        defer { lock.unlock() }
        return tkCache[key]
    }

    private func writeCachedTk(_ value: (String, String?), for key: Int64) {
        lock.lock()
        defer { lock.unlock() }
        tkCache[key] = value
    }

    private func removeCachedTk(for key: Int64) {
        lock.lock()
        defer { lock.unlock() }
        tkCache.removeValue(forKey: key)
    }

    private static func setCookieValue(_ lines: [String], name: String) -> String? {
        let prefix = "\(name)="
        for line in lines {
            let pair = line.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false)
                .first.map(String.init)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if pair.hasPrefix(prefix) {
                let value = String(pair.dropFirst(prefix.count))
                if !value.isEmpty { return value }
            }
        }
        return nil
    }
}
