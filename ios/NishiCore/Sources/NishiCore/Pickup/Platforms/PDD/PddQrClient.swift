import CommonCrypto
import Foundation

/// 拼多多扫码登录客户端（与 Android PddQrClient 1:1 对齐）。
/// 链路：genQr → checkQr 轮询 → authTicket 换登录态（54002 触发二次验证：vcPreCk + obtainCaptcha + userVerify / challengeCaptcha + challengeVerify）。
public final class PddQrClient: @unchecked Sendable {
    public struct QrInfo: Sendable, Equatable {
        public let secretKey: String
        public let qrContent: String

        public init(secretKey: String, qrContent: String) {
            self.secretKey = secretKey
            self.qrContent = qrContent
        }
    }

    public enum CheckResult: Sendable, Equatable {
        case waiting
        case expired
        case ticket(String)
    }

    public enum AuthResult: Sendable, Equatable {
        case ok(PickupCredential)
        case needVerify(verifyAuthToken: String)
    }

    public struct PreCk: Sendable, Equatable {
        public let serverTime: Int64?
        public let salt: String

        public init(serverTime: Int64?, salt: String) {
            self.serverTime = serverTime
            self.salt = salt
        }
    }

    /// type=101 知识验证题（challenge_captcha 下发，原生弹窗作答）
    public struct QuizQuestion: Sendable, Equatable {
        public let questionId: Int
        public let desc: String
        public let style: String
        public let options: [String: String]
        public let correctAnswerCnt: Int
        public let questionOrder: Int

        public init(
            questionId: Int,
            desc: String,
            style: String,
            options: [String: String],
            correctAnswerCnt: Int = 1,
            questionOrder: Int = 0
        ) {
            self.questionId = questionId
            self.desc = desc
            self.style = style
            self.options = options
            self.correctAnswerCnt = correctAnswerCnt
            self.questionOrder = questionOrder
        }
    }

    private static let scene = "AUTH_LOGIN"
    private static let qrAppId = 512
    private static let proxyBase = "https://mobile.yangkeduo.com/proxy/api"
    private static let rsaModulusHex =
        "00B5F32E7F62AC544E16C185366CC4D743A28C6D23D94648862530A1A984090ED6B59C6C8F04C487424" +
        "5F26C9693C8085AE5E36A411D29D769C2210FFEDFE330254812D88C559E9618AE945FD4AD197FE8E4C148B439F3C277E78B38B90058759C8EAC3E67C7A6EB4B3B76650971BCA6B6E41FC74437A4012ECE410D8B0AD194C1B5CDD8BED891670274A4F88AAA4438361A384A5CA89EA6DBAB27E7934A5B82EFD5854D114803195572EAC50908C9335A523B81AD0C5AFA8E50C626B403965F2622CF38BDD2246A807B552D7344D6EE1A6E30A4E3B3A4A94C6CA76C3A96782639521FF91D3C0C076150F117DEE1E36E0A35E8A50AC1A465686DAD1AB7078592C1"
    private static let charset = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".utf8)

    private let antiContent: any PddAntiContentProviding
    private let http: any PickupHTTPTransport
    private let nowMs: @Sendable () -> Int64
    private let lock = NSLock()
    /// 本次验证会话的 AES key/iv（vcPreCk 时生成）
    private var sessionKey: ([UInt8], [UInt8])?

    public init(
        antiContent: any PddAntiContentProviding,
        http: any PickupHTTPTransport = URLSessionPickupHTTPTransport(timeoutInterval: 15),
        nowMs: @escaping @Sendable () -> Int64 = PickupClock.nowMs
    ) {
        self.antiContent = antiContent
        self.http = http
        self.nowMs = nowMs
    }

    // MARK: - 扫码

