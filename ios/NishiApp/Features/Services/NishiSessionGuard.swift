// CURSOR-OWNED: shared session and keychain checks for feature screens.
import Foundation
import NishiCore

extension AppEnvironment {
    /// Demo and live mode are different sessions. Feature screens capture this
    /// before an await and refuse to write when it changes.
    var sessionEpoch: Int { isDemoMode ? 1 : 0 }
}

enum NishiKeychainWrite {
    /// Returns a message when the new value could not be stored.
    static func save(_ env: AppEnvironment, _ value: String, forKey key: String) -> String? {
        do {
            try env.keychain.saveString(value, forKey: key)
            return nil
        } catch {
            return "钥匙串写入失败，重启后需要重新填写"
        }
    }
}

func nishiIsCancellation(_ error: Error) -> Bool {
    error is CancellationError
}

func nishiIsTimeout(_ error: Error) -> Bool {
    if let urlError = error as? URLError, urlError.code == .timedOut {
        return true
    }
    let bridged = error as NSError
    return bridged.domain == NSURLErrorDomain && bridged.code == NSURLErrorTimedOut
}

func nishiIsSessionExpired(_ error: Error) -> Bool {
    if case NishiError.sessionExpired = error { return true }
    return false
}
