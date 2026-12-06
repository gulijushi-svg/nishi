import Foundation

public actor MemoryCookieStore {
    private struct StoredCookie: Codable, Sendable {
        let name: String
        let value: String
        let domain: String
        let path: String
        let expiresAt: TimeInterval?
    }

    private var cookies: [StoredCookie] = []

    public init(initialSerialized: String? = nil) {
        if let initialSerialized, let data = initialSerialized.data(using: .utf8),
           let decoded = try? JSONDecoder().decode([StoredCookie].self, from: data) {
            self.cookies = decoded
        }
    }

    public func saveFromResponse(_ response: HTTPURLResponse, url: URL) {
        guard let host = url.host?.lowercased() else { return }
        var stringHeaders: [String: String] = [:]
        for (k, v) in response.allHeaderFields {
            stringHeaders[String(describing: k)] = String(describing: v)
        }
        let parsed = HTTPCookie.cookies(withResponseHeaderFields: stringHeaders, for: url)
        let now = Date().timeIntervalSince1970
        for cookie in parsed {
            let value = cookie.value.trimmingCharacters(in: .whitespacesAndNewlines)
            let domain = cookie.domain.lowercased()
            let path = cookie.path.isEmpty ? "/" : cookie.path
            cookies.removeAll { $0.name == cookie.name && $0.domain == domain && $0.path == path }
            if value.isEmpty || value.caseInsensitiveCompare("deleteMe") == .orderedSame { continue }
            if let exp = cookie.expiresDate?.timeIntervalSince1970, exp <= now { continue }
            cookies.append(StoredCookie(name: cookie.name, value: value, domain: domain.isEmpty ? host : domain, path: path, expiresAt: cookie.expiresDate?.timeIntervalSince1970))
        }
    }

    public func seedFromHeader(_ rawHeader: String, host: String) {
        let normalizedHost = host.lowercased()
        for part in rawHeader.components(separatedBy: ";") {
            let trimmed = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let eq = trimmed.firstIndex(of: "=") else { continue }
            let name = String(trimmed[..<eq]).trimmingCharacters(in: .whitespaces)
            let value = String(trimmed[trimmed.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
            guard !name.isEmpty, !value.isEmpty, value.caseInsensitiveCompare("deleteMe") != .orderedSame else { continue }
            cookies.removeAll { $0.name == name && $0.domain == normalizedHost }
            cookies.append(StoredCookie(name: name, value: value, domain: normalizedHost, path: "/", expiresAt: nil))
        }
    }

    public func header(for url: URL) -> String {
        guard let host = url.host?.lowercased() else { return "" }
        let now = Date().timeIntervalSince1970
        cookies.removeAll { if let exp = $0.expiresAt { return exp <= now }; return false }
        let path = url.path.isEmpty ? "/" : url.path
        let matching = cookies.filter { c in
            let domMatch = host == c.domain || (c.domain.hasPrefix(".") && host.hasSuffix(String(c.domain.dropFirst()))) || host.hasSuffix(".\(c.domain)")
            let pathMatch = path.hasPrefix(c.path) || c.path == "/"
            return domMatch && pathMatch
        }
        return matching.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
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

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        let store = cookieStore
        Task {
            if let responseURL = response.url ?? task.currentRequest?.url {
                await store.saveFromResponse(response, url: responseURL)
            }
            var nextReq = request
            if let nextURL = request.url {
                let cookieHeader = await store.header(for: nextURL)
                if !cookieHeader.isEmpty {
                    nextReq.setValue(cookieHeader, forHTTPHeaderField: "Cookie")
                }
            }
            completionHandler(nextReq)
        }
    }
}
