import Foundation

/// 会话仓库状态快照（用于 UI 响应式订阅）
public struct PickupSessionSnapshot: Sendable, Equatable {
    public let credentials: [PickupPlatform: PickupCredential]
    public let loginStates: [PickupPlatform: PlatformLoginState]
    public let revision: Int64

    public init(
        credentials: [PickupPlatform: PickupCredential],
        loginStates: [PickupPlatform: PlatformLoginState],
        revision: Int64
    ) {
        self.credentials = credentials
        self.loginStates = loginStates
        self.revision = revision
    }
}

/// 每次登录分配独立的 capturedAt。只有该次登录发出的请求可以回写，续期保留登录标识。
/// 1:1 移植自 Android `SessionRepository`。
public final class PickupSessionRepository: @unchecked Sendable {
    private let store: any PickupCredentialStoring
    private let now: @Sendable () -> Int64
    private let verifyIntervalMs: Int64
    private let verifyStepDelayMs: UInt64

    private let lock = NSLock()
    private var _credentials: [PickupPlatform: PickupCredential]
    private var _loginStates: [PickupPlatform: PlatformLoginState]
    private var _revision: Int64 = 0
    private var pendingStorageWarning: String?
    private var lastCapturedAt: Int64
    private var lastVerifyAt: Int64 = 0
    private var verificationTask: Task<Void, Never>?
    private var continuations: [UUID: AsyncStream<PickupSessionSnapshot>.Continuation] = [:]

    public init(
        store: any PickupCredentialStoring,
        now: @escaping @Sendable () -> Int64 = PickupClock.nowMs,
        verifyIntervalMs: Int64 = 600_000,
        verifyStepDelayMs: UInt64 = 200
    ) {
        self.store = store
        self.now = now
        self.verifyIntervalMs = verifyIntervalMs
        self.verifyStepDelayMs = verifyStepDelayMs

        var loadedCredentials: [PickupPlatform: PickupCredential] = [:]
        for platform in PickupPlatform.allCases {
            if let saved = store.load(platform: platform.rawValue) {
                let loaded = PickupCredential(
                    platform: platform,
                    token: saved.token,
                    extra: saved.extra,
                    capturedAt: saved.capturedAt
                )
                let current: PickupCredential
                if platform == .taobao && StationLease.current(loaded) == nil {
                    // No proof of ownership for a pre-upgrade profile: never adopt old cookies blindly.
                    let migrated = StationLease.bind(credential: loaded, previous: nil)
                    try? store.save(saved.updating(extra: migrated.extra))
                    current = migrated
                } else {
                    current = loaded
                }
                loadedCredentials[platform] = current
            }
        }
        self._credentials = loadedCredentials
        self.pendingStorageWarning = store.consumeStorageWarning()
        var initialStates: [PickupPlatform: PlatformLoginState] = [:]
        for platform in PickupPlatform.allCases {
            initialStates[platform] = PlatformLoginState(
                platform: platform,
                loggedIn: loadedCredentials[platform] != nil
            )
        }
        self._loginStates = initialStates
        self.lastCapturedAt = loadedCredentials.values.map(\.capturedAt).max() ?? 0
    }

    deinit {
        verificationTask?.cancel()
    }

    public var credentials: [PickupPlatform: PickupCredential] {
        lock.lock()
        defer { lock.unlock() }
        return _credentials
    }

    public var loginStates: [PickupPlatform: PlatformLoginState] {
        lock.lock()
        defer { lock.unlock() }
        return _loginStates
    }

    public var revision: Int64 {
        lock.lock()
        defer { lock.unlock() }
        return _revision
    }

    public var snapshot: PickupSessionSnapshot {
        lock.lock()
        defer { lock.unlock() }
        return PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
    }

    public func credential(for platform: PickupPlatform) -> PickupCredential? {
        lock.lock()
        defer { lock.unlock() }
        return _credentials[platform]
    }

    public func loginState(for platform: PickupPlatform) -> PlatformLoginState {
        lock.lock()
        defer { lock.unlock() }
        return _loginStates[platform] ?? PlatformLoginState(platform: platform, loggedIn: false)
    }

