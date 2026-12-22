import Foundation

/// 平台账号的跟踪记录、已取标记、本机粘贴取件码与本地缓存存储契约（与 Android ExpressLocalStore 对齐）。
public protocol ExpressLocalStoring: Sendable {
    func read(key: String) -> Set<String>
    func write(key: String, values: Set<String>)
    func messages() -> [SmsPickup]
    func pickedIds() -> Set<String>
    @discardableResult
    func add(_ item: SmsPickup) -> Bool
    func markPicked(id: String)
    func delete(id: String)
    func loadCachedPackages() -> [ExpressItem]
    func saveCachedPackages(_ items: [ExpressItem])
    func clearCachedPackages()
}

/// 文件持久化实现：将键值集合、手动/粘贴取件码、已取出状态、删除防恢复标记及包裹本地缓存保存到独立 JSON 文件。
/// 可注入 `baseDirectory` 与 `now` 时钟用于单元测试。
public final class ExpressLocalStore: ExpressLocalStoring, @unchecked Sendable {
    private struct PersistedState: Codable {
        var sets: [String: [String]] = [:]
        var encodedItems: String?
        var pickedIds: [String] = []
        var deletedMarkers: [String] = []
    }

    private let baseDirectory: URL
    private let stateURL: URL
    private let cacheURL: URL
    private let now: @Sendable () -> Int64
    private let encryptItems: (@Sendable (String) throws -> String)?
    private let decryptItems: (@Sendable (String) throws -> String)?
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<Void>.Continuation] = [:]

    private let encoder: JSONEncoder = {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return enc
    }()
    private let decoder = JSONDecoder()

    public init(
        baseDirectory: URL? = nil,
        now: @escaping @Sendable () -> Int64 = PickupClock.nowMs,
        encryptItems: (@Sendable (String) throws -> String)? = nil,
        decryptItems: (@Sendable (String) throws -> String)? = nil
    ) {
        let directory: URL
        if let baseDirectory {
            directory = baseDirectory
        } else {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? FileManager.default.temporaryDirectory
            directory = appSupport.appendingPathComponent("Nishi/Pickup", isDirectory: true)
        }
        self.baseDirectory = directory
        self.stateURL = directory.appendingPathComponent("express_local_store.json")
        self.cacheURL = directory.appendingPathComponent("express_packages_cache.json")
        self.now = now
        self.encryptItems = encryptItems
        self.decryptItems = decryptItems
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    /// 订阅本地粘贴取件码变更（对应 Android `SmsCodeExtractor.updates`）
    public func updatesStream() -> AsyncStream<Void> {
        let id = UUID()
        return AsyncStream { continuation in
            lock.lock()
            continuations[id] = continuation
            lock.unlock()
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                self.lock.lock()
                self.continuations.removeValue(forKey: id)
                self.lock.unlock()
            }
        }
    }

    public func read(key: String) -> Set<String> {
        lock.lock()
        defer { lock.unlock() }
        return Set(loadStateLocked().sets[key] ?? [])
    }

    public func write(key: String, values: Set<String>) {
        lock.lock()
        defer { lock.unlock() }
        var state = loadStateLocked()
        if values.isEmpty {
            state.sets.removeValue(forKey: key)
        } else {
            state.sets[key] = values.sorted()
        }
        saveStateLocked(state)
    }

    public func messages() -> [SmsPickup] {
        lock.lock()
        defer { lock.unlock() }
        var state = loadStateLocked()
        let (decoded, needsRewrite) = decodeRawLocked(state.encodedItems)
        let parsed = SmsCodeExtractor.parseItems(decoded)
        let currentNow = now()
        let deleted = recentDeletesLocked(state.deletedMarkers, now: currentNow)
        let retained = SmsCodeExtractor.retained(items: parsed, now: currentNow, deleted: deleted)
        let serialized = SmsCodeExtractor.serialize(retained)
        if needsRewrite || (decoded ?? "") != serialized || Set(state.deletedMarkers) != deleted {
            saveItemsLocked(&state, items: retained, deleted: deleted)
        }
        return retained
    }

    public func pickedIds() -> Set<String> {
        lock.lock()
        defer { lock.unlock() }
        let state = loadStateLocked()
        return Set(state.pickedIds.map(SmsCodeExtractor.normalizedId))
    }

    /// 仅在用户主动粘贴并确认后恢复对应记录，自动合并遵守删除标记。
    @discardableResult
    public func add(_ item: SmsPickup) -> Bool {
        merge(found: [item], restore: item) > 0
    }

    @discardableResult
    public func mergeSingle(_ item: SmsPickup) -> Bool {
        merge(found: [item], restore: nil) > 0
    }

    public func markPicked(id: String) {
        lock.lock()
        defer { lock.unlock() }
        var state = loadStateLocked()
        var ids = Set(state.pickedIds.map(SmsCodeExtractor.normalizedId))
        ids.insert(SmsCodeExtractor.normalizedId(id))
        state.pickedIds = ids.sorted()
        saveStateLocked(state)
    }

    public func delete(id: String) {
        lock.lock()
        let changed: Bool
        do {
            defer { lock.unlock() }
            var state = loadStateLocked()
            let (decoded, _) = decodeRawLocked(state.encodedItems)
            let all = SmsCodeExtractor.parseItems(decoded)
            let targetId = SmsCodeExtractor.normalizedId(id)
            guard let target = all.first(where: { SmsCodeExtractor.normalizedId($0.id) == targetId }) else {
                return
            }
            var deleted = recentDeletesLocked(state.deletedMarkers, now: now())
            deleted.insert(SmsCodeExtractor.deletedKey(for: target))
            let remaining = all.filter { SmsCodeExtractor.normalizedId($0.id) != targetId }
            saveItemsLocked(&state, items: remaining, deleted: deleted)
            changed = true
        }
        if changed { notifyUpdates() }
    }

    public func loadCachedPackages() -> [ExpressItem] {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? Data(contentsOf: cacheURL),
              let items = try? decoder.decode([ExpressItem].self, from: data) else {
            return []
        }
        return items
    }

    public func saveCachedPackages(_ items: [ExpressItem]) {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? encoder.encode(items) else { return }
        try? data.write(to: cacheURL, options: .atomic)
    }

    public func clearCachedPackages() {
        lock.lock()
        defer { lock.unlock() }
        try? FileManager.default.removeItem(at: cacheURL)
    }

    // MARK: - Internal helpers

    @discardableResult
    private func merge(found: [SmsPickup], restore: SmsPickup?) -> Int {
        lock.lock()
        let addedCount: Int
        let changed: Bool
        do {
            defer { lock.unlock() }
            var state = loadStateLocked()
            let (decoded, _) = decodeRawLocked(state.encodedItems)
            let existing = SmsCodeExtractor.parseItems(decoded)
            let currentNow = now()
            let deleted = recentDeletesLocked(state.deletedMarkers, now: currentNow)
            let cutoff = currentNow &- SmsCodeExtractor.retentionMs
            let keepDeleted: Set<String>
            if let restore, restore.receivedAt >= cutoff && restore.receivedAt <= currentNow {
                keepDeleted = SmsCodeExtractor.afterExplicitAdd(deleted: deleted, item: restore)
            } else {
                keepDeleted = deleted
            }
            let merged = SmsCodeExtractor.retained(items: existing + found, now: currentNow, deleted: keepDeleted)
            let previousIds = Set(existing.map { SmsCodeExtractor.normalizedId($0.id) })
            saveItemsLocked(&state, items: merged, deleted: keepDeleted)
            addedCount = merged.filter { !previousIds.contains($0.id) }.count
            changed = merged != existing
        }
        if changed { notifyUpdates() }
        return addedCount
    }

    private func notifyUpdates() {
        lock.lock()
        let active = Array(continuations.values)
        lock.unlock()
        for continuation in active {
            continuation.yield(())
        }
    }

    private func loadStateLocked() -> PersistedState {
        guard let data = try? Data(contentsOf: stateURL),
              let decoded = try? decoder.decode(PersistedState.self, from: data) else {
            return PersistedState()
        }
        return decoded
    }

    private func saveStateLocked(_ state: PersistedState) {
        guard let data = try? encoder.encode(state) else { return }
        try? data.write(to: stateURL, options: .atomic)
    }

    private func recentDeletesLocked(_ markers: [String], now: Int64) -> Set<String> {
        let cutoff = now &- SmsCodeExtractor.retentionMs
        return Set(markers.filter { marker in
            let tsString = marker.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
            return (Int64(tsString) ?? 0) >= cutoff
        })
    }

    private func decodeRawLocked(_ stored: String?) -> (raw: String?, needsRewrite: Bool) {
        guard let stored else { return (nil, false) }
        if let decryptItems {
            return SmsCodeExtractor.decodeStoredItems(stored, decrypt: decryptItems)
        }
        if stored.hasPrefix(SmsCodeExtractor.encPrefix) {
            return (nil, true)
        }
        return (stored, false)
    }

    private func saveItemsLocked(_ state: inout PersistedState, items: [SmsPickup], deleted: Set<String>) {
        let validIds = Set(items.map(\.id))
        let picked = Set(state.pickedIds.map(SmsCodeExtractor.normalizedId)).intersection(validIds)
        state.pickedIds = picked.sorted()
        state.deletedMarkers = deleted.sorted()
        if items.isEmpty {
            state.encodedItems = nil
        } else {
            let serialized = SmsCodeExtractor.serialize(items)
            if let encryptItems {
                state.encodedItems = SmsCodeExtractor.encodeStoredItems(serialized, encrypt: encryptItems)
            } else {
                state.encodedItems = serialized
            }
        }
        saveStateLocked(state)
    }
}

