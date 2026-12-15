import Foundation

// MARK: - Water Client (ilife798)

public final class WaterClient: WaterServicing, @unchecked Sendable {
    public static let defaultGateway = "https://i.ilife798.com/api/v1"
    private let gateway: String
    private let session: URLSession

    public init(gateway: String = defaultGateway) {
        self.gateway = gateway.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        self.session = URLSession(configuration: cfg)
    }

    public func fetchCaptcha(key: String) async throws -> Data {
        let encoded = key.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? key
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let req = try buildRequest(path: "/captcha/?s=\(encoded)&r=\(ts)", token: "", body: nil)
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode), !data.isEmpty else {
            throw NishiError.server("图形验证码获取失败")
        }
        return data
    }

    public func sendSmsCode(phone: String, captcha: String, key: String) async throws {
        _ = try await jsonRequest(path: "/acc/login/code", token: "", body: ["un": phone, "authCode": captcha, "s": key])
    }

    public func login(phone: String, code: String) async throws -> String {
        let sign = WaterCrypto.loginSign(phone: phone, code: code)
        let res = try await jsonRequest(path: "/acc/login?sign=\(sign)", token: "", body: ["authCode": code, "un": phone])
        if let data = res["data"] as? [String: Any],
           let al = data["al"] as? [String: Any],
           let token = al["token"] as? String,
           !token.isEmpty, token != "null" {
            return token
        }
        throw NishiError.server("登录未返回有效凭据，请重试")
    }

    public func fetchDevices(token: String) async throws -> [WaterDevice] {
        let res = try await jsonRequest(path: "/ui/app/master", token: token, body: nil)
        guard let data = res["data"] as? [String: Any], data["account"] != nil else {
            throw NishiError.sessionExpired("喝水登录已过期，请重新登录")
        }
        let items = data["favos"] as? [[String: Any]] ?? []
        var seen = Set<String>()
        return items.compactMap { item in
            guard let id = item["id"] as? String, !id.isEmpty, id != "null", seen.insert(id).inserted else { return nil }
            let rawName = (item["name"] as? String) ?? ""
            let name = (rawName.isEmpty || rawName == "null") ? "饮水设备" : rawName
            return WaterDevice(id: id, name: name)
        }
    }

    public func bindDevice(token: String, rawId: String) async throws {
        let normalized = DeviceIdParser.normalize(rawId)
        guard !normalized.isEmpty else { throw NishiError.invalidInput("无效设备编号") }
        let resolved = await resolveQrDevice(token: token, id: normalized)
        let enc = resolved.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? resolved
        _ = try await jsonRequest(path: "/dev/favo?did=\(enc)&remove=0", token: token, body: nil)
    }

    public func deviceStatus(token: String, id: String) async throws -> WaterDeviceStatus {
        let enc = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id
        let res = try await jsonRequest(path: "/ui/app/dev/status?did=\(enc)&more=false", token: token, body: nil)
        guard let data = res["data"] as? [String: Any],
              let dev = data["device"] as? [String: Any] else {
            throw NishiError.server("设备状态读取失败")
        }
        if let reported = dev["id"], !(reported is NSNull) {
            let reportedID = String(describing: reported).trimmingCharacters(in: .whitespacesAndNewlines)
            guard reportedID.isEmpty || reportedID == "null" || reportedID == id else {
                throw NishiError.server("设备编号不一致，请核对后再试")
            }
        }
        guard let rawLink = dev["status"], let link = Int(String(describing: rawLink)) else {
            throw NishiError.server("设备链路状态未知")
        }
        let rawGene = (dev["gene"] as? [String: Any])?["status"]
        let gene = rawGene.flatMap { Int(String(describing: $0)) } ?? 0
        return WaterDeviceStatus(link: link, gene: gene)
    }

    public func startDevice(token: String, id: String, payType: Int = 91) async throws {
        let enc = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id
        _ = try await jsonRequest(path: "/dev/start?did=\(enc)&upgrade=true&ptype=\(payType)&rcp=false", token: token, body: nil)
    }

    private func resolveQrDevice(token: String, id: String) async -> String {
        let enc = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id
        if let res = try? await jsonRequest(path: "/qr/use?id=\(enc)", token: token, body: nil),
           let data = res["data"] as? [String: Any],
           let dev = data["dev"] as? [String: Any],
           let resolved = dev["id"] as? String, !resolved.isEmpty, resolved != "null" {
            return resolved
        }
        return id
    }

    private func buildRequest(path: String, token: String, body: [String: Any]?) throws -> URLRequest {
        guard let url = URL(string: gateway + path) else { throw NishiError.invalidInput("无效喝水地址") }
        var req = URLRequest(url: url)
        req.httpMethod = body == nil ? "GET" : "POST"
        req.setValue("1,1", forHTTPHeaderField: "ApplicationType")
        req.setValue("3.1.9", forHTTPHeaderField: "VersionCode")
        req.setValue("Android_ilife798_3.1.9", forHTTPHeaderField: "User-Agent")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("zh-Hans-CN;q=1", forHTTPHeaderField: "Accept-Language")
        if !token.isEmpty { req.setValue(token, forHTTPHeaderField: "Authorization") }
        if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body) }
        return req
    }

    private func jsonRequest(path: String, token: String, body: [String: Any]?) async throws -> [String: Any] {
        let req = try buildRequest(path: path, token: token, body: body)
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw NishiError.network("网络异常") }
        if http.statusCode == 401 { throw NishiError.sessionExpired("喝水登录已过期，请重新登录") }
        guard (200..<300).contains(http.statusCode) else {
            throw NishiError.server("服务暂时不可用（\(http.statusCode)）")
        }
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw NishiError.server("服务返回格式异常")
        }
        let code = (json["code"] as? Int) ?? Int.min
        if code == -99 { throw NishiError.sessionExpired("喝水登录已过期，请重新登录") }
        if code == -21 { throw NishiError.sessionExpired("设备登录未被接受，请重新登录") }
        if code != 0 {
            let msg: String
            switch code {
            case -88: msg = "请先在慧生活798完成代扣签约"
            case -87: msg = "代扣签约已过期，请在慧生活798重新签约"
            case -52: msg = "账户欠费，请充值后使用"
            case -20: msg = "请先在慧生活798绑定一卡通账户"
            case -19: msg = "设备准备中，请稍后再试"
            case -82: msg = "请先在慧生活798完成支付"
            default:
                let m = (json["msg"] as? String) ?? ""
                msg = m.isEmpty ? "请求失败（\(code)）" : m
            }
            throw NishiError.server(msg)
        }
        return json
    }
}

