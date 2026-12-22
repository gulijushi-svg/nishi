import Foundation

/// 落盘凭据记录（与 Android SavedCredential 1:1 对齐）
public struct SavedPickupCredential: Codable, Sendable, Equatable {
    public let platform: String
    public let token: String
    public let extra: [String: String]
    public let capturedAt: Int64

    public init(
        platform: String,
        token: String,
        extra: [String: String],
        capturedAt: Int64
    ) {
        self.platform = platform
        self.token = token
        self.extra = extra
        self.capturedAt = capturedAt
    }

    public func updating(
        token: String? = nil,
        extra: [String: String]? = nil,
        capturedAt: Int64? = nil
    ) -> SavedPickupCredential {
        SavedPickupCredential(
            platform: platform,
            token: token ?? self.token,
            extra: extra ?? self.extra,
            capturedAt: capturedAt ?? self.capturedAt
        )
    }
}

/// 凭据安全存储契约（与 Android PickupCredentialStore 接口对齐）
public protocol PickupCredentialStoring: Sendable {
    func save(_ cred: SavedPickupCredential) throws
    func load(platform: String) -> SavedPickupCredential?
    func clear(platform: String)
    func consumeStorageWarning() -> String?
}

public extension PickupCredentialStoring {
    func consumeStorageWarning() -> String? { nil }
}

/// 凭据存储错误
public enum PickupCredentialStoreError: Error, LocalizedError, Sendable {
    case saveFailed(String)

    public var errorDescription: String? {
        switch self {
        case .saveFailed(let message):
            return message
        }
    }
}

/// 基于 NishiCore `KeychainStoring` 的快递平台凭据加密存储。
/// - 每个平台独立 Keychain 条目（`pickup.credential.<PLATFORM>`），互不污染；
/// - 写入失败时删除该平台损坏项并重试一次，仍失败抛出明确错误；
/// - 读取到损坏/无法解码的数据时自动清理损坏项并记录一次性存储恢复告警。
public final class PickupCredentialStore: PickupCredentialStoring, @unchecked Sendable {
    public static let storageInvalidatedMessage = "本机密钥变更，已保存的快递登录已失效，请重新登录"
    public static let defaultKeyPrefix = "pickup.credential."

    private struct StoredPayload: Codable {
        let token: String
        let extra: [String: String]?
        let capturedAt: Int64
    }

    private let keychain: any KeychainStoring
    private let keyPrefix: String
    private let lock = NSLock()
    private var storageWarning: String?

    public init(
        keychain: any KeychainStoring = KeychainStore(),
        keyPrefix: String = PickupCredentialStore.defaultKeyPrefix
    ) {
        self.keychain = keychain
        self.keyPrefix = keyPrefix
    }

    public func keychainKey(for platform: String) -> String {
        "\(keyPrefix)\(platform)"
    }

    public func save(_ cred: SavedPickupCredential) throws {
        lock.lock()
        defer { lock.unlock() }

        let payload = StoredPayload(token: cred.token, extra: cred.extra, capturedAt: cred.capturedAt)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(payload),
              let raw = String(data: data, encoding: .utf8) else {
            throw PickupCredentialStoreError.saveFailed("保存快递凭据失败")
        }

        let key = keychainKey(for: cred.platform)
        do {
            try keychain.saveString(raw, forKey: key)
        } catch {
            // 仅恢复当前平台条目，保留其他平台已保存凭据
            keychain.delete(forKey: key)
            do {
                try keychain.saveString(raw, forKey: key)
            } catch {
                throw PickupCredentialStoreError.saveFailed("保存快递凭据失败")
            }
        }
        storageWarning = nil
    }

    public func load(platform: String) -> SavedPickupCredential? {
        lock.lock()
        defer { lock.unlock() }

        let key = keychainKey(for: platform)
        guard let raw = keychain.loadString(forKey: key) else {
            return nil
        }
        guard let data = raw.data(using: .utf8),
              let decoded = try? JSONDecoder().decode(StoredPayload.self, from: data) else {
            storageWarning = Self.storageInvalidatedMessage
            keychain.delete(forKey: key)
            return nil
        }
        return SavedPickupCredential(
            platform: platform,
            token: decoded.token,
            extra: decoded.extra ?? [:],
            capturedAt: decoded.capturedAt
        )
    }

    public func clear(platform: String) {
        lock.lock()
        defer { lock.unlock() }
        keychain.delete(forKey: keychainKey(for: platform))
    }

    public func consumeStorageWarning() -> String? {
        lock.lock()
        defer { lock.unlock() }
        let warning = storageWarning
        storageWarning = nil
        return warning
    }
}
