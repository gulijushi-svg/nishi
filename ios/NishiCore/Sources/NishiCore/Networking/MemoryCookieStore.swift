import Foundation

public actor MemoryCookieStore {
    private struct StoredCookie: Codable, Sendable {
        let name: String
        let value: String
        let domain: String
        let path: String
        let expiresAt: TimeInterval?
        // Older dumps lack these attributes. Restore with the narrower scope.
        let hostOnly: Bool?
        let secure: Bool?

        var scopedDomain: String { domain.hasPrefix(".") ? String(domain.dropFirst()) : domain }
        var isHostOnly: Bool { hostOnly ?? !domain.hasPrefix(".") }
        var isSecure: Bool { secure ?? true }

        func matches(host: String, path requestPath: String, https: Bool) -> Bool {
            guard !isSecure || https else { return false }
            let matchesHost = isHostOnly ? host == scopedDomain : Self.domainMatches(host, scopedDomain)
            let matchesPath = requestPath == path || requestPath.hasPrefix(path.hasSuffix("/") ? path : path + "/")
            return matchesHost && matchesPath
        }

        static func domainMatches(_ host: String, _ domain: String) -> Bool {
            host == domain || host.hasSuffix("." + domain)
        }
    }

    private var cookies: [StoredCookie] = []

    public init(initialSerialized: String? = nil) {
        if let initialSerialized, let data = initialSerialized.data(using: .utf8),
           let decoded = try? JSONDecoder().decode([StoredCookie].self, from: data) {
            self.cookies = decoded
        }
    }

    public func saveFromResponse(_ response: HTTPURLResponse, url: URL) {
        guard let host = url.host?.lowercased(),
              let header = response.value(forHTTPHeaderField: "Set-Cookie") else { return }
        let now = Date().timeIntervalSince1970
        let https = url.scheme?.lowercased() == "https"
        for field in Self.cookieFields(header) {
            guard let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": field], for: url).first else {
                continue
            }
            let attributes = field.split(separator: ";").dropFirst()
            let declaredDomain = Self.attribute("domain", in: attributes)
            var domain = declaredDomain?.lowercased() ?? host
            if domain.hasPrefix(".") { domain.removeFirst() }
            guard !domain.isEmpty, StoredCookie.domainMatches(host, domain) else { continue }
            if domain != host, !domain.contains(".") { continue }

            let requestPath = Self.cookiePath(for: url)
            let declaredPath = Self.attribute("path", in: attributes)
            let path = declaredPath.flatMap { $0.hasPrefix("/") ? $0 : nil } ?? Self.defaultPath(for: requestPath)
            guard https || !cookie.isSecure else { continue }
            let matchingCookie: (StoredCookie) -> Bool = {
                $0.name == cookie.name && $0.scopedDomain == domain && $0.path == path
            }
            if !https, cookies.contains(where: { matchingCookie($0) && $0.isSecure }) { continue }

            let expiresAt = Self.attribute("max-age", in: attributes).flatMap(TimeInterval.init).map { now + $0 }
                ?? cookie.expiresDate?.timeIntervalSince1970
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            if value.isEmpty || value.caseInsensitiveCompare("deleteMe") == .orderedSame || (expiresAt ?? .infinity) <= now {
                cookies.removeAll(where: matchingCookie)
                continue
            }
            let stored = StoredCookie(name: cookie.name, value: value, domain: domain, path: path,
                                      expiresAt: expiresAt, hostOnly: declaredDomain == nil, secure: cookie.isSecure)
            if let index = cookies.firstIndex(where: matchingCookie) {
                cookies[index] = stored
            } else {
                cookies.append(stored)
            }
        }
    }

    // Foundation can combine multiple Set-Cookie lines in HTTPURLResponse. A comma
    // inside Expires is followed by a date, not the next cookie's name and '='.
    private static func cookieFields(_ header: String) -> [String] {
        let pattern = #",(?=\s*[!#$%&'*+.\-^_`|~0-9A-Za-z]+\s*=)"#
        guard let separator = try? NSRegularExpression(pattern: pattern) else { return [header] }
        let text = header as NSString
        let separators = separator.matches(in: header, range: NSRange(location: 0, length: text.length))
        var start = 0
        var fields: [String] = []
        for separator in separators {
            fields.append(text.substring(with: NSRange(location: start, length: separator.range.location - start)))
            start = NSMaxRange(separator.range)
        }
        fields.append(text.substring(from: start))
        return fields.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    }

    private static func attribute(_ name: String, in attributes: ArraySlice<Substring>) -> String? {
        for attribute in attributes.reversed() {
            let parts = attribute.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            if parts.count == 2, parts[0].trimmingCharacters(in: .whitespaces).lowercased() == name {
                return parts[1].trimmingCharacters(in: .whitespaces)
            }
        }
        return nil
    }

    private static func cookiePath(for url: URL) -> String {
        let path = URLComponents(url: url, resolvingAgainstBaseURL: true)?.percentEncodedPath ?? url.path
        return path.hasPrefix("/") ? path : "/"
    }

    private static func defaultPath(for path: String) -> String {
        guard let slash = path.lastIndex(of: "/"), slash != path.startIndex else { return "/" }
        return String(path[..<slash])
    }

    public func seedFromHeader(_ rawHeader: String, host: String) {
        let normalizedHost = host.lowercased()
        for part in rawHeader.components(separatedBy: ";") {
            let trimmed = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let eq = trimmed.firstIndex(of: "=") else { continue }
            let name = String(trimmed[..<eq]).trimmingCharacters(in: .whitespaces)
            let value = String(trimmed[trimmed.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty, !value.isEmpty, value.caseInsensitiveCompare("deleteMe") != .orderedSame else { continue }
            cookies.removeAll { $0.name == name && $0.scopedDomain == normalizedHost }
            cookies.append(StoredCookie(name: name, value: value, domain: normalizedHost, path: "/",
                                        expiresAt: nil, hostOnly: true, secure: true))
        }
    }

    public func header(for url: URL) -> String {
        guard let host = url.host?.lowercased(),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else { return "" }
        let now = Date().timeIntervalSince1970
        cookies.removeAll { ($0.expiresAt ?? .infinity) <= now }
        let path = Self.cookiePath(for: url)
        var seen = Set<String>()
        return cookies
            .filter { $0.matches(host: host, path: path, https: scheme == "https") }
            .sorted { $0.path.count > $1.path.count }
            .filter { seen.insert($0.name).inserted }
            .map { "\($0.name)=\($0.value)" }
            .joined(separator: "; ")
    }

    public func headerForHost(_ host: String) -> String {
        guard let url = URL(string: "https://\(host)/") else { return "" }
        return header(for: url)
    }

    public func dump() -> String {
        guard let data = try? JSONEncoder().encode(cookies),
              let str = String(data: data, encoding: .utf8) else { return "[]" }
        return str
    }

    public func clear() {
        cookies.removeAll()
    }
}

final class RedirectCookieDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let cookieStore: MemoryCookieStore

    init(cookieStore: MemoryCookieStore) {
        self.cookieStore = cookieStore
    }

    func requestFollowingRedirect(_ request: URLRequest, response: HTTPURLResponse, originalURL: URL?) async -> URLRequest {
        if let responseURL = response.url ?? originalURL {
            await cookieStore.saveFromResponse(response, url: responseURL)
        }
        let cookieHeader: String
        if let url = request.url {
            cookieHeader = await cookieStore.header(for: url)
        } else {
            cookieHeader = ""
        }
        var request = request
        request.setValue(cookieHeader.isEmpty ? nil : cookieHeader, forHTTPHeaderField: "Cookie")
        return request
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        Task {
            completionHandler(await requestFollowingRedirect(request, response: response, originalURL: task.currentRequest?.url))
        }
    }
}
