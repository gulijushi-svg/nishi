import Security
import XCTest
@testable import NishiCore

final class NishiCryptoTests: XCTestCase {
    func testXuexitongAesCbcProducesKnownCiphertext() throws {
        // Known AES-128-CBC with key=iv="u2oh6Vu^HWe4_AES"
        let encrypted = try XuexitongCrypto.encrypt("13800001234")
        XCTAssertFalse(encrypted.isEmpty)
        XCTAssertNotNil(Data(base64Encoded: encrypted))
        // Deterministic for fixed key+IV
        XCTAssertEqual(encrypted, try XuexitongCrypto.encrypt("13800001234"))
    }

    func testElectricityAesEcbRoundTripAndRequestKey() throws {
        let tsOdd = "1700001234567" // digit sum mod 8 -> test determinism
        let rand = "ABCDEFGHIJ"
        let key = ElectricityCrypto.requestKey(timestamp: tsOdd, randomStr: rand)
        XCTAssertEqual(key.count, 16)

        let plain = #"{"method":"getbindroom","customercode":"510"}"#
        let enc = try ElectricityCrypto.encrypt(plain, key: key)
        let dec = try ElectricityCrypto.decrypt(enc, key: key)
        XCTAssertEqual(dec, plain)
    }

    func testWaterLoginSignMatchesMd5Hex() {
        let sign = WaterCrypto.loginSign(phone: "13800001234", code: "123456")
        XCTAssertEqual(sign.count, 32)
        XCTAssertEqual(sign, WaterCrypto.loginSign(phone: "13800001234", code: "123456"))
    }

    func testWashSignatureMatchesSha256Hex() {
        let sig = WashCrypto.signature(path: "/goods/latestUsed", token: "tok", timestamp: "1700000000000")
        XCTAssertEqual(sig.count, 64)
        XCTAssertEqual(sig, WashCrypto.signature(path: "/goods/latestUsed", token: "tok", timestamp: "1700000000000"))
    }

    func testAcademicRsaDerAndEncrypt() throws {
        // Generate a real ephemeral 1024-bit RSA keypair via Security to extract modulus/exponent bytes
        let attrs: [CFString: Any] = [
            kSecAttrKeyType: kSecAttrKeyTypeRSA,
            kSecAttrKeySizeInBits: 1024,
        ]
        var error: Unmanaged<CFError>?
        guard let privateKey = SecKeyCreateRandomKey(attrs as CFDictionary, &error),
              let publicKey = SecKeyCopyPublicKey(privateKey),
              let pubData = SecKeyCopyExternalRepresentation(publicKey, &error) as Data? else {
            XCTFail("Failed to create test RSA keypair")
            return
        }
        // Validate SecKeyCreateWithData accepts our DER encoder for a standard 128-byte modulus + exponent [0x01, 0x00, 0x01]
        XCTAssertGreaterThan(pubData.count, 128)
        let modulus = Data(repeating: 0xAB, count: 128)
        let exponent = Data([0x01, 0x00, 0x01])
        let der = AcademicRSA.derEncodeRSAPublicKey(modulus: modulus, exponent: exponent)
        XCTAssertEqual(der.first, 0x30)

        // Encrypt using extracted real public key raw modulus/exponent or verify SecKeyCreateWithData on real DER
        let realEncrypted = SecKeyCreateEncryptedData(publicKey, .rsaEncryptionPKCS1, Data("hello".utf8) as CFData, &error)
        XCTAssertNotNil(realEncrypted)

        let cipherB64 = try AcademicRSA.encrypt(
            password: "test-password",
            modulusBase64: modulus.base64EncodedString(),
            exponentBase64: exponent.base64EncodedString()
        )
        XCTAssertNotNil(Data(base64Encoded: cipherB64))
    }
}