/// 纯内存实现，便于单元测试与 SwiftUI Preview 使用。
public final class InMemoryExpressLocalStore: ExpressLocalStoring, @unchecked Sendable {
    private let lock = NSLock()
    private let now: @Sendable () -> Int64
    private var sets: [String: Set<String>] = [:]
    private var items: [SmsPickup] = []
    private var picked: Set<String> = []
    private var deletedMarkers: Set<String> = []
    private var cachedPackages: [ExpressItem] = []

    public init(now: @escaping @Sendable () -> Int64 = PickupClock.nowMs) {
        self.now = now
    }

    public func read(key: String) -> Set<String> {
        lock.lock()
        defer { lock.unlock() }
        return sets[key] ?? []
    }

    public func write(key: String, values: Set<String>) {
        lock.lock()
        defer { lock.unlock() }
        if values.isEmpty {
            sets.removeValue(forKey: key)
        } else {
            sets[key] = values
        }
    }

    public func messages() -> [SmsPickup] {
        lock.lock()
        defer { lock.unlock() }
        let currentNow = now()
        pruneDeletesLocked(now: currentNow)
        items = SmsCodeExtractor.retained(items: items, now: currentNow, deleted: deletedMarkers)
        let validIds = Set(items.map(\.id))
        picked = Set(picked.map(SmsCodeExtractor.normalizedId)).intersection(validIds)
        return items
    }

