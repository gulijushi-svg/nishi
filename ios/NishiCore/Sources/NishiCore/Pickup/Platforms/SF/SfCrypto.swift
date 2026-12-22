import CommonCrypto
import CryptoKit
import Foundation

/// 驿收发响应 AES-ECB-PKCS7 解密 & JWT payload 本地解码（与 Android SfCrypto 1:1 对齐）。
public enum SfCrypto {
    /// k/v 解密前缀（http.js 硬编码常量）
    private static let kPrefix = "iYsM5rKhgq2NNoMX"

    /// 解密 k/v 响应，返回明文 JSON 字符串（完整响应信封）。
    /// key = SHA1("iYsM5rKhgq2NNoMX" + k) 前 16 字节；v = Base64(AES-128-ECB-PKCS7 密文)。
    public static func decryptKv(k: String, v: String) throws -> String {
        let digest = Insecure.SHA1.hash(data: Data((kPrefix + k).utf8))
        let key = Array(digest.prefix(kCCKeySizeAES128))
        guard key.count == kCCKeySizeAES128,
              let input = Data(base64Encoded: v.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw NishiCryptoError.invalidKeyOrInput
        }
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytes: size_t = 0
        let status = input.withUnsafeBytes { ptr in
            CCCrypt(
                CCOperation(kCCDecrypt),
                CCAlgorithm(kCCAlgorithmAES),
                CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
                key,
                key.count,
                nil,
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

    /// 加密辅助（与 decryptKv 互逆，供单元测试构造加密信封）。
    public static func encryptKv(k: String, plainText: String) throws -> String {
        let digest = Insecure.SHA1.hash(data: Data((kPrefix + k).utf8))
        let key = Array(digest.prefix(kCCKeySizeAES128))
        let input = Array(plainText.utf8)
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytes: size_t = 0
        let status = CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmAES),
            CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
            key,
            key.count,
            nil,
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

    /// 解码 JWT payload（base64url → JSON 对象）；token 非 JWT 或格式异常返回 nil，不抛错。
    public static func parseJwtPayload(_ token: String) -> [String: PickupJSON]? {
        let segments = token.split(separator: ".", omittingEmptySubsequences: false)
        guard segments.count >= 2 else { return nil }
        var base64 = String(segments[1])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 {
            base64.append(String(repeating: "=", count: 4 - remainder))
        }
        guard let data = Data(base64Encoded: base64),
              let text = String(data: data, encoding: .utf8) else {
            return nil
        }
        return try? PickupJSON.parseObject(text)
    }

    /// 提取 JWT payload 中的 exp（Unix 秒），缺失或格式无效返回 nil。
    public static func parseJwtExp(_ token: String) -> Int64? {
        parseJwtPayload(token)?.optInt64("exp")
    }
}