    /// 订阅会话与登录态变更（立即发送当前快照，后续每次变更广播新快照）。
    public func stateStream() -> AsyncStream<PickupSessionSnapshot> {
        let id = UUID()
        return AsyncStream { continuation in
            lock.lock()
            let current = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
            continuations[id] = continuation
            lock.unlock()
            continuation.yield(current)
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                self.lock.lock()
                self.continuations.removeValue(forKey: id)
                self.lock.unlock()
            }
        }
    }

    public func consumeStorageWarning() -> String? {
        lock.lock()
        defer { lock.unlock() }
        let warning = pendingStorageWarning
        pendingStorageWarning = nil
        return warning
    }

    public func isCurrent(_ cred: PickupCredential) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return _credentials[cred.platform]?.capturedAt == cred.capturedAt
    }

    /// 后台探活全部已登录平台（默认 10 分钟节流；`force: true` 立即复检）。
    @discardableResult
    public func verifyAll(
        adapters: [PickupPlatform: any PlatformAdapter],
        force: Bool = false
    ) -> Task<Void, Never>? {
        lock.lock()
        let currentNow = now()
        if !force && lastVerifyAt > 0 && currentNow >= lastVerifyAt && (currentNow - lastVerifyAt) < verifyIntervalMs {
            lock.unlock()
            return nil
        }
        lastVerifyAt = currentNow
        verificationTask?.cancel()
        let stepDelay = verifyStepDelayMs
        let task = Task { [weak self] in
            guard let self else { return }
            for platform in PickupPlatform.allCases {
                if Task.isCancelled { return }
                guard let adapter = adapters[platform] else { continue }
                let (cred, previous) = self.readPlatformPair(platform)
                guard let cred else { continue }
                let alive: Bool
                do {
                    alive = try await adapter.checkAlive(cred: cred)
                } catch is CancellationError {
                    return
                } catch PlatformError.needRelogin {
                    alive = false
                } catch {
                    // 网络或限流失败不能证明登录失效。
                    continue
                }
                if Task.isCancelled { return }
                self.markCheckedIfUnchanged(cred, previous: previous, alive: alive)
                if stepDelay > 0 {
                    try? await Task.sleep(nanoseconds: stepDelay * 1_000_000)
                }
            }
        }
        verificationTask = task
        lock.unlock()
        return task
    }

    public func cancelVerification() {
        lock.lock()
        verificationTask?.cancel()
        verificationTask = nil
        lock.unlock()
    }

    public func markChecked(_ cred: PickupCredential, alive: Bool) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        if _credentials[cred.platform]?.capturedAt == cred.capturedAt {
            let platform = cred.platform
            _loginStates[platform] = PlatformLoginState(
                platform: platform,
                loggedIn: alive,
                needRelogin: !alive,
                lastCheckAt: now()
            )
            _revision &+= 1
            snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    /// 立即标记认证失效并清除对应平台的存储凭据（仅当凭据仍为当前登录时生效）。
    public func expireAndClear(_ cred: PickupCredential) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        if _credentials[cred.platform]?.capturedAt == cred.capturedAt {
            let platform = cred.platform
            store.clear(platform: platform.rawValue)
            _credentials.removeValue(forKey: platform)
            _loginStates[platform] = PlatformLoginState(
                platform: platform,
                loggedIn: false,
                needRelogin: true,
                lastCheckAt: now()
            )
            lastVerifyAt = 0
            _revision &+= 1
            snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    public func upsert(_ cred: PickupCredential) throws {
        try upsertVerified(cred, candidate: nil)
    }

    public func upsertVerified(_ cred: PickupCredential, candidate: StationLease?) throws {
        let snap: PickupSessionSnapshot
        lock.lock()
        do {
            let bound = cred.platform == .taobao
                ? StationLease.bind(credential: cred, previous: _credentials[cred.platform], candidate: candidate)
                : cred
            let nextCapturedAt = max(cred.capturedAt, lastCapturedAt + 1)
            let current = bound.updating(capturedAt: nextCapturedAt)
            try saveLocked(current)
            lastCapturedAt = current.capturedAt
            _loginStates[cred.platform] = PlatformLoginState(platform: cred.platform, loggedIn: true)
            lastVerifyAt = 0
            _revision &+= 1
            snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
            lock.unlock()
        } catch {
            lock.unlock()
            throw error
        }
        broadcast(snap)
    }

    public func invalidateVerification(platform: PickupPlatform) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        verificationTask?.cancel()
        verificationTask = nil
        lastVerifyAt = 0
        if let previous = _loginStates[platform] {
            _loginStates[platform] = PlatformLoginState(
                platform: previous.platform,
                loggedIn: previous.loggedIn,
                needRelogin: previous.needRelogin,
                lastCheckAt: 0
            )
            _revision &+= 1
            snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    /// 同一会话的并发响应中，只有仍持有当前 Cookie 的请求可以续期。
    public func updateTokenQuietly(platform: PickupPlatform, expectedToken: String, newToken: String) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        if let current = _credentials[platform] {
            let clean = newToken.trimmingCharacters(in: .whitespacesAndNewlines)
            if expectedToken == current.token, !clean.isEmpty, clean != current.token {
                let updated = current.updating(token: clean)
                if (try? saveLocked(updated)) != nil {
                    _revision &+= 1
                    snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
                } else {
                    snap = nil
                }
            } else {
                snap = nil
            }
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    public func rememberSfSegment(_ cred: PickupCredential, segment: String) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        if cred.platform == .sf,
           segment.count == 10,
           let current = _credentials[.sf],
           current.capturedAt == cred.capturedAt,
           current.extra["staticSeg"] != segment {
            var nextExtra = current.extra
            nextExtra["staticSeg"] = segment
            let updated = current.updating(extra: nextExtra)
            if (try? saveLocked(updated)) != nil {
                _revision &+= 1
                snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
            } else {
                snap = nil
            }
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    public func clear(_ platform: PickupPlatform) {
        let snap: PickupSessionSnapshot
        lock.lock()
        store.clear(platform: platform.rawValue)
        _credentials.removeValue(forKey: platform)
        _loginStates[platform] = PlatformLoginState(platform: platform, loggedIn: false)
        lastVerifyAt = 0
        _revision &+= 1
        snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
        lock.unlock()
        broadcast(snap)
    }

    // MARK: - Private helpers

    private func saveLocked(_ cred: PickupCredential) throws {
        try store.save(
            SavedPickupCredential(
                platform: cred.platform.rawValue,
                token: cred.token,
                extra: cred.extra,
                capturedAt: cred.capturedAt
            )
        )
        _credentials[cred.platform] = cred
    }

    private func readPlatformPair(_ platform: PickupPlatform) -> (PickupCredential?, PlatformLoginState?) {
        lock.lock()
        defer { lock.unlock() }
        return (_credentials[platform], _loginStates[platform])
    }

    private func markCheckedIfUnchanged(_ cred: PickupCredential, previous: PlatformLoginState?, alive: Bool) {
        let snap: PickupSessionSnapshot?
        lock.lock()
        if _loginStates[cred.platform] == previous && _credentials[cred.platform]?.capturedAt == cred.capturedAt {
            let platform = cred.platform
            _loginStates[platform] = PlatformLoginState(
                platform: platform,
                loggedIn: alive,
                needRelogin: !alive,
                lastCheckAt: now()
            )
            _revision &+= 1
            snap = PickupSessionSnapshot(credentials: _credentials, loginStates: _loginStates, revision: _revision)
        } else {
            snap = nil
        }
        lock.unlock()
        if let snap { broadcast(snap) }
    }

    private func broadcast(_ snapshot: PickupSessionSnapshot) {
        lock.lock()
        let active = Array(continuations.values)
        lock.unlock()
        for continuation in active {
            continuation.yield(snapshot)
        }
    }
}
