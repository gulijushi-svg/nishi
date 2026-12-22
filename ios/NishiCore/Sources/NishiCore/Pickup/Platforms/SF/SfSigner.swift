import CryptoKit
import Foundation

/// 驿收发网关签名器（与 Android SfSigner 1:1 对齐）。
public enum SfSigner {
    private static let secretKey = "VMnINXNTHW9ij3Il"

    public static let headerAuth = "YJY-Auth"
    public static let headerSignType = "X-Ca-Sign-Type"
    public static let headerNonce = "X-Ca-Nonce"
    public static let headerTimestamp = "X-Ca-Timestamp"
    public static let headerSignature = "X-Ca-Signature"

    /// MD5 小写十六进制（32 位）
    public static func md5Hex(_ input: String) -> String {
        let digest = Insecure.MD5.hash(data: Data(input.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    /// 生成带签名的请求头。
    /// - Parameters:
    ///   - method: HTTP 方法（GET/POST，统一转大写）
    ///   - token: YJY-Auth JWT；登录接口传空串
    ///   - body: 请求体原文（实际发送的 JSON 串）；GET 传 nil
    ///   - query: GET query 参数（平铺参与签名）
    ///   - nonce: 可选固定 nonce（缺省生成小写 UUID v4）
    ///   - timestampMs: 可选固定毫秒时间戳（缺省取当前时间）
    public static func signedHeaders(
        method: String,
        token: String,
        body: String?,
        query: [String: String] = [:],
        nonce: String? = nil,
        timestampMs: Int64? = nil
    ) -> [String: String] {
        let resolvedNonce = nonce ?? UUID().uuidString.lowercased()
        let resolvedTs = timestampMs ?? PickupClock.nowMs()

        var fields: [String: String] = [
            "METHOD": method.uppercased(),
            "X-Ca-Sign-Type": "MD5",
            "X-Ca-Nonce": resolvedNonce,
            "X-Ca-Timestamp": String(resolvedTs),
            "YJY-Auth": token,
        ]
        for (k, v) in query {
            fields[k] = v
        }
        if let body, !body.isEmpty {
            fields["BODY"] = md5Hex(body)
        }

        var toSign = ""
        for key in fields.keys.sorted() {
            if let value = fields[key], !value.isEmpty {
                toSign.append(key)
                toSign.append("=")
                toSign.append(value)
                toSign.append("&")
            }
        }
        toSign.append("key=")
        toSign.append(secretKey)

        let signature = md5Hex(toSign)
        return [
            headerSignType: "MD5",
            headerNonce: resolvedNonce,
            headerTimestamp: String(resolvedTs),
            headerSignature: signature,
            headerAuth: token,
        ]
    }
}
