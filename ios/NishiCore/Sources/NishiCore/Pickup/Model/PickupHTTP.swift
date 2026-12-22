import Foundation

/// Normalized HTTP response for pickup protocol clients.
public struct PickupHTTPResponse: Sendable, Equatable {
    public let statusCode: Int
    public let url: URL?
    public let body: Data
    public let setCookies: [String]
    public let location: String?
    public let headers: [String: String]

    public init(
        statusCode: Int,
        url: URL? = nil,
        body: Data = Data(),
        setCookies: [String] = [],
        location: String? = nil,
        headers: [String: String] = [:]
    ) {
        self.statusCode = statusCode
        self.url = url
        self.body = body
        self.setCookies = setCookies
        self.location = location
        self.headers = headers
    }

    public init(
        statusCode: Int,
        url: URL? = nil,
        bodyString: String,
        setCookies: [String] = [],
        location: String? = nil,
        headers: [String: String] = [:]
    ) {
        self.init(
            statusCode: statusCode,
            url: url,
            body: Data(bodyString.utf8),
            setCookies: setCookies,
            location: location,
            headers: headers
        )
    }

    public var bodyString: String {
        String(data: body, encoding: .utf8) ?? ""
    }

    public var isSuccessful: Bool {
        (200...299).contains(statusCode)
    }

    public var isRedirect: Bool {
        (300...399).contains(statusCode)
    }
}

/// Injectable HTTP transport protocol used by SF, Taobao, and PDD clients for testability
/// and strict per-session cookie / redirect isolation.
public protocol PickupHTTPTransport: Sendable {
    func send(_ request: URLRequest, followRedirects: Bool) async throws -> PickupHTTPResponse
}

/// Default URLSession-backed HTTP transport with ephemeral sessions (no shared cookie jar or disk cache).
public final class URLSessionPickupHTTPTransport: PickupHTTPTransport, @unchecked Sendable {
    private let redirectSession: URLSession
    private let noRedirectSession: URLSession
    private let noRedirectDelegate: NoRedirectDelegate

    public init(timeoutInterval: TimeInterval = 15) {
        let baseConfig = URLSessionConfiguration.ephemeral
        baseConfig.httpShouldSetCookies = false
        baseConfig.httpCookieStorage = nil
        baseConfig.urlCache = nil
        baseConfig.requestCachePolicy = .reloadIgnoringLocalCacheData
        baseConfig.timeoutIntervalForRequest = timeoutInterval
        baseConfig.timeoutIntervalForResource = max(timeoutInterval * 2, 30)

        let noRedirectConfig = (baseConfig.copy() as? URLSessionConfiguration) ?? baseConfig
        let delegate = NoRedirectDelegate()
        self.noRedirectDelegate = delegate
        self.redirectSession = URLSession(configuration: baseConfig)
        self.noRedirectSession = URLSession(configuration: noRedirectConfig, delegate: delegate, delegateQueue: nil)
    }

    deinit {
        redirectSession.invalidateAndCancel()
        noRedirectSession.invalidateAndCancel()
    }

    public func send(_ request: URLRequest, followRedirects: Bool) async throws -> PickupHTTPResponse {
        let session = followRedirects ? redirectSession : noRedirectSession
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw PickupTransportError("Non-HTTP response")
        }
        var headerMap: [String: String] = [:]
        for (key, value) in http.allHeaderFields {
            if let k = key as? String, let v = value as? String {
                headerMap[k] = v
            }
        }
        let rawSetCookie = http.value(forHTTPHeaderField: "Set-Cookie")
        let setCookies = rawSetCookie.map(Self.splitSetCookieHeader) ?? []
        let location = http.value(forHTTPHeaderField: "Location")
        return PickupHTTPResponse(
            statusCode: http.statusCode,
            url: http.url ?? request.url,
            body: data,
            setCookies: setCookies,
            location: location,
            headers: headerMap
        )
    }

    /// Foundation merges multiple `Set-Cookie` headers with `, `. A comma inside `Expires=`
    /// is followed by a date, not `cookieName=`.
    public static func splitSetCookieHeader(_ header: String) -> [String] {
        guard !header.isEmpty else { return [] }
        let pattern = #",(?=\s*[!#$%&'*+.\-^_`|~0-9A-Za-z]+\s*=)"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else {
            return [header.trimmingCharacters(in: .whitespacesAndNewlines)]
        }
        let ns = header as NSString
        let matches = regex.matches(in: header, range: NSRange(location: 0, length: ns.length))
        var start = 0
        var fields: [String] = []
        for match in matches {
            let chunk = ns.substring(with: NSRange(location: start, length: match.range.location - start))
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !chunk.isEmpty { fields.append(chunk) }
            start = NSMaxRange(match.range)
        }
        let tail = ns.substring(from: start).trimmingCharacters(in: .whitespacesAndNewlines)
        if !tail.isEmpty { fields.append(tail) }
        return fields
    }

    private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        func urlSession(
            _ session: URLSession,
            task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            completionHandler: @escaping (URLRequest?) -> Void
        ) {
            completionHandler(nil)
        }
    }
}

/// Shared clock helper returning current epoch milliseconds.
public enum PickupClock {
    public static func nowMs() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }
}
