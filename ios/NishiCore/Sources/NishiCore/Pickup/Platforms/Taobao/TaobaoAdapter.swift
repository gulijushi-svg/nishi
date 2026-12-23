import Foundation

/// 淘宝（菜鸟驿站）适配器（与 Android TaobaoAdapter 1:1 对齐）。
public final class TaobaoAdapter: PlatformAdapter, CainiaoOutboundProvider, @unchecked Sendable {
    public enum SmsLoginResult: Sendable {
        case done(PickupCredential)
        case needSelect([TbAccountOption])
        case riskCheck(String)
    }

    public enum SelectResult: Sendable {
        case done(PickupCredential)
        case riskCheck(String)
    }

    private static let apiIdentityMessage = "mtop.cainiao.pickup.identity.getIdentityMessage"
    private static let apiCainiaoOutbound = "mtop.cainiao.nbpickup.identitycode.get"
    private static let apiQueryMultiStationPackages = "mtop.cainiao.pickup.search.queryMultiStationPackages"
    private static let apiMultiOneSearch = "mtop.cainiao.pickup.search.multiOneSearch"
    private static let apiLogicDetail = "mtop.cainiao.pickup.query.logicdetail"
    private static let apiAliveProbe = "mtop.cainiao.pickup.search.getTimeStamp"

    private static let statusWaitPickup = "3"
    private static let pageSize = 20
    private static let listMaxPages = 3
    private static let pickupProbePages = 5
    private static let stationTypes = ["XY", "YZ", "XN"]
    private static let pkgListKeys = [
        "packageList", "packages", "pkgList", "waybillList", "cabinetPackages",
        "packageDTOList", "mailNoList", "list",
    ]

    public let platform: PickupPlatform = .taobao
    public let loginMode: LoginMode = .phoneCode

    private let http: any PickupHTTPTransport
    private let mtop: TaobaoMtopClient
    private let nowMs: @Sendable () -> Int64
    private let lock = NSLock()
    private var loginSession: TaobaoLoginClient?
    private var pendingPhone: String = ""

    public init(
        http: any PickupHTTPTransport = URLSessionPickupHTTPTransport(timeoutInterval: 15),
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        let guarded = TaobaoOriginGuardedTransport(base: http)
        self.http = guarded
        self.mtop = TaobaoMtopClient(http: guarded, nowMs: nowMs)
        self.nowMs = nowMs
    }

    // MARK: - 登录态与短信会话

    public var pendingAccounts: [TbAccountOption] {
        lock.lock()
        let session = loginSession
        lock.unlock()
        return session?.pendingAccounts ?? []
    }

    public var hasPendingSms: Bool {
        lock.lock()
        defer { lock.unlock() }
        return loginSession != nil
    }

    public var loginCookieHeader: String {
        lock.lock()
        let session = loginSession
        lock.unlock()
        return session?.cookieHeader() ?? ""
    }

    public func sendSmsCode(phone: String) async throws {
        discardPendingLogin()
        let client = TaobaoLoginClient(http: http, nowMs: nowMs)
        try await client.openLoginPage()
        try await client.sendSms(phone: phone)
        lock.withLock {
            loginSession = client
        }
    }

    public func smsLogin(phone: String, smsCode: String) async throws -> SmsLoginResult {
        let session: TaobaoLoginClient? = lock.withLock {
            pendingPhone = phone
            return loginSession
        }
        guard let session else {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        switch try await session.login(phone: phone, smsCode: smsCode) {
        case .done(let cookies):
            return .done(try await verifiedCredential(cookies: cookies, phone: phone))
        case .needSelectAccount(let accounts):
            return .needSelect(accounts)
        case .riskCheck(let url):
            return .riskCheck(url)
        }
    }

    public func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
        switch try await smsLogin(phone: phone, smsCode: smsCode) {
        case .done(let cred):
            return cred
        case .needSelect:
            throw PlatformError.parseFailed(
                platform: .taobao,
                detail: "该手机号绑定多个账号，请在弹窗中选择账号登录"
            )
        case .riskCheck:
            throw PlatformError.parseFailed(
                platform: .taobao,
                detail: "淘宝要求身份验证，请在弹窗中完成安全验证"
            )
        }
    }

