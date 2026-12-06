import Foundation
import Security

public protocol KeychainStoring: Sendable {
    func saveString(_ value: String, forKey key: String) throws
    func loadString(forKey key: String) -> String?
    func delete(forKey key: String)
}

public enum KeychainKey {
    public static let xuexitongPhone = "xuexitong.phone"
    public static let xuexitongPassword = "xuexitong.password"
    public static let xuexitongCookies = "xuexitong.cookies"
    public static let academicAccount = "academic.account"
    public static let academicCookies = "academic.cookies"
    public static let waterToken = "water.token"
    public static let waterPhone = "water.phone"
    public static let washToken = "wash.token"
    public static let washPhone = "wash.phone"
    public static let electricityAccount = "electricity.account"
}

public final class KeychainStore: KeychainStoring, @unchecked Sendable {
    private let service: String

    public init(service: String = "com.fengkao.timetable.ios") {
        self.service = service
    }

    public func saveString(_ value: String, forKey key: String) throws {
        let data = Data(value.utf8)
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key,
        ]
        SecItemDelete(query as CFDictionary)
        var addQuery = query
        addQuery[kSecValueData] = data
        addQuery[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(addQuery as CFDictionary, nil)
        if status != errSecSuccess {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
    }

    public func loadString(forKey key: String) -> String? {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key,
            kSecReturnData: true,
            kSecMatchLimit: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public func delete(forKey key: String) {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key,
        ]
        SecItemDelete(query as CFDictionary)
    }
}

public final class InMemoryKeychainStore: KeychainStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var storage: [String: String] = [:]

    public init() {}

    public func saveString(_ value: String, forKey key: String) throws {
        lock.lock()
        defer { lock.unlock() }
        storage[key] = value
    }

    public func loadString(forKey key: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return storage[key]
    }

    public func delete(forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        storage.removeValue(forKey: key)
    }
}
