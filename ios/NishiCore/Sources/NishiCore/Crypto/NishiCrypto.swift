import CommonCrypto
import CryptoKit
import Foundation
import Security

public enum NishiCryptoError: Error, Sendable {
    case invalidKeyOrInput
    case commonCryptoFailure(Int32)
    case rsaKeyCreationFailed
    case rsaEncryptionFailed
}

// MARK: - Xuexitong AES-128-CBC

public enum XuexitongCrypto {
    private static let keyBytes = Array("u2oh6Vu^HWe4_AES".utf8)

    public static func encrypt(_ text: String) throws -> String {
        let input = Array(text.utf8)
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytesEncrypted: size_t = 0

        let status = CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmAES),
            CCOptions(kCCOptionPKCS7Padding),
            keyBytes,
            keyBytes.count,
            keyBytes,
            input,
            input.count,
            &outBytes,
            outLen,
            &numBytesEncrypted
        )
        guard status == kCCSuccess else {
            throw NishiCryptoError.commonCryptoFailure(status)
        }
        return Data(outBytes.prefix(numBytesEncrypted)).base64EncodedString()
    }
}

// MARK: - Electricity (Wanxiao) AES-128-ECB

public enum ElectricityCrypto {
    private static let alphabet = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")

    public static func requestKey(timestamp: String, randomStr: String) -> String {
        var n = 0
        for ch in timestamp {
            if let digit = ch.wholeNumberValue {
                n = (10 * n + digit) % 8
            }
        }
        let prefix = (n % 2 == 1) ? String(timestamp.prefix(6)) : String(timestamp.suffix(6))
        return String((prefix + randomStr).prefix(16))
    }

    public static func randomString(length: Int) -> String {
        String((0..<length).map { _ in alphabet.randomElement() ?? "0" })
    }

    public static func encrypt(_ value: String, key: String) throws -> String {
        let keyData = Array(key.utf8)
        let input = Array(value.utf8)
        guard keyData.count == kCCKeySizeAES128 else { throw NishiCryptoError.invalidKeyOrInput }
        let outLen = input.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: outLen)
        var numBytes: size_t = 0
        let status = CCCrypt(
            CCOperation(kCCEncrypt),
            CCAlgorithm(kCCAlgorithmAES),
            CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
            keyData,
            keyData.count,
            nil,
            input,
            input.count,
            &outBytes,
            outLen,
            &numBytes
        )
        guard status == kCCSuccess else { throw NishiCryptoError.commonCryptoFailure(status) }
        return Data(outBytes.prefix(numBytes)).base64EncodedString()
    }

    public static func decrypt(_ base64Value: String, key: String) throws -> String {
        let keyData = Array(key.utf8)
        guard keyData.count == kCCKeySizeAES128,
              let input = Data(base64Encoded: base64Value) else {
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
                keyData,
                keyData.count,
                nil,
                ptr.baseAddress,
                input.count,
                &outBytes,
                outLen,
                &numBytes
            )
        }
        guard status == kCCSuccess else { throw NishiCryptoError.commonCryptoFailure(status) }
        guard let result = String(data: Data(outBytes.prefix(numBytes)), encoding: .utf8) else {
            throw NishiCryptoError.invalidKeyOrInput
        }
        return result
    }
}

// MARK: - Water (ilife798) MD5 Login Sign

public enum WaterCrypto {
    private static let signSalt = "AbCdEfGhIjKlMnOpQrStUvWxYz12345"

    public static func loginSign(phone: String, code: String) -> String {
        let raw = "authCode=\(code)&un=\(phone)\(signSalt)"
        let digest = Insecure.MD5.hash(data: Data(raw.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}

// MARK: - Wash (Qiekj) SHA-256 Request Sign

public enum WashCrypto {
    public static let appSecret = "nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o="
    public static let channel = "android_app"
    public static let version = "1.60.3"

    public static func signature(path: String, token: String, timestamp: String) -> String {
        let raw = "appSecret=\(appSecret)&channel=\(channel)&timestamp=\(timestamp)&token=\(token)&version=\(version)&\(path)"
        let digest = SHA256.hash(data: Data(raw.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}

// MARK: - Academic (Zhengfang) RSA/ECB/PKCS1Padding

public enum AcademicRSA {
    public static func encrypt(password: String, modulusBase64: String, exponentBase64: String) throws -> String {
        guard let modData = Data(base64Encoded: modulusBase64),
              let expData = Data(base64Encoded: exponentBase64),
              !modData.isEmpty,
              !expData.isEmpty else {
            throw NishiCryptoError.invalidKeyOrInput
        }

        let derKey = derEncodeRSAPublicKey(modulus: modData, exponent: expData)
        let keySizeBits = modData.drop(while: { $0 == 0 }).count * 8
        let attributes: [CFString: Any] = [
            kSecAttrKeyType: kSecAttrKeyTypeRSA,
            kSecAttrKeyClass: kSecAttrKeyClassPublic,
            kSecAttrKeySizeInBits: max(keySizeBits, 512),
        ]

        var error: Unmanaged<CFError>?
        guard let secKey = SecKeyCreateWithData(derKey as CFData, attributes as CFDictionary, &error) else {
            throw NishiCryptoError.rsaKeyCreationFailed
        }

        let plain = Data(password.utf8)
        guard let cipher = SecKeyCreateEncryptedData(secKey, .rsaEncryptionPKCS1, plain as CFData, &error) as Data? else {
            throw NishiCryptoError.rsaEncryptionFailed
        }
        return cipher.base64EncodedString()
    }

    public static func derEncodeRSAPublicKey(modulus: Data, exponent: Data) -> Data {
        let modBytes = derInteger(modulus)
        let expBytes = derInteger(exponent)
        var body = Data()
        body.append(modBytes)
        body.append(expBytes)
        return derSequence(body)
    }

    private static func derInteger(_ unsignedBigEndian: Data) -> Data {
        var trimmed = Data(unsignedBigEndian.drop(while: { $0 == 0 }))
        if trimmed.isEmpty { trimmed = Data([0]) }
        if (trimmed[0] & 0x80) != 0 {
            trimmed.insert(0x00, at: 0)
        }
        var out = Data([0x02])
        out.append(derLength(trimmed.count))
        out.append(trimmed)
        return out
    }

    private static func derSequence(_ content: Data) -> Data {
        var out = Data([0x30])
        out.append(derLength(content.count))
        out.append(content)
        return out
    }

    private static func derLength(_ length: Int) -> Data {
        if length < 0x80 {
            return Data([UInt8(length)])
        }
        var len = length
        var bytes: [UInt8] = []
        while len > 0 {
            bytes.insert(UInt8(len & 0xFF), at: 0)
            len >>= 8
        }
        return Data([UInt8(0x80 | bytes.count)] + bytes)
    }
}
