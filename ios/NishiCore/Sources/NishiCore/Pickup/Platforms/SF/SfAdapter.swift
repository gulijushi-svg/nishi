import Foundation

/// 顺丰适配器（与 Android SfAdapter 1:1 对齐）。
/// - 主链路：MIMP H5 独立短信登录（极验 v4 四件套发码 → loginByMobile 落会话 → createIdentityCode 取 10 位静态段 → 本地伪动态公式出码）
/// - 旧驿收发链路（YJY-Auth JWT / wx.login code 兜底）：SfSigner 签名 + SfCrypto AES-ECB 解密。
public final class SfAdapter: PlatformAdapter, @unchecked Sendable {
    public static let epochOffset: Int64 = 1_640_010_000
    public static let acs = "ACS"

    /// 本地伪动态身份码公式：`{Unix秒 - 1640010000}ACS{10位静态段}`
    public static func build(timeSec: Int64, staticSeg: String) -> String {
        NishiRollout.execute(
            .pickup,
            native: { "\(timeSec - epochOffset)\(acs)\(staticSeg)" },
            generated: { NishiPickup.buildSfIdentityCode(timeSec, staticSeg) }
        )
    }

    private static let baseUrl = "https://ant.yshoufa.com"
    private static let appId = "wx9aa8425de154698d"
    private static let pathLogin = "/e-mini/mini/login"
    private static let pathLoginUserInfo = "/e-uc/user/v2/loginUserInfo"
    private static let pathCredentialPerson = "/e-mini/mini/credentialPerson"
    private static let pathSearchWaybill = "/e-mini/mini/searchWaybill"
    private static let pathGetWaybillInfo = "/e-mini/warehouse/getWaybillInfo"
    private static let pathGetWaybillPickupCodeV2 = "/e-mini/warehouse/v2/getWaybillPickupCode"
    private static let pathRouteDetail = "/e-order/order/mini/route/detail"
    private static let expressBrandCode = "SF"

    private static let sfTimeKeys = ["acceptTime", "opTime", "time", "scanTime", "operTime"]
    private static let sfDescKeys = ["remark", "opDesc", "description", "content", "desc", "opName"]
    private static let pageSize = 10
    private static let pickupProbePages = 5
    private static let refreshPeriodMs: Int64 = 180_000
    private static let waybillMissCodes: Set<String> = [
        "e-mini_1000_B_100",
        "e-mini_1000_B_101",
        "e-mini_1000_B_102",
    ]

    public let platform: PickupPlatform = .sf
    public let loginMode: LoginMode = .phoneCode

    private let http: any PickupHTTPTransport
    private let mimp: SfMimpClient
    private let throttleGate: ThrottleGate
    private let nowMs: @Sendable () -> Int64

    public init(
        http: any PickupHTTPTransport = URLSessionPickupHTTPTransport(timeoutInterval: 30),
        onCookieRefreshed: (@Sendable (String, String) -> Void)? = nil,
        minCallIntervalMs: Int64 = 3_000,
        jitterMs: Int64 = 1_000,
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.http = http
        self.mimp = SfMimpClient(http: http, onCookieRefreshed: onCookieRefreshed, nowMs: nowMs)
        self.throttleGate = ThrottleGate(minIntervalMs: minCallIntervalMs, jitterMs: jitterMs, nowMs: nowMs)
        self.nowMs = nowMs
    }

    // MARK: - 登录

    public func sendSmsCode(phone: String) async throws {
        try await sendSmsCode(phone: phone, gt: nil)
    }

    public func sendSmsCode(phone: String, gt: [String: String]?) async throws {
        let filtered = (gt ?? [:]).filter { !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        guard !filtered.isEmpty else {
            throw PlatformError.parseFailed(platform: platform, detail: "缺少极验四件套，请先完成滑块验证")
        }
        _ = try await mimp.sendValidCode(phone: phone, gt: filtered)
    }

    public func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
        let cookieHeader = try await mimp.loginByMobile(phone: phone, smsCode: smsCode)
        let cred = PickupCredential(
            platform: platform,
            token: cookieHeader,
            extra: [
                "mobile": phone,
                "mimp": "1",
            ],
            capturedAt: nowMs()
        )
        do {
            let segment = try await mintStaticSeg(cookieHeader: cookieHeader)
            var nextExtra = cred.extra
            nextExtra["staticSeg"] = segment
            return cred.updating(extra: nextExtra)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            return cred
        }
    }