// MARK: - Wash Client (Qiekj)

public final class WashClient: WashServicing, @unchecked Sendable {
    private let baseUrl = "https://userapi.qiekj.com"
    private let session: URLSession
    private let decoder = JSONDecoder()

    public convenience init() {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        self.init(configuration: cfg)
    }

    init(configuration: URLSessionConfiguration) {
        self.session = URLSession(configuration: configuration)
    }

    public func sendSmsCode(phone: String) async throws {
        _ = try await request(path: "/common/sms/sendCode", params: [("phone", phone), ("template", "reg")], token: "")
    }

    public func login(phone: String, code: String) async throws -> String {
        let reg = try await post(path: "/user/reg", params: [("phone", phone), ("verify", code), ("channel", WashCrypto.channel)], token: "", responseType: WashUserRegDTO.self)
        guard let token = reg.token, !token.isEmpty else {
            throw NishiError.server("登录返回信息不完整")
        }
        return token
    }

    public func validateSession(token: String) async throws -> WashUserInfo {
        try await post(path: "/user/info", params: [("token", token)], token: token, responseType: WashUserInfo.self)
    }

    public func latestUsed(token: String) async throws -> [WashDevice] {
        try await post(path: "/goods/latestUsed", params: [("categoryCode", "001"), ("token", token)], token: token, responseType: [WashDevice].self)
    }

    public func goodsDetails(token: String, goodsId: Int) async throws -> WashGoodsDetail {
        try await post(path: "/goods/normal/details", params: [("goodsId", String(goodsId)), ("token", token)], token: token, responseType: WashGoodsDetail.self)
    }

    public func goodsSkus(token: String, goodsId: Int) async throws -> [WashSku] {
        try await post(path: "/goods/normal/skus", params: [("goodsId", String(goodsId)), ("token", token)], token: token, responseType: [WashSku].self)
    }

    public func attachList(token: String, goodsId: Int) async throws -> [WashAddon] {
        try await post(path: "/goods/attachList/v3", params: [("goodsId", String(goodsId)), ("token", token)], token: token, responseType: [WashAddon].self)
    }