    public func selectAccount(uniqId: String) async throws -> SelectResult {
        let (session, phone): (TaobaoLoginClient?, String) = lock.withLock {
            (loginSession, pendingPhone)
        }
        guard let session else {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        switch try await session.selectAccount(uniqId: uniqId) {
        case .done(let cookies):
            return .done(try await verifiedCredential(cookies: cookies, phone: phone))
        case .riskCheck(let url):
            return .riskCheck(url)
        }
    }

    public func completeRiskCheck(webviewCookieHeader: String) async throws -> PickupCredential {
        let (session, phone): (TaobaoLoginClient?, String) = lock.withLock {
            (loginSession, pendingPhone)
        }
        guard let session else {
            throw PlatformError.parseFailed(platform: .taobao, detail: "登录会话已失效，请重新发送验证码")
        }
        return try await verifiedCredential(cookies: session.mergeWebviewCookies(webviewCookieHeader), phone: phone)
    }

    /// Login is complete only after the same check used for SMS and account selection.
    public func completeWebViewLogin(webviewCookieHeader: String) async throws -> PickupCredential {
        let cookies = TaobaoCookieStore.parse(webviewCookieHeader)
        return try await verifiedCredential(cookies: cookies, phone: cookies["mobile"] ?? "")
    }

    public func discardPendingLogin() {
        lock.lock()
        loginSession = nil
        pendingPhone = ""
        lock.unlock()
    }

    public func loginUrl() -> String {
        "https://login.m.taobao.com/login.htm"
    }

    /// 这里只识别候选会话，保存前还需验证。
    public func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? {
        guard let cookie2 = cookies["cookie2"], !cookie2.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let unb = cookies["unb"], !unb.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let header = cookies.keys.sorted().compactMap { k in cookies[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
        return PickupCredential(
            platform: platform,
            token: header,
            extra: [
                "unb": unb,
                "_m_h5_tk": cookies["_m_h5_tk"] ?? "",
                "tracknick": cookies["tracknick"] ?? "",
            ],
            capturedAt: nowMs()
        )
    }

    // MARK: - 探活 & 身份码 / 菜鸟出库码

    public func checkAlive(cred: PickupCredential) async throws -> Bool {
        do {
            let response = try await mtop.request(cred: cred, api: Self.apiAliveProbe, version: "1.0", data: "{}")
            try CainiaoIdentity.checkAccess(response)
            return true
        } catch PlatformError.needRelogin {
            return false
        }
    }

    /// 只在用户选择「菜鸟」时查询，绑定和验证由官方页面处理。
    public func fetchCainiaoOutbound(cred: PickupCredential) async throws -> IdentityCode {
        precondition(cred.platform == .taobao, "fetchCainiaoOutbound requires a Taobao credential")
        let requestedAt = nowMs()
        let response = try await mtop.request(
            cred: cred,
            api: Self.apiCainiaoOutbound,
            version: "1.0",
            data: #"{"appName":"GUOGUO","verifyVersion":"V2"}"#,
            referer: TaobaoMtopClient.h5Referer
        )
        return try CainiaoIdentity.parse(response, requestedAt: requestedAt)
    }

    public func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        let requestedAt = nowMs()
        let response = try await mtop.request(cred: cred, api: Self.apiIdentityMessage, version: "1.0", data: "{}")
        return try CainiaoIdentity.parseTaobao(response, requestedAt: requestedAt)
    }

    // MARK: - 包裹列表 / 运单号查询 / 详情

    public func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] {
        if page > 1 { return [] }
        var orderedNos: [String] = []
        var byNo: [String: ExpressItem] = [:]
        var lastErr: (any Error)?

        for stationType in Self.stationTypes {
            do {
                for p in 1...Self.listMaxPages {
                    let batch = try await fetchStationPage(cred: cred, stationType: stationType, page: p)
                    var addedNew = false
                    for item in batch {
                        guard let no = item.trackingNo else { continue }
                        if let prev = byNo[no] {
                            byNo[no] = mergeStationItem(prev, item)
                        } else {
                            orderedNos.append(no)
                            byNo[no] = item
                            addedNew = true
                        }
                    }
                    if batch.isEmpty || !addedNew { break }
                }
            } catch PlatformError.needRelogin(let p) {
                throw PlatformError.needRelogin(platform: p)
            } catch PlatformError.needActivate(let p, let detail, let req) {
                throw PlatformError.needActivate(platform: p, detail: detail, requirement: req)
            } catch PlatformError.rateLimited(let p) {
                if byNo.isEmpty { throw PlatformError.rateLimited(platform: p) }
                break
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                lastErr = error
            }
        }
        if byNo.isEmpty, let lastErr {
            throw lastErr
        }
        return orderedNos.compactMap { byNo[$0] }
    }

    /// 搜索结果必须有相同的完整单号。多条匹配时，以已出库状态为准。
    public func matchSearch(_ json: [String: PickupJSON], expressId: String) throws -> (ExpressItem, String?)? {
        try NishiRollout.executeThrowing(
            .pickup,
            native: { try matchSearchNative(json, expressId: expressId) },
            generated: { try matchSearchGenerated(json, expressId: expressId) },
            equivalent: Self.sameSearchMatch
        )
    }

    private func matchSearchGenerated(_ json: [String: PickupJSON], expressId: String) throws -> (ExpressItem, String?)? {
        guard WaybillNumbers.isCompleteNative(expressId) else { return nil }
        try CainiaoIdentity.checkAccess(json)
        guard let hit = NishiPickup.matchTaobaoSearch(json.toJSONString(), expressId) else {
            return nil
        }
        let no = expressId.uppercased()
        let item = ExpressItem(
            id: no,
            platform: .taobao,
            station: hit.station,
            stationAddress: nil,
            trackingNo: no,
            pickupCode: hit.pickupCode,
            status: PickupCodes.fromGeneratedStatus(hit.status)
        )
        return (item, hit.stationType)
    }

    private static func sameSearchMatch(_ lhs: (ExpressItem, String?)?, _ rhs: (ExpressItem, String?)?) -> Bool {
        switch (lhs, rhs) {
        case (.none, .none):
            return true
        case (.some(let a), .some(let b)):
            return a.0.station == b.0.station
                && a.0.pickupCode == b.0.pickupCode
                && a.0.status == b.0.status
                && a.1 == b.1
        default:
            return false
        }
    }

    private func matchSearchNative(_ json: [String: PickupJSON], expressId: String) throws -> (ExpressItem, String?)? {
        guard WaybillNumbers.isCompleteNative(expressId) else { return nil }
        try CainiaoIdentity.checkAccess(json)
        let responses = json.optObject("data")?.optObject("data")?.optArray("pkgResultResps") ?? []
        var match: ExpressItem?
        var stationType: String?
        for resp in responses {
            guard let station = resp.objectValue else { continue }
            let name = station.nonBlankStr("stationName") ?? "菜鸟驿站"
            for raw in station.optArray("certainPickupWaybillList") ?? [] {
                guard let pkg = raw.objectValue,
                      let waybill = pkg.nonBlankStr("waybillNo")?.trimmingCharacters(in: .whitespacesAndNewlines),
                      waybill.caseInsensitiveCompare(expressId) == .orderedSame else {
                    continue
                }
                guard let item = stationItem(pkg: pkg, stationName: name, stationAddress: station.nonBlankStr("stationAddress"), nativeChecksOnly: true) else {
                    continue
                }
                match = match.map { mergeStationItem($0, item) } ?? item
                if stationType == nil,
                   let st = pkg.nonBlankStr("stationType"),
                   Self.stationTypes.contains(st) {
                    stationType = st
                }
            }
        }
        return match.map { ($0, stationType) }
    }

    /// 先查本人在站列表。若本轮已刷新列表，直接精查，必要时只复查返回的目标站。
    public func lookupWaybill(
        cred: PickupCredential,
        expressId: String,
        listChecked: Bool = false
    ) async throws -> ExpressItem? {
        guard WaybillNumbers.isComplete(expressId) else { return nil }
        let listHit = listChecked ? nil : try await findInStationList(cred: cred, expressId: expressId, stationTypes: Self.stationTypes)
        if let listHit, listHit.status == .picked || listHit.pickupCode != nil {
            return listHit
        }

        let searchHit: (ExpressItem, String?)?
        do {
            let ts = nowMs()
            let randomSuffix = Int.random(in: 0...999)
            let data = #"{"searchValue":"\#(expressId)","stationType":"XN","source":"DEFAULT","#
                + #""traceId":"\#(ts)-\#(Self.randomTrace())","stationCode":"POINT_0","#
                + #""searchKey":"ST_\#(ts)_POINT_0_\#(randomSuffix)"}"#
            let json = try await mtop.request(cred: cred, api: Self.apiMultiOneSearch, version: "1.0", data: data)
            searchHit = try matchSearch(json, expressId: expressId)
        } catch PlatformError.parseFailed {
            searchHit = nil
        }

        guard let (hit, stationType) = searchHit else { return listHit }
        if hit.status != .waitPickup || hit.pickupCode != nil || stationType == nil {
            return hit
        }
        if let stationType,
           let refreshed = try await findInStationList(cred: cred, expressId: expressId, stationTypes: [stationType]) {
            return refreshed
        }
        return hit
    }

    public func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        let item = try await lookupWaybill(cred: cred, expressId: expressId)
        return codeFor(item, no: expressId)
    }