    /// 生成登录二维码。`qrContent` 需渲染成二维码供拼多多 App 扫码确认。
    public func genQr() async throws -> QrInfo {
        let ac = try await anti()
        let body: PickupJSON = .object([
            "pdd_biz_scene": .string(Self.scene),
            "anti_content": .string(ac),
            "scene_data": .object(["app_id": .int(Int64(Self.qrAppId))]),
        ])
        let resp = try await post(api: "api/cupid/query_qr_code", body: body, ac: ac)
        guard let env = parseJson(resp) else {
            throw fail("query_qr_code 响应非 JSON")
        }
        let secretKey = env.optStr("secret_key") ?? ""
        let qrContent = env.optStr("data") ?? ""
        if secretKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
            qrContent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw fail("query_qr_code 缺 secret_key/data")
        }
        return QrInfo(secretKey: secretKey, qrContent: qrContent)
    }

    /// 轮询扫码状态：60022=无更新，60020=过期，含 ticket=已确认。
    public func checkQr(secretKey: String) async throws -> CheckResult {
        let ac = try await anti()
        let body: PickupJSON = .object([
            "secret_key": .string(secretKey),
            "anti_content": .string(ac),
            "pdd_biz_scene": .string(Self.scene),
        ])
        let resp = try await post(api: "api/cupid/login/check_qr_code", body: body, ac: ac)
        guard let env = parseJson(resp) else { return .waiting }
        if let ticket = env.nonBlankStr("ticket") {
            return .ticket(ticket)
        }
        if env.optStr("error_code") == "60020" {
            return .expired
        }
        return .waiting
    }

    /// ticket 换登录态。成功 → `.ok(PickupCredential)`；54002 → `.needVerify(verifyAuthToken:)`。
    public func authTicket(
        ticket: String,
        secretKey: String,
        vat: String? = nil,
        status: Int? = nil
    ) async throws -> AuthResult {
        let ac = try await anti()
        var dict: [String: PickupJSON] = [
            "ticket": .string(ticket),
            "secret_key": .string(secretKey),
            "add_cookie": .bool(true),
            "anti_content": .string(ac),
        ]
        if let vat { dict["verify_auth_token"] = .string(vat) }
        if let status { dict["status"] = .int(Int64(status)) }

        let resp = try await post(api: "api/sigerus/auth/ticket", body: .object(dict), ac: ac)
        let env = parseJson(resp)
        let cookies = parseCookieMap(resp.setCookies)
        if let token = cookies["PDDAccessToken"], !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            var extra: [String: String] = [:]
            if let uid = cookies["pdd_user_id"] { extra["pdd_user_id"] = uid }
            if let uin = cookies["pdd_user_uin"] { extra["pdd_uin"] = uin }
            return .ok(PickupCredential(platform: .pdd, token: token, extra: extra, capturedAt: nowMs()))
        }
        let errCode = env?.optStr("error_code") ?? ""
        if errCode == "54002", let vatNew = env?.nonBlankStr("verify_auth_token") {
            return .needVerify(verifyAuthToken: vatNew)
        }
        let msg = env?.optStr("error_msg") ?? ""
        throw fail("auth/ticket 失败：\(msg) (\(errCode))")
    }

    // MARK: - 二次验证

    /// 验证预检：生成会话 AES key/iv → RSA-2048 密钥交换 + AES-CBC 加密参数。
    public func vcPreCk(vat: String) async throws -> PreCk {
        let ac = try await anti()
        let (key, iv) = Self.randomKeyIv()
        setSessionKey((key, iv))

        let params: PickupJSON = .object([
            "anti_content": .string(ac),
            "sdk_type": .int(1),
            "client_time": .int(nowMs()),
        ])
        let keyStr = String(bytes: key, encoding: .utf8) ?? ""
        let ivStr = String(bytes: iv, encoding: .utf8) ?? ""
        let encryptedContent = try Self.aesEncrypt(plain: params.toJSONString(), key: key, iv: iv)
        let encryptedA = try Self.rsaEncryptB64(keyStr)
        let encryptedV = try Self.rsaEncryptB64(ivStr)

        let body: PickupJSON = .object([
            "e": .bool(true),
            "verify_auth_token": .string(vat),
            "content": .string(encryptedContent),
            "a": .string(encryptedA),
            "v": .string(encryptedV),
        ])
        let resp = try await post(api: "api/phantom/vc_pre_ck", body: body, ac: ac)
        guard let outer = parseJson(resp) else {
            throw fail("vc_pre_ck 响应非 JSON")
        }
        guard let data = decryptResponse(outer, key: key, iv: iv) else {
            throw fail("vc_pre_ck 解密失败")
        }
        let serverTime = data.optInt64("server_time").flatMap { $0 > 0 ? $0 : nil }
        return PreCk(serverTime: serverTime, salt: data.optStr("salt") ?? "")
    }

    /// 获取验证码类型（1/2/3=短信 Text；-1=失败或非零 code）。
    public func obtainCaptcha(vat: String, salt: String) async throws -> Int {
        let ac = try await anti()
        guard let (key, iv) = getSessionKey() else {
            throw fail("会话密钥缺失，须先 vcPreCk")
        }
        let params: PickupJSON = .object([
            "anti_content": .string(ac),
            "verify_auth_token": .string(vat),
            "captcha_collect": .string(""),
            "salt": .string(salt),
            "wp": .bool(false),
        ])
        let encrypted = try encryptBody(params: params, vat: vat, key: key, iv: iv)
        let resp = try await post(api: "api/phantom/obtain_captcha", body: encrypted, ac: ac)
        guard let outer = parseJson(resp),
              let data = decryptResponse(outer, key: key, iv: iv),
              (data.optInt64("code") ?? -1) == 0 else {
            return -1
        }
        return Int(data.optInt64("type") ?? -1)
    }

    /// 提交短信验证码（Text 类型）。返回 true 表示服务端受理通过。
    public func userVerify(vat: String, salt: String, code: String) async throws -> Bool {
        let ac = try await anti()
        guard let (key, iv) = getSessionKey() else {
            throw fail("会话密钥缺失，须先 vcPreCk")
        }
        let params: PickupJSON = .object([
            "anti_content": .string(ac),
            "verify_auth_token": .string(vat),
            "salt": .string(salt),
            "captcha_collect": .string(""),
            "verify_code": .string(code),
        ])
        let encrypted = try encryptBody(params: params, vat: vat, key: key, iv: iv)
        let resp = try await post(api: "api/phantom/user_verify", body: encrypted, ac: ac)
        guard let outer = parseJson(resp),
              let data = decryptResponse(outer, key: key, iv: iv) else {
            return false
        }
        return (data.optInt64("code") ?? -1) == 0
    }

    /// 拉取 type=101 知识验证题（challenge_captcha）。
    public func challengeCaptcha(vat: String, salt: String) async throws -> QuizQuestion? {
        let ac = try await anti()
        guard let (key, iv) = getSessionKey() else {
            throw fail("会话密钥缺失，须先 vcPreCk")
        }
        let params: PickupJSON = .object([
            "anti_content": .string(ac),
            "verify_auth_token": .string(vat),
            "salt": .string(salt),
        ])
        let encrypted = try encryptBody(params: params, vat: vat, key: key, iv: iv)
        let resp = try await post(api: "api/phantom/challenge_captcha", body: encrypted, ac: ac)
        let parsed = parseJson(resp)
        let data = parsed.flatMap { decryptResponse($0, key: key, iv: iv) } ?? parsed
        guard let data, (data.optInt64("code") ?? -1) == 0,
              let opts = data.optObject("options") else {
            return nil
        }
        var optionMap: [String: String] = [:]
        for (k, v) in opts {
            optionMap[k] = v.primitiveContent ?? ""
        }
        return QuizQuestion(
            questionId: Int(data.optInt64("question_id") ?? -1),
            desc: data.optStr("question_desc") ?? "",
            style: data.optStr("question_style") ?? "",
            options: optionMap,
            correctAnswerCnt: max(1, Int(data.optInt64("correct_answer_cnt") ?? 1)),
            questionOrder: Int(data.optInt64("question_order") ?? 0)
        )
    }

    /// 提交知识题答案（challenge_verify）。0=全部通过；3002=答错（取下一题）。
    public func challengeVerify(
        vat: String,
        salt: String,
        questionId: Int,
        optionKeys: [String],
        questionOrderNumber: Int
    ) async throws -> Int {
        let ac = try await anti()
        let body: PickupJSON = .object([
            "anti_content": .string(ac),
            "verify_auth_token": .string(vat),
            "useNativeAntiToken": .bool(true),
            "salt": .string(salt),
            "question_id": .int(Int64(questionId)),
            "user_options": .array(optionKeys.map(PickupJSON.string)),
            "question_order_number": .int(Int64(questionOrderNumber)),
        ])
        let resp = try await post(api: "api/phantom/challenge_verify", body: body, ac: ac)
        guard let data = parseJson(resp) else { return -1 }
        return Int(data.optInt64("code") ?? -1)
    }

    /// 构造官方二次验证页 URL（供 Stage 2 WebView 兜底页加载）。
    public static func verifyPageUrl(vat: String, secretKey: String, ticket: String) -> String {
        let q = TaobaoHttp.urlEncode
        return "https://mobile.yangkeduo.com/psnl_verification.html"
            + "?VerifyAuthToken=\(q(vat))&secret_key=\(q(secretKey))"
            + "&ticket=\(q(ticket))&from=qr_code_login"
    }

    // MARK: - HTTP & Crypto helpers

    private func post(api: String, body: PickupJSON, ac: String) async throws -> PickupHTTPResponse {
        guard let url = URL(string: "\(Self.proxyBase)/\(api)?pdduid=0") else {
            throw fail("无效 PDD 请求地址")
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(ac, forHTTPHeaderField: "anti-content")
        request.setValue("https://mobile.yangkeduo.com/login.html", forHTTPHeaderField: "Referer")
        request.setValue("application/json;charset=UTF-8", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(body.toJSONString().utf8)
        do {
            return try await http.send(request, followRedirects: false)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.networkError(platform: .pdd, cause: error)
        }
    }

    private func anti() async throws -> String {
        do {
            return try await antiContent.generate()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw PlatformError.parseFailed(platform: .pdd, detail: "anti-content 生成失败：\(error.localizedDescription)")
        }
    }

    private func parseJson(_ resp: PickupHTTPResponse) -> [String: PickupJSON]? {
        try? PickupJSON.parseObject(resp.bodyString)
    }

    private func parseCookieMap(_ setCookies: [String]) -> [String: String] {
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

    private func fail(_ message: String) -> PlatformError {
        PlatformError.parseFailed(platform: .pdd, detail: message)
    }

    private func getSessionKey() -> ([UInt8], [UInt8])? {
        lock.lock()
        defer { lock.unlock() }
        return sessionKey
    }

    private func setSessionKey(_ pair: ([UInt8], [UInt8])) {
        lock.lock()
        sessionKey = pair
        lock.unlock()
    }

    private func encryptBody(params: PickupJSON, vat: String, key: [UInt8], iv: [UInt8]) throws -> PickupJSON {
        let encrypted = try Self.aesEncrypt(plain: params.toJSONString(), key: key, iv: iv)
        return .object([
            "e": .bool(true),
            "verify_auth_token": .string(vat),
            "content": .string(encrypted),
        ])
    }

    private func decryptResponse(_ outer: [String: PickupJSON], key: [UInt8], iv: [UInt8]) -> [String: PickupJSON]? {
        if outer.optBool("e") != true {
            return outer
        }
        guard let content = outer.nonBlankStr("content"),
              let plain = try? Self.aesDecrypt(base64: content, key: key, iv: iv) else {
            return nil
        }
        return try? PickupJSON.parseObject(plain)
    }

    internal static func aesEncrypt(plain: String, key: [UInt8], iv: [UInt8]) throws -> String {
        guard key.count == kCCKeySizeAES128, iv.count == kCCBlockSizeAES128 else {
            throw NishiCryptoError.invalidKeyOrInput
        }
        let input = Array(plain.utf8)
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytes: size_t = 0
        let status = CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmAES),
            CCOptions(kCCOptionPKCS7Padding),
            key,
            key.count,
            iv,
            input,
            input.count,
            &outBytes,
            outLen,
            &numBytes
        )
        guard status == kCCSuccess else {
            throw NishiCryptoError.commonCryptoFailure(status)
        }
        return Data(outBytes.prefix(numBytes)).base64EncodedString()
    }

    internal static func aesDecrypt(base64: String, key: [UInt8], iv: [UInt8]) throws -> String {
        guard key.count == kCCKeySizeAES128,
              iv.count == kCCBlockSizeAES128,
              let input = Data(base64Encoded: base64.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw NishiCryptoError.invalidKeyOrInput
        }
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytes: size_t = 0
        let status = input.withUnsafeBytes { ptr in
            CCCrypt(
                CCOperation(kCCDecrypt),
                CCAlgorithm(kCCAlgorithmAES),
                CCOptions(kCCOptionPKCS7Padding),
                key,
                key.count,
                iv,
                ptr.baseAddress,
                input.count,
                &outBytes,
                outLen,
                &numBytes
            )
        }
        guard status == kCCSuccess else {
            throw NishiCryptoError.commonCryptoFailure(status)
        }
        guard let result = String(data: Data(outBytes.prefix(numBytes)), encoding: .utf8) else {
            throw NishiCryptoError.invalidKeyOrInput
        }
        return result
    }

    internal static func rsaEncryptB64(_ plain: String) throws -> String {
        let modBytes = hexToBytes(rsaModulusHex)
        let expBytes = Data([0x01, 0x00, 0x01]) // 65537
        return try AcademicRSA.encrypt(
            password: plain,
            modulusBase64: Data(modBytes).base64EncodedString(),
            exponentBase64: expBytes.base64EncodedString()
        )
    }

    private static func randomKeyIv() -> ([UInt8], [UInt8]) {
        func rand16() -> [UInt8] {
            (0..<16).map { _ in charset.randomElement() ?? UInt8(ascii: "A") }
        }
        return (rand16(), rand16())
    }

    private static func hexToBytes(_ hex: String) -> [UInt8] {
        let clean = hex.hasPrefix("00") ? String(hex.dropFirst(2)) : hex
        let chars = Array(clean)
        var out: [UInt8] = []
        out.reserveCapacity(chars.count / 2)
        var i = 0
        while i + 1 < chars.count {
            let pair = String([chars[i], chars[i + 1]])
            if let byte = UInt8(pair, radix: 16) {
                out.append(byte)
            }
            i += 2
        }
        return out
    }
}
