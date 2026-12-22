import Foundation

/// A random handle saved in the same encrypted record as the verified login. Nothing
/// identifying the user goes in WebView profile names, activity arguments or disk markers.
/// A second slot isolates a candidate until verification has succeeded.
public struct StationLease: Equatable, Hashable, Sendable {
    public let value: String

    private init(value: String) {
        self.value = value
    }

    public var alternate: Bool {
        value.hasPrefix("b-")
    }

    public var profileName: String {
        alternate ? "pickup-station-alt" : "pickup-station-web"
    }

    private static let key = "nishiStationSlot"
    private static let pattern = try! NSRegularExpression(
        pattern: "^[ab]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
    )

    public static func parse(_ value: String?) -> StationLease? {
        guard let value else { return nil }
        let ns = value as NSString
        guard pattern.firstMatch(in: value, range: NSRange(location: 0, length: ns.length)) != nil else {
            return nil
        }
        return StationLease(value: value)
    }

    public static func fresh(previous: StationLease? = nil) -> StationLease {
        let prefix = (previous == nil || previous?.alternate == true) ? "a-" : "b-"
        return StationLease(value: prefix + UUID().uuidString.lowercased())
    }

    public static func current(_ credential: PickupCredential?) -> StationLease? {
        guard let credential, credential.platform == .taobao else { return nil }
        return parse(credential.extra[key])
    }

    public static func sameOwner(next: PickupCredential, previous: PickupCredential?) -> Bool {
        guard next.platform == .taobao, previous?.platform == .taobao else { return false }
        let id = next.extra["unb"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !id.isEmpty,
              id.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }),
              id.unicodeScalars.contains(where: { $0.value != 48 }) else {
            return false
        }
        return id == previous?.extra["unb"]?.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public static func bind(
        credential: PickupCredential,
        previous: PickupCredential?,
        candidate: StationLease? = nil
    ) -> PickupCredential {
        precondition(credential.platform == .taobao, "StationLease is only valid for Taobao credentials")
        let before = current(previous)
        let same = sameOwner(next: credential, previous: previous)
        // Never guess identity from mobile suffixes, nicknames, a cookie fragment or a timestamp.
        let chosen = candidate ?? (same ? before : nil) ?? fresh(previous: before)
        var nextExtra = credential.extra
        nextExtra[key] = chosen.value
        return credential.updating(extra: nextExtra)
    }
}
