import Foundation

/// Domain identifier for NishiLang rollout routing and shadow parity counters.
public enum NishiDomain: String, CaseIterable, Sendable {
    case electricity
    case classroom
    case xuexitong
    case pickup
    case pocket
    case credit
}

/// Execution mode for a NishiLang rollout domain.
public enum NishiRolloutMode: String, Sendable {
    /// Execute only the legacy native Swift parser (instant rollback target).
    case nativeOnly
    /// Return the native Swift result unchanged while running NishiLang in shadow and recording payload-free counters.
    case shadow
    /// Execute the generated NishiLang parser as primary.
    case nishiPrimary
}

/// Strictly payload-free shadow parity counters (never stores raw inputs, student IDs, tokens, phones, or pickup codes).
public struct NishiShadowStats: Equatable, Sendable {
    public let invocations: Int
    public let matches: Int
    public let mismatches: Int
    public let shadowErrors: Int

    public init(
        invocations: Int = 0,
        matches: Int = 0,
        mismatches: Int = 0,
        shadowErrors: Int = 0
    ) {
        self.invocations = invocations
        self.matches = matches
        self.mismatches = mismatches
        self.shadowErrors = shadowErrors
    }
}

/// Thread-safe rollout coordinator controlling per-domain native/shadow/NishiLang execution and payload-free parity stats.
public final class NishiRollout: @unchecked Sendable {
    public static let shared = NishiRollout()

    private let lock = NSLock()
    private var modes: [NishiDomain: NishiRolloutMode]
    private var counters: [NishiDomain: NishiShadowStats]

    public init(defaultMode: NishiRolloutMode = .nishiPrimary) {
        var initialModes: [NishiDomain: NishiRolloutMode] = [:]
        var initialCounters: [NishiDomain: NishiShadowStats] = [:]
        for domain in NishiDomain.allCases {
            initialModes[domain] = defaultMode
            initialCounters[domain] = NishiShadowStats()
        }
        self.modes = initialModes
        self.counters = initialCounters
    }

    // MARK: - Instance API

    public func mode(for domain: NishiDomain) -> NishiRolloutMode {
        lock.lock()
        defer { lock.unlock() }
        return modes[domain] ?? .nishiPrimary
    }

    public func setMode(_ mode: NishiRolloutMode, for domain: NishiDomain) {
        lock.lock()
        modes[domain] = mode
        lock.unlock()
    }

    public func setAll(_ mode: NishiRolloutMode) {
        lock.lock()
        for domain in NishiDomain.allCases {
            modes[domain] = mode
        }
        lock.unlock()
    }

    public func stats(for domain: NishiDomain) -> NishiShadowStats {
        lock.lock()
        defer { lock.unlock() }
        return counters[domain] ?? NishiShadowStats()
    }

    public func resetStats() {
        lock.lock()
        for domain in NishiDomain.allCases {
            counters[domain] = NishiShadowStats()
        }
        lock.unlock()
    }

    /// Instant rollback: switches every domain to `.nativeOnly` and resets payload-free counters.
    public func resetAll() {
        lock.lock()
        for domain in NishiDomain.allCases {
            modes[domain] = .nativeOnly
            counters[domain] = NishiShadowStats()
        }
        lock.unlock()
    }

    public func execute<T>(
        _ domain: NishiDomain,
        native: () -> T,
        generated: () -> T,
        equivalent: (T, T) -> Bool
    ) -> T {
        switch mode(for: domain) {
        case .nativeOnly:
            return native()
        case .shadow:
            let nativeResult = native()
            let generatedResult = generated()
            record(domain, matched: equivalent(nativeResult, generatedResult), errored: false)
            return nativeResult
        case .nishiPrimary:
            return generated()
        }
    }

    public func execute<T: Equatable>(
        _ domain: NishiDomain,
        native: () -> T,
        generated: () -> T
    ) -> T {
        execute(domain, native: native, generated: generated, equivalent: ==)
    }

    public func executeThrowing<T>(
        _ domain: NishiDomain,
        native: () throws -> T,
        generated: () throws -> T,
        equivalent: (T, T) -> Bool
    ) throws -> T {
        switch mode(for: domain) {
        case .nativeOnly:
            return try native()
        case .shadow:
            let nativeResult = try native()
            do {
                let generatedResult = try generated()
                record(domain, matched: equivalent(nativeResult, generatedResult), errored: false)
            } catch {
                record(domain, matched: false, errored: true)
            }
            return nativeResult
        case .nishiPrimary:
            do {
                return try generated()
            } catch {
                return try native()
            }
        }
    }

    public func executeThrowing<T: Equatable>(
        _ domain: NishiDomain,
        native: () throws -> T,
        generated: () throws -> T
    ) throws -> T {
        try executeThrowing(domain, native: native, generated: generated, equivalent: ==)
    }

