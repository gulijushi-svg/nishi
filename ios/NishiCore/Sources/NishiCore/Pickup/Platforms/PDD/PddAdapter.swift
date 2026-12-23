import Foundation

/// 拼多多（多多驿站）适配器（与 Android PddAdapter 1:1 对齐）。
/// 扫码登录由 `PddQrClient` 处理；身份码与双源包裹列表（快递助手 + 多多驿站）从已登录账号实时查询并按单号合并。
public final class PddAdapter: PlatformAdapter, @unchecked Sendable {
    public let platform: PickupPlatform = .pdd
    public let loginMode: LoginMode = .webView

    private static let loginUrlBase = "https://mdkd.pinduoduo.com/weixin/login"
    private static let proxyBase = "https://mobile.yangkeduo.com/proxy/api"
    private static let apiStationPackage = "/api/express_trackbox/station/package"
    private static let apiAssistantList = "/api/express_trackbox/list"
    private static let apiTrackingSearch = "/api/express_trackbox/express/tracking/search"
    private static let apiShippingTrack = "/api/express/dsd/trackbox/shipping/track"
    private static let apiIdentificationCode = "/api/express_trackbox/generate_identification_code"
    private static let wxUserAgent =
        "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) " +
        "Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.49"

    private static let stationArriveRegex = try! NSRegularExpression(pattern: #"到达\[([^\]]+)\]([^，。\s]{2,25})"#)
    private static let stationBracketRegex = try! NSRegularExpression(pattern: #"【([^】]+)】"#)
    private static let stationDeliveryContextRegex = try! NSRegularExpression(pattern: #"投递|派送|代收|驿站|放至|存放"#)
    private static let descriptionCodeRegex = try! NSRegularExpression(
        pattern: #"(?:取件码|取货码|提货码|取件凭据)[:：\s]*([A-Za-z0-9-]{3,16})(?![A-Za-z0-9*＊-])"#
    )
    private static let orderSnQueryRegex = try! NSRegularExpression(pattern: #"order_sn=([^&]+)"#)

    private static let whitespaceRegex = try! NSRegularExpression(pattern: #"\s+"#)
    private static let urlSchemeRegex = try! NSRegularExpression(pattern: #"https?://"#, options: [.caseInsensitive])
    private static let maskedMobileRegex = try! NSRegularExpression(pattern: #"1\d{2}\*{2,6}\d{2,4}"#)
    private static let fullMobileRegex = try! NSRegularExpression(pattern: #"1\d{10}"#)
    private static let longDigitsRegex = try! NSRegularExpression(pattern: #"\d{7,}"#)
    private static let sensitiveWordRegex = try! NSRegularExpression(
        pattern: #"token|cookie|uid|uin|access"#,
        options: [.caseInsensitive]
    )

    private let antiContent: any PddAntiContentProviding
    private let http: any PickupHTTPTransport
    private let gate: RequestGate
    private let pageDelayMs: UInt64
    private let sourceDelayMs: UInt64
    private let rateLimitBackoffsMs: [Int64]
    private let mainTrackCooldownMs: Int64
    private let nowMs: @Sendable () -> Int64

    public init(
        antiContent: any PddAntiContentProviding,
        http: any PickupHTTPTransport = URLSessionPickupHTTPTransport(timeoutInterval: 15),
        pageDelayMs: UInt64 = 2_200,
        sourceDelayMs: UInt64 = 1_500,
        minRequestGapMs: Int64 = 1_500,
        rateLimitBackoffsMs: [Int64] = [2_800, 5_500],
        mainTrackCooldownMs: Int64 = 90_000,
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.antiContent = antiContent
        self.http = http
        self.gate = RequestGate(minRequestGapMs: minRequestGapMs, nowMs: nowMs)
        self.pageDelayMs = pageDelayMs
        self.sourceDelayMs = sourceDelayMs
        self.rateLimitBackoffsMs = rateLimitBackoffsMs
        self.mainTrackCooldownMs = mainTrackCooldownMs
        self.nowMs = nowMs
    }

    // 两个来源已在本轮列表查询中读取，自动补查不应逐单重复拉取。
    public func lookupAfterList(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        nil
    }

    // MARK: - 登录

    public func exchangeLoginCookie(code: String) async throws -> PickupCredential {
        guard var components = URLComponents(string: Self.loginUrlBase) else {
            throw PlatformError.parseFailed(platform: platform, detail: "无效登录地址")
        }
        components.queryItems = [
            URLQueryItem(name: "redirect_url", value: "/weixin/package"),
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "state", value: "false"),
        ]
        guard let url = components.url else {
            throw PlatformError.parseFailed(platform: platform, detail: "无效登录 URL")
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue(Self.wxUserAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("https://open.weixin.qq.com/", forHTTPHeaderField: "Referer")

        let resp: PickupHTTPResponse
        do {
            resp = try await http.send(request, followRedirects: false)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: platform, cause: error)
        }
        let cookies = Self.parseCookieMap(resp.setCookies)
        guard let accessToken = cookies["accesstoken"],
              !accessToken.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw PlatformError.parseFailed(platform: platform, detail: "登录失败（HTTP \(resp.statusCode)）")
        }
        var extra: [String: String] = [:]
        if let uin = cookies["pdd_uin"] { extra["pdd_uin"] = uin }
        if let uid = cookies["pdd_user_id"] { extra["pdd_user_id"] = uid }
        return PickupCredential(platform: platform, token: accessToken, extra: extra, capturedAt: nowMs())
    }

    public func sendSmsCode(phone: String) async throws {
        _ = try await postLogin(api: "/api/sigerus/mobile/code/request", phone: phone, code: nil)
    }

    public func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
        let env = try await postLogin(api: "/api/sigerus/login_mobile", phone: phone, code: smsCode)
        guard let token = env.nonBlankStr("access_token") else {
            throw PlatformError.parseFailed(platform: platform, detail: "拼多多登录响应缺少凭据，请重试")
        }
        var extra: [String: String] = [:]
        if let uid = env.nonBlankStr("uid") { extra["pdd_user_id"] = uid }
        if let uin = env.nonBlankStr("uin") { extra["pdd_uin"] = uin }
        return PickupCredential(platform: platform, token: token, extra: extra, capturedAt: nowMs())
    }

    public func loginUrl() -> String {
        "https://mobile.yangkeduo.com/login.html"
    }

    public func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? {
        guard let token = cookies["PDDAccessToken"],
              !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        var extra: [String: String] = [:]
        if let uid = cookies["pdd_user_id"] { extra["pdd_user_id"] = uid }
        if let uin = cookies["pdd_user_uin"] { extra["pdd_uin"] = uin }
        return PickupCredential(platform: platform, token: token, extra: extra, capturedAt: nowMs())
    }

    // MARK: - 探活 & 身份码

    public func checkAlive(cred: PickupCredential) async throws -> Bool {
        do {
            let env = try await postApi(cred: cred, api: Self.apiStationPackage, body: "{}")
            return env.nonBlankStr("error_code") != "40001"
        } catch PlatformError.needRelogin {
            return false
        }
    }

    public func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        let requestedAt = nowMs()
        let env = try await postApi(cred: cred, api: Self.apiIdentificationCode, body: #"{"entry_source":"DD"}"#)
        return try Self.pddIdentity(env.optObject("result"), requestedAt: requestedAt)
    }

    // MARK: - 包裹列表 / 取件码 / 详情

    public func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] {
        if page > 1 { return [] }
        return try await readParcels(cred: cred, requestedNo: nil)
    }

    public func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        guard WaybillNumbers.isComplete(expressId) else { return nil }
        let no = expressId.uppercased()
        guard let item = try await readParcels(cred: cred, requestedNo: no).first(where: { $0.trackingNo == no }),
              item.status == .waitPickup,
              let code = item.pickupCode else {
            return nil
        }
        return PickupCodes.match(PickupCode(expressId: no, platform: platform, code: code), no: no, platform: platform)
    }

    public func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        guard let no = item.trackingNo, !no.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let raw = item.raw.flatMap { try? PickupJSON.parseObject($0) }
        var shippingId = raw?.nonBlankStr("shipping_id")
        var shippingName = raw?.nonBlankStr("shipping_name")
        let picUrl = raw?.nonBlankStr("pic_url") ?? item.imageUrl
        var orderSn = raw?.nonBlankStr("order_sn") ?? ""
        let sourceType = raw?.nonBlankStr("source_type") ?? "6"

        let needSearch = (shippingId?.isEmpty ?? true) || (shippingName?.isEmpty ?? true) || orderSn.isEmpty
        if needSearch {
            if let r = (try? await postApi(cred: cred, api: Self.apiTrackingSearch, body: #"{"tracking_number":"\#(no)"}"#))?.optObject("result") {
                shippingId = shippingId ?? r.nonBlankStr("shipping_id")
                shippingName = shippingName ?? r.nonBlankStr("shipping_name")
                if orderSn.isEmpty, let jump = r.nonBlankStr("jump_url"),
                   let encoded = Self.firstGroup(in: jump, regex: Self.orderSnQueryRegex, group: 1) {
                    orderSn = encoded.removingPercentEncoding ?? encoded
                }
            }
        }

        var shippingStatus: Int64?
        var tracks: [TrackPoint] = []
        do {
            var env: [String: PickupJSON]?
            if !(await gate.isMainTrackCoolingDown()) {
                env = try await getMainSiteTrack(cred: cred, no: no, shippingId: shippingId, sourceType: sourceType)
            }
            if env?.nonBlankStr("error_code") == "54001" {
                await gate.setMainTrackCooldown(until: nowMs() + mainTrackCooldownMs)
                env = nil
            }
            var shipping = env?.optObject("shipping")
            if shipping == nil {
                let body: PickupJSON = .object([
                    "order_sn": .string(orderSn),
                    "shipping_id": .string(shippingId ?? ""),
                    "shipping_name": .string(shippingName ?? ""),
                    "tracking_number": .string(no),
                    "source_type": .string(sourceType),
                    "entry_source": .int(9),
                    "partial_shipment_period": .string(""),
                ])
                shipping = try await postApi(cred: cred, api: Self.apiShippingTrack, body: body.toJSONString()).optObject("shipping")
            }
            shippingStatus = shipping?.optInt64("shipping_status")
            shippingName = shippingName ?? shipping?.nonBlankStr("shipping_name")
            tracks = (shipping?.optArray("traces") ?? []).compactMap { el in
                guard let t = el.objectValue else { return nil }
                return TrackPoint(
                    opName: t.nonBlankStr("statusTag") ?? t.nonBlankStr("desc") ?? t.nonBlankStr("op_name"),
                    opTime: t.nonBlankStr("time") ?? t.nonBlankStr("op_time") ?? t.nonBlankStr("scan_time"),
                    description: t.nonBlankStr("info")
                )
            }
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            tracks = []
        }

        if tracks.isEmpty && picUrl == nil && (shippingName?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) {
            return nil
        }

        let fallbackStatus: String?
        switch shippingStatus {
        case 20, 200: fallbackStatus = "运输中"
        case 40, 400: fallbackStatus = "待取件"
        case 50, 500: fallbackStatus = "已签收"
        default: fallbackStatus = nil
        }

        return ExpressDetail(
            trackingNo: no,
            statusDesc: raw?.nonBlankStr("status_type_desc") ?? fallbackStatus,
            courier: shippingName,
            goodsName: item.summary,
            goodsImage: picUrl,
            tracks: tracks
        )
    }

    // MARK: - Dual-source parcel fetching

    private func readParcels(cred: PickupCredential, requestedNo: String?) async throws -> [ExpressItem] {
        var out: [ExpressItem] = []
        var assistantErr: (any Error)?
        var stationErr: (any Error)?

        // ① 快递助手（全驿站聚合）
        do {
            let pages = requestedNo == nil ? 3 : 5
            for page in 0..<pages {
                let offset = page * 20
                let body = #"{"offset":\#(offset),"count":20,"channel":"express","entry_source":"assistant_search","status_type":0,"query_type":0}"#
                let env = try await postApi(cred: cred, api: Self.apiAssistantList, body: body)
                let list = env.optObject("result")?.optArray("track_info_list") ?? []
                var pageHasUnpicked = false
                for el in list {
                    guard let t = el.objectValue,
                          let trackingNo = t.nonBlankStr("tracking_number")?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() else {
                        continue
                    }
                    if let requestedNo, trackingNo != requestedNo { continue }
                    if out.contains(where: { $0.trackingNo == trackingNo }) { continue }
                    let trackDesc = t.nonBlankStr("track_desc")
                    let statusDesc = t.nonBlankStr("status_type_desc")
                    let (status, code) = Self.pddPickup(t)
                    if status != .picked { pageHasUnpicked = true }
                    out.append(
                        ExpressItem(
                            id: trackingNo,
                            platform: .pdd,
                            station: Self.extractStation(from: trackDesc) ?? statusDesc ?? "拼多多快递",
                            stationAddress: nil,
                            trackingNo: trackingNo,
                            pickupCode: code,
                            summary: t.nonBlankStr("goods_name") ?? t.nonBlankStr("shipping_name"),
                            imageUrl: t.nonBlankStr("pic_url"),
                            status: status,
                            arrivedAt: nil,
                            fetchDeadline: nil,
                            raw: t.toJSONString()
                        )
                    )
                }
                if requestedNo != nil, let match = out.first {
                    if match.status == .picked || match.status == .timeout || match.pickupCode != nil {
                        return out
                    }
                    break
                }
                if list.count < 20 || (requestedNo == nil && offset > 0 && !pageHasUnpicked) {
                    break
                }
                if page + 1 < pages && pageDelayMs > 0 {
                    try await Task.sleep(nanoseconds: pageDelayMs * 1_000_000)
                }
            }
        } catch PlatformError.rateLimited(let p) {
            if out.isEmpty { throw PlatformError.rateLimited(platform: p) }
            return out
        } catch PlatformError.needRelogin(let p) {
            throw PlatformError.needRelogin(platform: p)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            assistantErr = error
        }

        if sourceDelayMs > 0 {
            try await Task.sleep(nanoseconds: sourceDelayMs * 1_000_000)
        }

        // ② 多多驿站（门店在架实况）
        do {
            let env = try await postApi(cred: cred, api: Self.apiStationPackage, body: #"{"entry_source":"WX"}"#)
            if let result = env.optObject("result") {
                for el in result.optArray("combine_list") ?? [] {
                    guard let station = el.objectValue else { continue }
                    let stationName = station.nonBlankStr("company_name") ?? station.nonBlankStr("address") ?? "多多驿站"
                    let stationAddress = station.nonBlankStr("address")
                    for trackEl in station.optArray("combine_track_list") ?? [] {
                        guard let t = trackEl.objectValue,
                              let trackingNo = t.nonBlankStr("tracking_number")?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() else {
                            continue
                        }
                        if let requestedNo, trackingNo != requestedNo { continue }
                        mergeStationPackage(&out, t: t, trackingNo: trackingNo, stationName: stationName, stationAddress: stationAddress)
                    }
                }
                for key in ["package_list", "station_package_list", "wait_pick_list"] {
                    for el in result.optArray(key) ?? [] {
                        guard let t = el.objectValue,
                              let trackingNo = t.nonBlankStr("tracking_number")?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() else {
                            continue
                        }
                        if let requestedNo, trackingNo != requestedNo { continue }
                        let stationName = t.nonBlankStr("company_name")
                            ?? t.nonBlankStr("station_name")
                            ?? t.nonBlankStr("address")
                            ?? "多多驿站"
                        let stationAddress = t.nonBlankStr("address")
                        mergeStationPackage(&out, t: t, trackingNo: trackingNo, stationName: stationName, stationAddress: stationAddress)
                    }
                }
            }
        } catch PlatformError.needRelogin(let p) {
            throw PlatformError.needRelogin(platform: p)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            stationErr = error
        }

        if out.isEmpty || (requestedNo != nil && !out.contains(where: { $0.pickupCode != nil })) {
            if let err = assistantErr ?? stationErr {
                throw err
            }
        }
        return out
    }

    private func mergeStationPackage(
        _ out: inout [ExpressItem],
        t: [String: PickupJSON],
        trackingNo: String,
        stationName: String,
        stationAddress: String?
    ) {
        let (reported, stCode) = Self.pddPickup(t)
        if let idx = out.firstIndex(where: { $0.trackingNo == trackingNo }) {
            let exist = out[idx]
            let status: ExpressStatus
            if exist.status == .picked || reported == .picked {
                status = .picked
            } else if exist.status == .timeout || reported == .timeout {
                status = .timeout
            } else {
                status = .waitPickup
            }
            out[idx] = ExpressItem(
                id: exist.id,
                platform: exist.platform,
                station: stationName,
                stationAddress: exist.stationAddress ?? stationAddress,
                trackingNo: exist.trackingNo,
                pickupCode: status == .waitPickup ? (exist.pickupCode ?? stCode) : nil,
                pickupCodeSource: exist.pickupCodeSource,
                summary: exist.summary ?? t.nonBlankStr("shipping_name"),
                imageUrl: exist.imageUrl ?? t.nonBlankStr("pic_url"),
                status: status,
                arrivedAt: exist.arrivedAt ?? t.nonBlankStr("operation_time").flatMap(Self.parseChinaTime),
                fetchDeadline: exist.fetchDeadline,
                raw: exist.raw
            )
            return
        }
        let status: ExpressStatus
        if reported == .picked {
            status = .picked
        } else if reported == .timeout {
            status = .timeout
        } else {
            status = .waitPickup
        }
        out.append(
            ExpressItem(
                id: trackingNo,
                platform: .pdd,
                station: stationName,
                stationAddress: stationAddress,
                trackingNo: trackingNo,
                pickupCode: stCode,
                summary: t.nonBlankStr("shipping_name"),
                imageUrl: t.nonBlankStr("pic_url"),
                status: status,
                arrivedAt: t.nonBlankStr("operation_time").flatMap(Self.parseChinaTime),
                fetchDeadline: nil,
                raw: t.toJSONString()
            )
        )
    }

    // MARK: - Network helpers

    private func postLogin(api: String, phone: String, code: String?) async throws -> [String: PickupJSON] {
        try await gate.runSerialized(applyGap: false) {
            let ac = try await self.generateAntiContent()
            var dict: [String: PickupJSON] = [
                "mobile": .string(phone),
                "anti_content": .string(ac),
                "add_cookie": .bool(true),
                "support_enhance_type": .int(6),
                "login_app_id": .int(155),
                "country_id": .int(1),
                "tel_code": .int(86),
            ]
            if let code { dict["code"] = .string(code) }

            guard let url = URL(string: "\(Self.proxyBase)\(api)?pdduid=0") else {
                throw PlatformError.parseFailed(platform: self.platform, detail: "无效请求地址")
            }
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue(ac, forHTTPHeaderField: "anti-content")
            request.setValue("https://mobile.yangkeduo.com/login.html", forHTTPHeaderField: "Referer")
            request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data(PickupJSON.object(dict).toJSONString().utf8)

            let resp: PickupHTTPResponse
            do {
                resp = try await self.http.send(request, followRedirects: false)
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                throw PlatformError.networkError(platform: self.platform, cause: error)
            }

            let env: [String: PickupJSON]
            do {
                env = try PickupJSON.parseObject(resp.bodyString)
            } catch {
                throw PlatformError.parseFailed(platform: self.platform, detail: "响应非 JSON")
            }
            if let errCode = env.nonBlankStr("error_code"), errCode != "0" {
                throw PlatformError.parseFailed(
                    platform: self.platform,
                    detail: Self.sanitizePddError(env.nonBlankStr("error_msg"), errCode: errCode)
                )
            }
            return env
        }
    }

    private func postApi(cred: PickupCredential, api: String, body: String) async throws -> [String: PickupJSON] {
        var env = try await postApiOnce(cred: cred, api: api, body: body)
        if env.nonBlankStr("error_code") != "54001" {
            return env
        }
        for backoffMs in rateLimitBackoffsMs {
            await gate.setRateLimitCooldown(until: nowMs() + backoffMs)
            if backoffMs > 0 {
                try await Task.sleep(nanoseconds: UInt64(backoffMs) * 1_000_000)
            }
            env = try await postApiOnce(cred: cred, api: api, body: body)
            if env.nonBlankStr("error_code") != "54001" {
                return env
            }
        }
        throw PlatformError.rateLimited(platform: platform)
    }

    private func postApiOnce(cred: PickupCredential, api: String, body: String) async throws -> [String: PickupJSON] {
        try await gate.runSerialized(applyGap: true) {
            let ac = try await self.generateAntiContent()
            var cookieParts = ["PDDAccessToken=\(cred.token)"]
            if let uid = cred.extra["pdd_user_id"], !uid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                cookieParts.append("pdd_user_id=\(uid)")
            }
            if let uin = cred.extra["pdd_uin"], !uin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                cookieParts.append("pdd_user_uin=\(uin)")
            }

            guard let url = URL(string: "\(Self.proxyBase)\(api)") else {
                throw PlatformError.parseFailed(platform: self.platform, detail: "无效请求地址")
            }
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue(Self.wxUserAgent, forHTTPHeaderField: "User-Agent")
            request.setValue("https://mobile.yangkeduo.com/", forHTTPHeaderField: "Referer")
            request.setValue("https://mobile.yangkeduo.com", forHTTPHeaderField: "Origin")
            request.setValue(ac, forHTTPHeaderField: "anti-content")
            request.setValue(cred.token, forHTTPHeaderField: "accesstoken")
            request.setValue(cookieParts.joined(separator: "; "), forHTTPHeaderField: "Cookie")
            request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data(body.utf8)

            let resp: PickupHTTPResponse
            do {
                resp = try await self.http.send(request, followRedirects: false)
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                throw PlatformError.networkError(platform: self.platform, cause: error)
            }

            guard let env = try? PickupJSON.parseObject(resp.bodyString) else {
                if !resp.isSuccessful {
                    throw PlatformError.networkError(platform: self.platform, cause: PickupTransportError("HTTP \(resp.statusCode)"))
                }
                throw PlatformError.parseFailed(platform: self.platform, detail: "响应非 JSON")
            }
            let errCode = env.nonBlankStr("error_code")
            if errCode == "40001" {
                throw PlatformError.needRelogin(platform: self.platform)
            }
            if errCode == "54001" {
                return env
            }
            if let errCode, errCode != "0" {
                throw PlatformError.parseFailed(
                    platform: self.platform,
                    detail: Self.sanitizePddError(env.nonBlankStr("error_msg"), errCode: errCode)
                )
            }
            if !resp.isSuccessful {
                throw PlatformError.networkError(platform: self.platform, cause: PickupTransportError("HTTP \(resp.statusCode)"))
            }
            return env
        }
    }

    private func getMainSiteTrack(
        cred: PickupCredential,
        no: String,
        shippingId: String?,
        sourceType: String?
    ) async throws -> [String: PickupJSON]? {
        try await gate.runSerialized(applyGap: false) {
            let ac: String
            do {
                ac = try await self.antiContent.generate()
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                return nil
            }
            var qs = "?tracking_number=\(TaobaoHttp.urlEncode(no))&entry_source=9"
            if let shippingId, !shippingId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                qs += "&shipping_id=\(TaobaoHttp.urlEncode(shippingId))"
            }
            if let sourceType, !sourceType.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                qs += "&source_type=\(TaobaoHttp.urlEncode(sourceType))"
            }
            guard let url = URL(string: "\(Self.proxyBase)/api/express/shipping/track\(qs)") else {
                return nil
            }
            var request = URLRequest(url: url)
            request.httpMethod = "GET"
            request.setValue(ac, forHTTPHeaderField: "anti-content")
            request.setValue(cred.token, forHTTPHeaderField: "accesstoken")
            do {
                let resp = try await self.http.send(request, followRedirects: false)
                guard resp.isSuccessful else { return nil }
                return try? PickupJSON.parseObject(resp.bodyString)
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                return nil
            }
        }
    }

    private func generateAntiContent() async throws -> String {
        do {
            return try await antiContent.generate()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.parseFailed(platform: platform, detail: "拼多多安全校验初始化失败，请重试")
        }
    }

    // MARK: - Static parsing & privacy helpers (1:1 with Android top-level internals)

    /// 优先使用剩余毫秒数，兼容毫秒时间戳。拒绝过期或不完整的响应，避免用默认时长复活旧码。
    public static func pddIdentity(_ result: [String: PickupJSON]?, requestedAt: Int64) throws -> IdentityCode {
        try NishiRollout.executeThrowing(
            .pickup,
            native: { try pddIdentityNative(result, requestedAt: requestedAt) },
            generated: { try pddIdentityGenerated(result, requestedAt: requestedAt) }
        )
    }

    private static func pddIdentityGenerated(_ result: [String: PickupJSON]?, requestedAt: Int64) throws -> IdentityCode {
        let raw = result?.toJSONString() ?? "null"
        guard let parsed = NishiPickup.parsePddIdentity(raw, requestedAt) else {
            throw PlatformError.parseFailed(platform: .pdd, detail: "拼多多未返回有效身份码，请重新获取")
        }
        return IdentityCode(
            platform: PickupCodes.fromGeneratedPlatform(parsed.platform),
            type: PickupCodes.fromGeneratedCodeType(parsed.type),
            content: parsed.content,
            expireAt: parsed.expireAt
        )
    }

    private static func pddIdentityNative(_ result: [String: PickupJSON]?, requestedAt: Int64) throws -> IdentityCode {
        func invalid() throws -> Never {
            throw PlatformError.parseFailed(platform: .pdd, detail: "拼多多未返回有效身份码，请重新获取")
        }
        guard let fields = result else { try invalid() }
        guard let code = fields["identification_code"]?.exactStringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
              (6...80).contains(code.count),
              code.unicodeScalars.allSatisfy({ $0.value >= 33 && $0.value <= 126 && $0.value != 42 }) else {
            try invalid()
        }
        guard let expiry = fields.optInt64("expire_mills"),
              requestedAt >= 0 && requestedAt <= Int64.max - 86_400_000 else {
            try invalid()
        }
        let remaining = expiry >= 1_000_000_000_000 ? (expiry - requestedAt) : expiry
        guard (1_000...86_400_000).contains(remaining) else {
            try invalid()
        }
        return IdentityCode(platform: .pdd, type: .barcode, content: code, expireAt: requestedAt + remaining)
    }

    /// 已签收、已过期的物流历史里可能仍含原码。只从取件专用字段或明确文案读取。
    public static func pddPickup(_ item: [String: PickupJSON]) -> (ExpressStatus, String?) {
        NishiRollout.execute(
            .pickup,
            native: { pddPickupNative(item) },
            generated: { pddPickupGenerated(item) },
            equivalent: samePddPickup
        )
    }

    private static func pddPickupGenerated(_ item: [String: PickupJSON]) -> (ExpressStatus, String?) {
        guard let parsed = NishiPickup.parsePddPickup(item.toJSONString()) else {
            return (.unknown, nil)
        }
        return (PickupCodes.fromGeneratedStatus(parsed.status), parsed.code)
    }

    private static func samePddPickup(_ lhs: (ExpressStatus, String?), _ rhs: (ExpressStatus, String?)) -> Bool {
        lhs.0 == rhs.0 && lhs.1 == rhs.1
    }

    private static func pddPickupNative(_ item: [String: PickupJSON]) -> (ExpressStatus, String?) {
        func field(_ key: String) -> String? {
            item[key]?.primitiveContent?.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let status = field("status_type").flatMap(Int64.init)
        let label = field("status_type_desc") ?? ""
        let desc = field("track_desc") ?? ""

        if status == 500 || status == 50 ||
            label.contains("已签收") || label.contains("已取") ||
            desc.contains("已取件") || desc.contains("已取出") || desc.contains("本人已签收") {
            return (.picked, nil)
        }
        if label.contains("已过期") || label.contains("已退回") || desc.contains("超时退回") {
            return (.timeout, nil)
        }

        let trackingNo = field("tracking_number")
        let candidates: [String?] = [
            field("pick_code"),
            field("pickup_code"),
            firstGroup(in: desc, regex: descriptionCodeRegex, group: 1),
        ]
        var code: String?
        for rawCandidate in candidates.compactMap({ $0 }) {
            var cleaned = rawCandidate
            if cleaned.hasPrefix("取件码") {
                cleaned = String(cleaned.dropFirst("取件码".count))
            }
            cleaned = String(cleaned.drop(while: { $0 == ":" || $0 == "：" || $0 == " " }))
            if PickupCodes.usableNative(cleaned),
               trackingNo.map({ cleaned.caseInsensitiveCompare($0) != .orderedSame }) ?? true {
                code = cleaned
                break
            }
        }

        let nsDesc = desc as NSString
        let hasArriveStation = stationArriveRegex.firstMatch(in: desc, range: NSRange(location: 0, length: nsDesc.length)) != nil
        let state: ExpressStatus
        if code != nil || status == 400 || status == 40 ||
            label.contains("待取") || desc.contains("待取") ||
            desc.contains("代收") || desc.contains("驿站") || hasArriveStation {
            state = .waitPickup
        } else if status == 200 || status == 20 || status == 300 || status == 30 {
            state = .inTransit
        } else {
            state = .unknown
        }
        return (state, code)
    }

    public static func sanitizePddError(_ rawMsg: String?, errCode: String) -> String {
        NishiRollout.execute(
            .pickup,
            native: { sanitizePddErrorNative(rawMsg, errCode: errCode) },
            generated: { NishiPickup.sanitizePddError(rawMsg, errCode) }
        )
    }

    private static func sanitizePddErrorNative(_ rawMsg: String?, errCode: String) -> String {
        let raw = rawMsg ?? ""
        let nsRaw = raw as NSString
        let collapsed = whitespaceRegex
            .stringByReplacingMatches(in: raw, range: NSRange(location: 0, length: nsRaw.length), withTemplate: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let nsClean = collapsed as NSString
        let range = NSRange(location: 0, length: nsClean.length)
        let unsafe = collapsed.isEmpty
            || collapsed.count > 40
            || collapsed.contains("{")
            || collapsed.contains("}")
            || collapsed.contains("\"")
            || urlSchemeRegex.firstMatch(in: collapsed, range: range) != nil
            || maskedMobileRegex.firstMatch(in: collapsed, range: range) != nil
            || fullMobileRegex.firstMatch(in: collapsed, range: range) != nil
            || longDigitsRegex.firstMatch(in: collapsed, range: range) != nil
            || sensitiveWordRegex.firstMatch(in: collapsed, range: range) != nil
        return unsafe ? "拼多多请求失败（错误码 \(errCode)）" : "\(collapsed) (\(errCode))"
    }

    // MARK: - Private helpers

    private static func extractStation(from trackDesc: String?) -> String? {
        guard let text = trackDesc else { return nil }
        let ns = text as NSString
        let range = NSRange(location: 0, length: ns.length)
        if let match = stationArriveRegex.firstMatch(in: text, range: range), match.numberOfRanges >= 3 {
            let g1 = ns.substring(with: match.range(at: 1))
            let g2 = ns.substring(with: match.range(at: 2))
            return (g1 + g2).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if stationDeliveryContextRegex.firstMatch(in: text, range: range) != nil,
           let bracket = firstGroup(in: text, regex: stationBracketRegex, group: 1) {
            return bracket.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return nil
    }

    private static func firstGroup(in text: String, regex: NSRegularExpression, group: Int) -> String? {
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)),
              match.numberOfRanges > group else {
            return nil
        }
        let range = match.range(at: group)
        guard range.location != NSNotFound else { return nil }
        return ns.substring(with: range)
    }

    private static func parseCookieMap(_ setCookies: [String]) -> [String: String] {
        var out: [String: String] = [:]
        for raw in setCookies {
            let first = raw.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false)
                .first.map(String.init)?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard let eq = first.firstIndex(of: "="), eq > first.startIndex else { continue }
            let name = String(first[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let value = String(first[first.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            out[name] = value
        }
        return out
    }

    private static func parseChinaTime(_ text: String) -> Int64? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
        guard let date = formatter.date(from: text) else { return nil }
        return Int64(date.timeIntervalSince1970 * 1000)
    }

    private actor RequestGate {
        private let minRequestGapMs: Int64
        private let nowMs: @Sendable () -> Int64
        private var lastRequestAtMs: Int64 = 0
        private var rateLimitCooldownUntilMs: Int64 = 0
        private var mainTrackCooldownUntilMs: Int64 = 0
        private var locked = false
        private var waiters: [CheckedContinuation<Void, Never>] = []

        init(minRequestGapMs: Int64, nowMs: @escaping @Sendable () -> Int64) {
            self.minRequestGapMs = minRequestGapMs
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

        func setRateLimitCooldown(until: Int64) {
            rateLimitCooldownUntilMs = max(rateLimitCooldownUntilMs, until)
        }

        func setMainTrackCooldown(until: Int64) {
            mainTrackCooldownUntilMs = max(mainTrackCooldownUntilMs, until)
        }

        func isMainTrackCoolingDown() -> Bool {
            nowMs() < mainTrackCooldownUntilMs
        }

        func runSerialized<T: Sendable>(
            applyGap: Bool,
            operation: @Sendable () async throws -> T
        ) async throws -> T {
            await acquire()
            defer { release() }
            if applyGap {
                let now = nowMs()
                let waitUntil = max(lastRequestAtMs > 0 ? lastRequestAtMs + minRequestGapMs : 0, rateLimitCooldownUntilMs)
                if waitUntil > now {
                    try await Task.sleep(nanoseconds: UInt64(waitUntil - now) * 1_000_000)
                }
            }
            defer {
                if applyGap {
                    lastRequestAtMs = nowMs()
                }
            }
            return try await operation()
        }
    }
}
