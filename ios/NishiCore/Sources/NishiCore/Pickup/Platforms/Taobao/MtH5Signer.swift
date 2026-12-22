import CryptoKit
import Foundation

/// MTOP H5 签名器（与 Android MtH5Signer 1:1 对齐）。
/// 公式：`sign = MD5(token + "&" + t + "&" + appKey + "&" + data)` → 32 位小写 hex。
public enum MtH5Signer {
    /// H5 网关公共 appKey（固定值）
    public static let appKey = "12574478"

    /// MD5 → 32 位小写 hex
    public static func md5Hex(_ input: String) -> String {
        let digest = Insecure.MD5.hash(data: Data(input.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    /// H5 签名（字段拼接顺序固定为 token & t & appKey & data）
    public static func sign(token: String, t: String, appKey: String = MtH5Signer.appKey, data: String) -> String {
        md5Hex("\(token)&\(t)&\(appKey)&\(data)")
    }

    /// 从 `_m_h5_tk` cookie 值取签名 token（下划线前段；空/缺失返回空串，走两段式刷新）
    public static func extractToken(_ mh5TkCookieValue: String?) -> String {
        guard let value = mh5TkCookieValue, !value.isEmpty else { return "" }
        if let idx = value.firstIndex(of: "_") {
            return String(value[..<idx])
        }
        return value
    }
}