    private func record(_ domain: NishiDomain, matched: Bool, errored: Bool) {
        lock.lock()
        let prev = counters[domain] ?? NishiShadowStats()
        counters[domain] = NishiShadowStats(
            invocations: prev.invocations + 1,
            matches: prev.matches + (matched && !errored ? 1 : 0),
            mismatches: prev.mismatches + (!matched && !errored ? 1 : 0),
            shadowErrors: prev.shadowErrors + (errored ? 1 : 0)
        )
        lock.unlock()
    }

    // MARK: - Static Convenience API

    public static func mode(for domain: NishiDomain) -> NishiRolloutMode {
        shared.mode(for: domain)
    }

    public static func setMode(_ mode: NishiRolloutMode, for domain: NishiDomain) {
        shared.setMode(mode, for: domain)
    }

    public static func setAll(_ mode: NishiRolloutMode) {
        shared.setAll(mode)
    }

    public static func stats(for domain: NishiDomain) -> NishiShadowStats {
        shared.stats(for: domain)
    }

    public static func resetStats() {
        shared.resetStats()
    }

    public static func resetAll() {
        shared.resetAll()
    }

    public static func execute<T>(
        _ domain: NishiDomain,
        native: () -> T,
        generated: () -> T,
        equivalent: (T, T) -> Bool
    ) -> T {
        shared.execute(domain, native: native, generated: generated, equivalent: equivalent)
    }

    public static func execute<T: Equatable>(
        _ domain: NishiDomain,
        native: () -> T,
        generated: () -> T
    ) -> T {
        shared.execute(domain, native: native, generated: generated)
    }

    public static func executeThrowing<T>(
        _ domain: NishiDomain,
        native: () throws -> T,
        generated: () throws -> T,
        equivalent: (T, T) -> Bool
    ) throws -> T {
        try shared.executeThrowing(domain, native: native, generated: generated, equivalent: equivalent)
    }

    public static func executeThrowing<T: Equatable>(
        _ domain: NishiDomain,
        native: () throws -> T,
        generated: () throws -> T
    ) throws -> T {
        try shared.executeThrowing(domain, native: native, generated: generated)
    }
}

/// Rollout-gated entry point for the `classroom` domain (iOS has no legacy native empty-classroom parser).
public enum NishiClassroomRollout {
    public static func parseBuildings(
        _ raw: String?,
        nativeFallback: (() -> [NishiClassroom.BuildingOption])? = nil
    ) -> [NishiClassroom.BuildingOption] {
        NishiRollout.execute(
            .classroom,
            native: { nativeFallback?() ?? NishiClassroom.parseBuildings(raw) },
            generated: { NishiClassroom.parseBuildings(raw) }
        )
    }

    public static func parseMeta(
        xqjcJson: String?,
        qtlbJson: String?,
        nativeFallback: (() -> NishiClassroom.EmptyClassroomMeta)? = nil
    ) -> NishiClassroom.EmptyClassroomMeta {
        NishiRollout.execute(
            .classroom,
            native: { nativeFallback?() ?? NishiClassroom.parseMeta(xqjcJson, qtlbJson) },
            generated: { NishiClassroom.parseMeta(xqjcJson, qtlbJson) }
        )
    }

    public static func parseClassrooms(
        _ kxcdlbJson: String,
        nativeFallback: (() -> [NishiClassroom.EmptyClassroomItem])? = nil
    ) -> [NishiClassroom.EmptyClassroomItem] {
        NishiRollout.execute(
            .classroom,
            native: { nativeFallback?() ?? NishiClassroom.parseClassrooms(kxcdlbJson) },
            generated: { NishiClassroom.parseClassrooms(kxcdlbJson) }
        )
    }

    public static func groupByBuilding(
        _ items: [NishiClassroom.EmptyClassroomItem],
        campusId: String = "",
        regularOnly: Bool = true,
        searchQuery: String = "",
        nativeFallback: (() -> [NishiClassroom.BuildingClassroomGroup])? = nil
    ) -> [NishiClassroom.BuildingClassroomGroup] {
        NishiRollout.execute(
            .classroom,
            native: {
                nativeFallback?() ?? NishiClassroom.groupByBuilding(items, campusId, regularOnly, searchQuery)
            },
            generated: {
                NishiClassroom.groupByBuilding(items, campusId, regularOnly, searchQuery)
            }
        )
    }

    public static func groupRoomsByFloor(
        _ rooms: [NishiClassroom.EmptyClassroomItem],
        nativeFallback: (() -> [NishiClassroom.FloorGroup])? = nil
    ) -> [NishiClassroom.FloorGroup] {
        NishiRollout.execute(
            .classroom,
            native: { nativeFallback?() ?? NishiClassroom.groupRoomsByFloor(rooms) },
            generated: { NishiClassroom.groupRoomsByFloor(rooms) }
        )
    }
}
