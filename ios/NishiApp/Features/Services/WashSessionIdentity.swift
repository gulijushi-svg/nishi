import Foundation

/// Laundry signs in independently of the academic account. Even the same token
/// can be reissued after logout, so token equality alone is not a session check.
struct WashSessionScope: Equatable {
    let appEpoch: Int
    let washGeneration: UInt64
}

struct WashSessionIdentity: Equatable {
    let scope: WashSessionScope
    let token: String

    func matches(_ currentScope: WashSessionScope, token currentToken: String) -> Bool {
        scope == currentScope && token == currentToken
    }
}

/// A page-one reload (e.g. after payment) supersedes outstanding pagination.
/// An older response or defer must not release the newer request's loading flag.
struct WashOrderRequests {
    private(set) var latest = UUID()
    private(set) var loading = false

    mutating func begin(reset: Bool) -> UUID? {
        guard reset || !loading else { return nil }
        latest = UUID()
        loading = true
        return latest
    }

    mutating func finish(_ request: UUID) {
        if latest == request { loading = false }
    }
}