    public func lookupAfterList(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        let item = try await lookupWaybill(cred: cred, expressId: expressId, listChecked: true)
        return codeFor(item, no: expressId)
    }

    public func codeFor(_ item: ExpressItem?, no: String) -> PickupCode? {
        guard let item,
              item.status == .waitPickup,
              item.platform == platform,
              let trackingNo = item.trackingNo,
              let code = item.pickupCode else {
            return nil
        }
        let candidate = PickupCode(expressId: trackingNo, platform: platform, code: code)
        return PickupCodes.match(candidate, no: no, platform: platform)
    }

    public func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        guard let no = item.trackingNo, !no.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let rawText = item.raw,
              let raw = try? PickupJSON.parseObject(rawText),
              let stationId = raw.nonBlankStr("stationId"),
              let cpCode = raw.nonBlankStr("upCpCode") else {
            return nil
        }
        let stationType = raw.nonBlankStr("stationType") ?? "YZ"
        let data = #"{"stationId":"\#(stationId)","stationType":"\#(stationType)","mailNo":"\#(no)","#
            + #""cpCode":"\#(cpCode)","bizVersion":"3.6"}"#
        let json = try await mtop.request(cred: cred, api: Self.apiLogicDetail, version: "1.0", data: data)
        try CainiaoIdentity.checkAccess(json)
        guard let inner = json.optObject("data")?.optObject("data") else { return nil }
        let basic = inner.optObject("pkgBasicInfo")
        let tracks: [TrackPoint] = (inner.optArray("pkgLogicDetailList") ?? []).compactMap { el in
            guard let node = el.objectValue else { return nil }
            return TrackPoint(
                opName: node.nonBlankStr("currentStatus"),
                opTime: node.nonBlankStr("timeNode"),
                description: node.nonBlankStr("traceDesc")
            )
        }
        if tracks.isEmpty && basic == nil { return nil }
        return ExpressDetail(
            trackingNo: no,
            statusDesc: basic?.nonBlankStr("pkgStatus") ?? basic?.nonBlankStr("signTimeDesc"),
            courier: raw.nonBlankStr("upCpCode") ?? raw.nonBlankStr("cpCode"),
            goodsName: item.summary,
            goodsImage: raw.nonBlankStr("inStorePicUrl") ?? item.imageUrl,
            tracks: tracks,
            receiver: basic?.nonBlankStr("name")
        )
    }

    // MARK: - Private helpers

    private func verifiedCredential(cookies: TaobaoCookieStore, phone: String) async throws -> PickupCredential {
        discardPendingLogin()
        let cookie2 = cookies["cookie2"] ?? ""
        let unb = cookies["unb"] ?? ""
        if cookie2.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            unb.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        let candidate = buildSmsCredential(cookies: cookies, phone: phone)
        guard try await checkAlive(cred: candidate) else {
            throw TaobaoLoginException(issue: .sessionExpired)
        }
        return candidate
    }

    private func buildSmsCredential(cookies: TaobaoCookieStore, phone: String) -> PickupCredential {
        PickupCredential(
            platform: platform,
            token: cookies.header(),
            extra: [
                "unb": cookies["unb"] ?? "",
                "_m_h5_tk": cookies["_m_h5_tk"] ?? "",
                "tracknick": cookies["tracknick"] ?? "",
                "mobile": phone,
            ],
            capturedAt: nowMs()
        )
    }

    private func fetchStationPage(cred: PickupCredential, stationType: String, page: Int) async throws -> [ExpressItem] {
        let data = #"{"stationType":"\#(stationType)","pageNo":\#(page),"pageSize":\#(Self.pageSize)}"#
        let json = try await mtop.request(cred: cred, api: Self.apiQueryMultiStationPackages, version: "1.0", data: data)
        try CainiaoIdentity.checkAccess(json)
        guard let assemble = json.optObject("data")?.optObject("data")?.optArray("stationPackageAssembleList") else {
            return []
        }
        var out: [ExpressItem] = []
        for stationEl in assemble {
            guard let station = stationEl.objectValue else { continue }
            let meta = station.optObject("stationMessageDTO") ?? [:]
            let stationName = meta.nonBlankStr("stationName")
                ?? meta.nonBlankStr("name")
                ?? station.nonBlankStr("stationName")
                ?? "菜鸟驿站"
            let stationAddress = meta.nonBlankStr("stationAddress") ?? meta.nonBlankStr("address")
            for pkgEl in collectPackages(station: station) {
                guard let pkg = pkgEl.objectValue else { continue }
                if let item = stationItem(pkg: pkg, stationName: stationName, stationAddress: stationAddress) {
                    out.append(item)
                }
            }
        }
        return out
    }

    private func stationItem(
        pkg: [String: PickupJSON],
        stationName: String,
        stationAddress: String?,
        nativeChecksOnly: Bool = false
    ) -> ExpressItem? {
        guard let rawNo = pkg.nonBlankStr("waybillNo")?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
              (nativeChecksOnly ? WaybillNumbers.isCompleteNative(rawNo) : WaybillNumbers.isComplete(rawNo)) else {
            return nil
        }
        let status = pkg.nonBlankStr("status")
        let signTime = pkg.nonBlankStr("signTime")
        let pickedFlag = pkg.nonBlankStr("pickedWaybill")
        let picked = (status != nil && status != Self.statusWaitPickup)
            || (signTime != nil && signTime != "0")
            || (pickedFlag == "true" || pickedFlag == "1")
        let candidateCode = pkg.nonBlankStr("pickupCode")?.trimmingCharacters(in: .whitespacesAndNewlines)
        let usableCode: String?
        if !picked,
           let candidateCode,
           (nativeChecksOnly ? PickupCodes.usableNative(candidateCode) : PickupCodes.usable(candidateCode)),
           candidateCode.caseInsensitiveCompare(rawNo) != .orderedSame {
            usableCode = candidateCode
        } else {
            usableCode = nil
        }
        return ExpressItem(
            id: rawNo,
            platform: .taobao,
            station: pkg.nonBlankStr("stationName") ?? stationName,
            stationAddress: pkg.nonBlankStr("stationAddress") ?? stationAddress,
            trackingNo: rawNo,
            pickupCode: usableCode,
            summary: pkg.nonBlankStr("upCpCode").map { "承运：\($0)" },
            imageUrl: pkg.nonBlankStr("inStorePicUrl") ?? pkg.nonBlankStr("picUrl"),
            status: picked ? .picked : .waitPickup,
            arrivedAt: pkg.nonBlankStr("collectionTime").flatMap(Self.parseChinaTime),
            raw: pkg.toJSONString()
        )
    }

    private func mergeStationItem(_ a: ExpressItem, _ b: ExpressItem) -> ExpressItem {
        let aHasCode = !(a.pickupCode?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        let main = aHasCode ? a : b
        let other = aHasCode ? b : a
        let picked = a.status == .picked || b.status == .picked
        let arrived = [main.arrivedAt, other.arrivedAt].compactMap { $0 }.min()
        let station = main.station.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? other.station : main.station
        return ExpressItem(
            id: main.id,
            platform: main.platform,
            station: station,
            stationAddress: main.stationAddress ?? other.stationAddress,
            trackingNo: main.trackingNo ?? other.trackingNo,
            pickupCode: picked ? nil : (main.pickupCode ?? other.pickupCode),
            pickupCodeSource: main.pickupCodeSource ?? other.pickupCodeSource,
            summary: main.summary ?? other.summary,
            imageUrl: main.imageUrl ?? other.imageUrl,
            status: picked ? .picked : .waitPickup,
            arrivedAt: arrived,
            fetchDeadline: main.fetchDeadline ?? other.fetchDeadline,
            raw: main.raw ?? other.raw
        )
    }

    private func collectPackages(station: [String: PickupJSON]) -> [PickupJSON] {
        if let groups = station.optArray("groupList") {
            var out: [PickupJSON] = []
            for group in groups {
                if let list = group.objectValue?.optArray("certainPickupWaybillList") {
                    out.append(contentsOf: list)
                }
            }
            return out
        }
        for key in Self.pkgListKeys {
            if let list = station.optArray(key), !list.isEmpty {
                return list
            }
        }
        return []
    }

    private func findInStationList(
        cred: PickupCredential,
        expressId: String,
        stationTypes: [String]
    ) async throws -> ExpressItem? {
        var fallback: ExpressItem?
        for stationType in stationTypes {
            do {
                var seen = Set<String>()
                for page in 1...Self.pickupProbePages {
                    let batch = try await fetchStationPage(cred: cred, stationType: stationType, page: page)
                    if batch.isEmpty { break }
                    let hits = batch.filter { item in
                        item.trackingNo?.caseInsensitiveCompare(expressId) == .orderedSame
                    }
                    if let hit = hits.first.map({ first in hits.dropFirst().reduce(first, mergeStationItem) }) {
                        if hit.status == .picked || hit.pickupCode != nil {
                            return hit
                        }
                        if fallback == nil { fallback = hit }
                        break
                    }
                    var insertedAny = false
                    for no in batch.compactMap(\.trackingNo) {
                        if seen.insert(no).inserted { insertedAny = true }
                    }
                    if !insertedAny { break }
                }
            } catch PlatformError.parseFailed {
                // 仅忽略不支持的站点类型；登录失效、限流、取消与网络错误继续上抛
            }
        }
        return fallback
    }

    private static func randomTrace() -> String {
        String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(12))
    }

    private static func parseChinaTime(_ text: String) -> Int64? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
        guard let date = formatter.date(from: text) else { return nil }
        return Int64(date.timeIntervalSince1970 * 1000)
    }
}