    /// Cookie → createIdentityCode，取 ACS 后 10 位静态段。
    public func mintStaticSeg(cookieHeader: String) async throws -> String {
        let code = try await mimp.createIdentityCode(cookieHeader: cookieHeader)
        guard let range = code.range(of: Self.acs) else {
            throw PlatformError.parseFailed(platform: platform, detail: "身份码结构异常：缺少 10 位静态段")
        }
        let seg = String(code[range.upperBound...])
        guard seg.count == 10 else {
            throw PlatformError.parseFailed(platform: platform, detail: "身份码结构异常：缺少 10 位静态段")
        }
        return seg
    }

    /// 旧链路：wx.login code 换 YJY-Auth JWT。
    public func loginWithWxCode(_ code: String) async throws -> PickupCredential {
        let env = try await call(
            token: "",
            method: "POST",
            path: Self.pathLogin,
            body: .object([
                "code": .string(code),
                "appid": .string(Self.appId),
            ])
        )
        guard let data = try requireData(env)?.objectValue else {
            throw PlatformError.parseFailed(platform: platform, detail: "登录响应 data 非 JSON 对象")
        }
        guard let token = data.optStr("accessToken") else {
            throw PlatformError.parseFailed(platform: platform, detail: "登录响应缺 accessToken")
        }
        var extra: [String: String] = [:]
        if let userId = data.optStr("userId") { extra["userId"] = userId }
        if let mobile = data.optStr("mobile") { extra["mobile"] = mobile }
        if let exp = SfCrypto.parseJwtExp(token) { extra["exp"] = String(exp) }
        return PickupCredential(platform: platform, token: token, extra: extra, capturedAt: nowMs())
    }

    public func loginUrl() -> String { "" }

    public func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? { nil }

    // MARK: - 身份码