    public func goodsScan(token: String, code: String) async throws -> WashGoodsScan {
        try await post(path: "/goods/scan/v2", params: [("NQT", code), ("token", token)], token: token, responseType: WashGoodsScan.self)
    }

    public func createTrade(token: String, promotions: String, items: String) async throws -> WashCreateTrade {
        try await post(
            path: "/trade/create",
            params: [("promotions", promotions), ("items", items), ("token", token)],
            token: token,
            responseType: WashCreateTrade.self
        )
    }

    public func prePay(token: String, orderNo: String, payType: Int) async throws -> WashPrePay {
        try await post(
            path: "/pay/unify/prePay",
            params: [("orderNo", orderNo), ("payType", String(payType)), ("token", token)],
            token: token,
            responseType: WashPrePay.self
        )
    }

    public func orderList(token: String, page: Int, pageSize: Int = 20) async throws -> WashOrderPage {
        try await post(path: "/order/list", params: [("page", String(page)), ("pageSize", String(pageSize)), ("orderStatus", ""), ("token", token)], token: token, responseType: WashOrderPage.self)
    }

    public func orderDetail(token: String, orderId: String) async throws -> WashOrderDetail {
        try await post(path: "/order/detail", params: [("orderId", orderId), ("token", token)], token: token, responseType: WashOrderDetail.self)
    }

    private func post<T: Decodable>(path: String, params: [(String, String)], token: String, responseType: T.Type) async throws -> T {
        let data = try await request(path: path, params: params, token: token)
        guard let payload = try decoder.decode(WashPayload<T>.self, from: data).data else {
            throw NishiError.server("返回数据为空")
        }
        return payload
    }

    private func request(path: String, params: [(String, String)], token: String) async throws -> Data {
        guard let url = URL(string: baseUrl + path) else { throw NishiError.invalidInput("无效洗衣地址") }
        let timestamp = String(Int64(Date().timeIntervalSince1970 * 1000))
        let sign = WashCrypto.signature(path: path, token: token, timestamp: timestamp)

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.httpBody = FormEncoding.encode(params)
        req.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        req.setValue(token, forHTTPHeaderField: "Authorization")
        req.setValue(WashCrypto.version, forHTTPHeaderField: "Version")
        req.setValue(WashCrypto.channel, forHTTPHeaderField: "channel")
        req.setValue(timestamp, forHTTPHeaderField: "timestamp")
        req.setValue(sign, forHTTPHeaderField: "sign")

        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw NishiError.network("网络异常") }
        if http.statusCode == 401 || http.statusCode == 403 {
            throw NishiError.sessionExpired("洗衣账户登录已失效，请重新登录")
        }
        guard (200..<300).contains(http.statusCode) else {
            throw NishiError.server("洗衣服务连接失败（\(http.statusCode)）")
        }
        let wrapper = try decoder.decode(WashResponseStatus.self, from: data)
        if wrapper.code == 2 {
            throw NishiError.sessionExpired("洗衣账户登录已失效，请重新登录")
        }
        if wrapper.code != 0 {
            let msg = wrapper.msg ?? "操作失败"
            if msg.contains("登录") || msg.localizedCaseInsensitiveContains("token") || msg.contains("认证") || msg.contains("过期") {
                throw NishiError.sessionExpired("洗衣账户登录已失效，请重新登录")
            }
            throw NishiError.server(msg)
        }
        return data
    }
}

private struct WashResponseStatus: Decodable {
    let code: Int
    let msg: String?
}

private struct WashPayload<T: Decodable>: Decodable {
    let data: T?
}

private struct WashUserRegDTO: Decodable {
    let token: String?
}

// MARK: - GitHub Update Checker

public final class GitHubUpdateChecker: UpdateChecking, @unchecked Sendable {
    private let urlString: String

    public init(urlString: String = "https://api.github.com/repos/gulijushi-svg/nishi/releases/latest") {
        self.urlString = urlString
    }

    public func fetchLatestRelease() async throws -> AppReleaseInfo? {
        guard let url = URL(string: urlString) else { return nil }
        var req = URLRequest(url: url)
        req.setValue("nishi-ios/1.3.2", forHTTPHeaderField: "User-Agent")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        return AppReleaseInfo(
            tagName: (json["tag_name"] as? String) ?? "",
            title: (json["name"] as? String) ?? "",
            body: (json["body"] as? String) ?? "",
            pageUrl: (json["html_url"] as? String) ?? "",
            publishedAt: (json["published_at"] as? String) ?? ""
        )
    }
}
