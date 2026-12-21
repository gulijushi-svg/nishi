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
    public static let pocketRecord = "pocket.record"
}

public final class KeychainStore: KeychainStoring, @unchecked Sendable {
    struct Operations {
        var update: (CFDictionary, CFDictionary) -> OSStatus = SecItemUpdate
        var add: (CFDictionary) -> OSStatus = { SecItemAdd($0, nil) }
        var delete: (CFDictionary) -> OSStatus = SecItemDelete
    }

    private let service: String
    private let operations: Operations

    public convenience init(service: String = "com.fengkao.timetable.ios") {
        self.init(service: service, operations: Operations())
    }

    init(service: String, operations: Operations) {
        self.service = service
        self.operations = operations
    }

    public func saveString(_ value: String, forKey key: String) throws {
        let data = Data(value.utf8)
        let query = itemQuery(forKey: key)
        let update = [kSecValueData: data] as CFDictionary
        var status = operations.update(query as CFDictionary, update)
        if status == errSecItemNotFound {
            var addQuery = query
            addQuery[kSecValueData] = data
            addQuery[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = operations.add(addQuery as CFDictionary)
            if status == errSecDuplicateItem {
                // A concurrent writer may have created the item after our update.
                status = operations.update(query as CFDictionary, update)
            }
        }
        if status != errSecSuccess {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
    }

    public func loadString(forKey key: String) -> String? {
        try? readString(forKey: key)
    }

    public func readString(forKey key: String) throws -> String? {
        var query = itemQuery(forKey: key)
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data,
              let value = String(data: data, encoding: .utf8) else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
        return value
    }

    public func delete(forKey key: String) {
        try? deleteString(forKey: key)
    }

    /// Reports Security errors. Deleting a missing item is idempotent.
    public func deleteString(forKey key: String) throws {
        let status = operations.delete(itemQuery(forKey: key) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
        }
    }

    private func itemQuery(forKey key: String) -> [CFString: Any] {
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key,
        ]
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