    public func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        if let seg = cred.extra["staticSeg"], seg.count == 10 {
            return localIdentityCode(staticSeg: seg)
        }
        if cred.extra["mimp"] == "1" && !cred.token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let content = try await mimp.createIdentityCode(cookieHeader: cred.token)
            return IdentityCode(
                platform: platform,
                type: .barcode,
                content: content,
                expireAt: nowMs() + Self.refreshPeriodMs
            )
        }
        guard let data = try await fetchIdCodeRaw(cred: cred) else {
            throw PlatformError.parseFailed(platform: platform, detail: "credentialPerson 响应缺 data")
        }
        return IdentityCode(
            platform: platform,
            type: .barcode,
            content: data,
            expireAt: nowMs() + Self.refreshPeriodMs
        )
    }

    private func fetchIdCodeRaw(cred: PickupCredential) async throws -> String? {
        let env = try await call(token: cred.token, method: "POST", path: Self.pathCredentialPerson, body: .object([:]))
        return try requireData(env)?.primitiveContent
    }

    private func localIdentityCode(staticSeg: String) -> IdentityCode {
        let now = nowMs()
        return IdentityCode(
            platform: platform,
            type: .barcode,
            content: Self.build(timeSec: now / 1000, staticSeg: staticSeg),
            expireAt: now + Self.refreshPeriodMs
        )
    }

    // MARK: - 登录态校验

    public func checkAlive(cred: PickupCredential) async throws -> Bool {
        if cred.extra["mimp"] == "1" {
            if cred.token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
            do {
                _ = try await mimp.queryStudentWaittingWaybill(cookieHeader: cred.token)
                return true
            } catch PlatformError.needRelogin {
                return false
            }
        }
        if let expSec = SfCrypto.parseJwtExp(cred.token), (nowMs() / 1000) >= expSec {
            return false
        }
        do {
            let env = try await call(token: cred.token, method: "GET", path: Self.pathLoginUserInfo)
            return env.optBool("success") == true || env.optStr("code") == "200"
        } catch PlatformError.needRelogin {
            return false
        }
    }

    // MARK: - 快递列表 / 取件码 / 详情

    public func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] {
        if cred.extra["mimp"] == "1" && !cred.token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if page > 1 { return [] }
            let list = try await mimp.queryStudentWaittingWaybill(cookieHeader: cred.token)
            return list.compactMap { el in
                el.objectValue.map(mapCampusExpress)
            }
        }
        let env = try await call(token: cred.token, method: "POST", path: Self.pathSearchWaybill, body: searchWaybillBody(page: page))
        guard let records = try requireData(env)?.objectValue?.optArray("records") else {
            return []
        }
        return records.compactMap { el in
            el.objectValue.map(mapExpress)
        }
    }

    public func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        if expressId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return nil }
        if cred.extra["mimp"] == "1" { return nil }

        var stationIds: [String] = []
        var seenStations = Set<String>()
        for page in 1...Self.pickupProbePages {
            let env = try await call(token: cred.token, method: "POST", path: Self.pathSearchWaybill, body: searchWaybillBody(page: page))
            guard let records = try requireData(env)?.objectValue?.optArray("records"), !records.isEmpty else {
                break
            }
            for rec in records {
                guard let obj = rec.objectValue else { continue }
                if let sid = obj.optStr("stationId"), seenStations.insert(sid).inserted {
                    stationIds.append(sid)
                }
                if let billCode = obj.optStr("billCode"), billCode.caseInsensitiveCompare(expressId) == .orderedSame {
                    if Self.isCollected(obj) { return nil }
                    if let hit = Self.sfPickup(item: obj, requested: expressId) { return hit }
                }
            }
        }

        for sid in stationIds {
            let env = try await call(
                token: cred.token,
                method: "POST",
                path: Self.pathGetWaybillInfo,
                body: .object([
                    "billCode": .string(expressId),
                    "stationId": .string(sid),
                ])
            )
            if let bizCode = env.optStr("code"), Self.waybillMissCodes.contains(bizCode) {
                continue
            }
            guard let data = try requireData(env)?.objectValue else { continue }
            if let hit = Self.sfPickup(item: data, requested: expressId) { return hit }
        }
        return nil
    }

    public func fetchPickupCodeWithSuffix(
        cred: PickupCredential,
        billCode: String,
        mobileSuffix: String
    ) async throws -> PickupCode? {
        if cred.extra["mimp"] == "1" ||
            billCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            mobileSuffix.count != 4 {
            return nil
        }

        var stationIds: [String] = []
        var seenStations = Set<String>()
        for page in 1...2 {
            let env = try await call(token: cred.token, method: "POST", path: Self.pathSearchWaybill, body: searchWaybillBody(page: page))
            guard let records = try requireData(env)?.objectValue?.optArray("records") else { break }
            for rec in records {
                guard let record = rec.objectValue else { continue }
                if let code = record.optStr("billCode"),
                   code.caseInsensitiveCompare(billCode) == .orderedSame,
                   Self.isCollected(record) {
                    return nil
                }
                if let sid = record.optStr("stationId"), seenStations.insert(sid).inserted {
                    stationIds.append(sid)
                }
            }
            if records.isEmpty { break }
        }

        for sid in stationIds {
            let env = try await call(
                token: cred.token,
                method: "POST",
                path: Self.pathGetWaybillPickupCodeV2,
                body: .object([
                    "billCode": .string(billCode),
                    "mobileSuffix": .string(mobileSuffix),
                    "stationId": .string(sid),
                ])
            )
            if let bizCode = env.optStr("code"), Self.waybillMissCodes.contains(bizCode) {
                continue
            }
            guard let data = try requireData(env)?.objectValue else { continue }
            if let hit = Self.sfPickup(item: data, requested: billCode) { return hit }
        }
        return nil
    }

    public func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        if cred.extra["mimp"] == "1" { return nil }
        guard let billCode = item.trackingNo, !billCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let env: [String: PickupJSON]
        do {
            env = try await call(
                token: cred.token,
                method: "GET",
                path: Self.pathRouteDetail,
                query: [
                    "billCode": billCode,
                    "expressBrandCode": Self.expressBrandCode,
                ]
            )
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            return nil
        }
        guard let data = try? requireData(env) else { return nil }
        let nodes = findTracks(data)
        guard !nodes.isEmpty else { return nil }
        return ExpressDetail(
            trackingNo: billCode,
            courier: "顺丰速运",
            goodsName: item.summary,
            tracks: nodes.map { o in
                TrackPoint(
                    opName: o.optStr("opName") ?? o.optStr("status"),
                    opTime: o.optStr("acceptTime") ?? o.optStr("opTime") ?? o.optStr("time"),
                    description: o.optStr("remark") ?? o.optStr("opDesc")
                        ?? o.optStr("description") ?? o.optStr("content")
                )
            }
        )
    }

    // MARK: - Mapping & parsing

    private func mapCampusExpress(_ o: [String: PickupJSON]) -> ExpressItem {
        let store = o.optStr("storeName") ?? ""
        let pickUpCode = o.optStr("pickUpCode")
        let waitingType = o.optStr("waitingPickType") ?? ""
        let fengchao = waitingType == "1"
        let rawId = [store, pickUpCode ?? "", waitingType].joined(separator: "|")
        let id = rawId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "campus" : rawId
        let contacts = [
            o.optStr("originateContacts").map { "寄 \($0)" },
            o.optStr("destinationContacts").map { "收 \($0)" },
        ].compactMap { $0 }.joined(separator: " · ")

        return ExpressItem(
            id: id,
            platform: .sf,
            station: fengchao ? "\(store)（丰巢柜）" : store,
            stationAddress: nil,
            trackingNo: nil,
            pickupCode: pickUpCode,
            summary: contacts.isEmpty ? nil : contacts,
            status: .waitPickup,
            arrivedAt: nil,
            fetchDeadline: nil,
            raw: o.toJSONString()
        )
    }

    private func mapExpress(_ o: [String: PickupJSON]) -> ExpressItem {
        let billCode = o.optStr("billCode") ?? ""
        let state = o.optStr("state")
        let status: ExpressStatus
        if Self.isCollected(o) {
            status = .picked
        } else if state == "wait_out_warehouse" {
            status = .waitPickup
        } else {
            status = .unknown
        }
        return ExpressItem(
            id: billCode,
            platform: .sf,
            station: o.optStr("stationName") ?? "",
            stationAddress: nil,
            trackingNo: billCode,
            pickupCode: Self.sfPickup(item: o, requested: billCode)?.code,
            summary: nil,
            status: status,
            arrivedAt: o.optInt64("inTime"),
            fetchDeadline: nil,
            raw: o.toJSONString()
        )
    }

    private func searchWaybillBody(page: Int) -> PickupJSON {
        .object([
            "pageNum": .int(Int64(page)),
            "pageSize": .int(Int64(Self.pageSize)),
            "scanFlag": .bool(false),
        ])
    }

    private func findTracks(_ element: PickupJSON?) -> [[String: PickupJSON]] {
        guard let element else { return [] }
        switch element {
        case .array(let arr):
            let objs = arr.compactMap(\.objectValue)
            let isTrackList = objs.contains { o in
                Self.sfTimeKeys.contains(where: { o.optStr($0) != nil })
                    && Self.sfDescKeys.contains(where: { o.optStr($0) != nil })
            }
            if isTrackList { return objs }
            for child in arr {
                let found = findTracks(child)
                if !found.isEmpty { return found }
            }
            return []
        case .object(let dict):
            for key in dict.keys.sorted() {
                let found = findTracks(dict[key])
                if !found.isEmpty { return found }
            }
            return []
        default:
            return []
        }
    }

    // MARK: - Gateway request

    private func call(
        token: String,
        method: String,
        path: String,
        body: PickupJSON? = nil,
        query: [String: String] = [:]
    ) async throws -> [String: PickupJSON] {
        try await throttleGate.waitIfNeeded()
        let bodyStr = body?.toJSONString()
        let headers = SfSigner.signedHeaders(method: method, token: token, body: bodyStr, query: query)

        guard var components = URLComponents(string: "\(Self.baseUrl)\(path)") else {
            throw PlatformError.parseFailed(platform: platform, detail: "无效网关地址")
        }
        if !query.isEmpty {
            components.queryItems = query.keys.sorted().map { URLQueryItem(name: $0, value: query[$0]) }
        }
        guard let url = components.url else {
            throw PlatformError.parseFailed(platform: platform, detail: "无效网关 URL")
        }

        var request = URLRequest(url: url)
        request.httpMethod = method.uppercased()
        for (k, v) in headers {
            request.setValue(v, forHTTPHeaderField: k)
        }
        if let bodyStr {
            request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data(bodyStr.utf8)
        }

        let resp: PickupHTTPResponse
        do {
            resp = try await http.send(request, followRedirects: false)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: platform, cause: error)
        }

        if resp.statusCode == 401 {
            throw PlatformError.needRelogin(platform: platform)
        }
        if resp.statusCode == 400 {
            throw PlatformError.signFailed(platform: platform, detail: "网关 400：请检查系统时间/签名（sf.md §9.2）")
        }
        guard resp.isSuccessful else {
            throw PlatformError.networkError(platform: platform, cause: PickupTransportError("HTTP \(resp.statusCode)"))
        }
        let text = resp.bodyString
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw PlatformError.parseFailed(platform: platform, detail: "空响应体")
        }
        let rawObj: [String: PickupJSON]
        do {
            rawObj = try PickupJSON.parseObject(text)
        } catch {
            throw PlatformError.parseFailed(platform: platform, detail: "响应非 JSON")
        }
        return try decryptKvEnvelope(rawObj)
    }

    private func decryptKvEnvelope(_ env: [String: PickupJSON]) throws -> [String: PickupJSON] {
        guard let k = env.optStr("k"), let v = env.optStr("v") else {
            return env
        }
        let plain: String
        do {
            plain = try SfCrypto.decryptKv(k: k, v: v)
        } catch {
            throw PlatformError.parseFailed(platform: platform, detail: "响应 AES 解密失败")
        }
        do {
            return try PickupJSON.parseObject(plain)
        } catch {
            throw PlatformError.parseFailed(platform: platform, detail: "解密后响应非 JSON 对象")
        }
    }

    private func requireData(_ env: [String: PickupJSON]) throws -> PickupJSON? {
        if env.optBool("success") == true || env.optStr("code") == "200" {
            if let value = env["data"], !value.isNull {
                return value
            }
            return nil
        }
        let code = env.optStr("code") ?? ""
        if code == "e-mini_200_B_101" {
            throw PlatformError.needRelogin(platform: platform)
        }
        let msg = env.optStr("msg") ?? ""
        throw PlatformError.parseFailed(
            platform: platform,
            detail: msg.isEmpty ? "业务失败 \(code)" : "业务失败 \(code) \(msg)"
        )
    }

    // MARK: - Static pickup parsing helper

    public static func isCollected(_ item: [String: PickupJSON]) -> Bool {
        item.optStr("state") == "already_out_warehouse" || (item.optInt64("outTime") ?? 0) > 0
    }

    /// 精查可能仅返回 pickupCode；含单号时必须严格匹配，不能把业务 code 当作取件码。
    public static func sfPickup(item: [String: PickupJSON], requested: String) -> PickupCode? {
        NishiRollout.execute(
            .pickup,
            native: { sfPickupNative(item: item, requested: requested) },
            generated: {
                let raw = item.toJSONString()
                return NishiPickup.parseSfPickup(raw, requested).map {
                    PickupCode(
                        expressId: $0.expressId,
                        platform: PickupCodes.fromGeneratedPlatform($0.platform),
                        code: $0.code,
                        qrContent: $0.qrContent
                    )
                }
            }
        )
    }

    private static func sfPickupNative(item: [String: PickupJSON], requested: String) -> PickupCode? {
        guard !isCollected(item), !requested.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let no: String
        if item.keys.contains("billCode") {
            guard let billCode = item.optStr("billCode") else { return nil }
            no = billCode
        } else {
            no = requested
        }
        guard let code = item.optStr("pickupCode")?.trimmingCharacters(in: .whitespacesAndNewlines) else {
            return nil
        }
        return PickupCodes.matchNative(PickupCode(expressId: no, platform: .sf, code: code), no: requested, platform: .sf)
    }

    private actor ThrottleGate {
        private let minIntervalMs: Int64
        private let jitterMs: Int64
        private let nowMs: @Sendable () -> Int64
        private var lastCallAt: Int64 = 0
        private var locked = false
        private var waiters: [CheckedContinuation<Void, Never>] = []

        init(minIntervalMs: Int64, jitterMs: Int64, nowMs: @escaping @Sendable () -> Int64) {
            self.minIntervalMs = minIntervalMs
            self.jitterMs = jitterMs
            self.nowMs = nowMs
        }

        private func acquire() async {
            if !locked {
                locked = true
                return
            }
            await withCheckedContinuation { continuation in
                waiters.append(continuation)
            }
        }

        private func release() {
            if waiters.isEmpty {
                locked = false
            } else {
                waiters.removeFirst().resume()
            }
        }

        func waitIfNeeded() async throws {
            await acquire()
            defer { release() }
            let jitter = jitterMs > 0 ? Int64.random(in: 0..<jitterMs) : 0
            let gap = minIntervalMs + jitter
            if lastCallAt > 0 && gap > 0 {
                let wait = lastCallAt + gap - nowMs()
                if wait > 0 {
                    try await Task.sleep(nanoseconds: UInt64(wait) * 1_000_000)
                }
            }
            lastCallAt = nowMs()
        }
    }
}