    public func pickedIds() -> Set<String> {
        lock.lock()
        defer { lock.unlock() }
        return Set(picked.map(SmsCodeExtractor.normalizedId))
    }

    @discardableResult
    public func add(_ item: SmsPickup) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let currentNow = now()
        pruneDeletesLocked(now: currentNow)
        let cutoff = currentNow &- SmsCodeExtractor.retentionMs
        if item.receivedAt >= cutoff && item.receivedAt <= currentNow {
            deletedMarkers = SmsCodeExtractor.afterExplicitAdd(deleted: deletedMarkers, item: item)
        }
        let previousIds = Set(items.map { SmsCodeExtractor.normalizedId($0.id) })
        items = SmsCodeExtractor.retained(items: items + [item], now: currentNow, deleted: deletedMarkers)
        return items.contains { !previousIds.contains($0.id) }
    }

    public func markPicked(id: String) {
        lock.lock()
        defer { lock.unlock() }
        picked.insert(SmsCodeExtractor.normalizedId(id))
    }

    public func delete(id: String) {
        lock.lock()
        defer { lock.unlock() }
        let targetId = SmsCodeExtractor.normalizedId(id)
        guard let target = items.first(where: { SmsCodeExtractor.normalizedId($0.id) == targetId }) else {
            return
        }
        pruneDeletesLocked(now: now())
        deletedMarkers.insert(SmsCodeExtractor.deletedKey(for: target))
        items.removeAll { SmsCodeExtractor.normalizedId($0.id) == targetId }
        picked.remove(targetId)
    }

    public func loadCachedPackages() -> [ExpressItem] {
        lock.lock()
        defer { lock.unlock() }
        return cachedPackages
    }

    public func saveCachedPackages(_ items: [ExpressItem]) {
        lock.lock()
        defer { lock.unlock() }
        cachedPackages = items
    }

    public func clearCachedPackages() {
        lock.lock()
        defer { lock.unlock() }
        cachedPackages = []
    }

    private func pruneDeletesLocked(now: Int64) {
        let cutoff = now &- SmsCodeExtractor.retentionMs
        deletedMarkers = Set(deletedMarkers.filter { marker in
            let tsString = marker.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
            return (Int64(tsString) ?? 0) >= cutoff
        })
    }
}
