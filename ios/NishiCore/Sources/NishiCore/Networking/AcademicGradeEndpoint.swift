import Foundation

struct AcademicGradeEndpoint {
    let page: URL
    let query: URL

    static func candidates(menuHTML: String?, base: URL) -> [Self] {
        let discovered = menuHTML.map { discover(in: $0, base: base) } ?? []
        let defaults = ["cjcx/cjcx_cxXsgrcj.html", "cjcx/cjcx_cxDgXscj.html"].compactMap {
            URL(string: $0, relativeTo: base).flatMap { endpoint($0, base: base) }
        }
        var seen = Set<URL>()
        return (discovered + defaults).filter { seen.insert($0.query).inserted }
    }

    private static func discover(in html: String, base: URL) -> [Self] {
        let pattern = #"(?is)<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>(.*?)</a\s*>"#
        return matches(pattern, in: html).flatMap { anchor in
            let tag = anchor[1]
            let title = NoticeFormat.stripHtml(anchor[2])
            var endpoints: [Self] = []

            if let action = attribute("onclick", in: tag),
               action.range(of: "clickMenu", options: .caseInsensitive) != nil {
                let args = matches(#""([^"]*)"|'([^']*)'"#, in: action).map {
                    $0[1].isEmpty ? $0[2] : $0[1]
                }
                if args.count >= 2 {
                    let path = args[1]
                    let label = args.count > 2 && !args[2].isEmpty ? args[2] : title
                    if isGradeLink(path: path, title: label),
                       let url = menuURL(path, base: base),
                       let entry = endpoint(url, base: base, module: args[0]) {
                        endpoints.append(entry)
                    }
                }
            }
            if let path = attribute("href", in: tag),
               isGradeLink(path: path, title: title),
               let url = URL(string: path, relativeTo: base),
               let entry = endpoint(url, base: base) {
                endpoints.append(entry)
            }
            return endpoints
        }
    }

    private static func attribute(_ name: String, in tag: String) -> String? {
        let pattern = #"(?i)\s\#(name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#
        return matches(pattern, in: tag).first?.dropFirst().first(where: { !$0.isEmpty }).map(NoticeFormat.stripHtml)
    }

    private static func matches(_ pattern: String, in text: String) -> [[String]] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        let source = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: source.length)).map { match in
            (0..<match.numberOfRanges).map { index in
                let range = match.range(at: index)
                return range.location == NSNotFound ? "" : source.substring(with: range)
            }
        }
    }

    private static func isGradeLink(path: String, title: String) -> Bool {
        let path = path.lowercased()
        return title.contains("成绩查询")
            || (path.contains("cjcx") && (path.contains("grcj") || path.contains("xscj")))
    }

    private static func menuURL(_ path: String, base: URL) -> URL? {
        let basePath = base.path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if !basePath.isEmpty, path.hasPrefix("/"), !path.hasPrefix("//"),
           !path.lowercased().hasPrefix("/" + basePath + "/") {
            return URL(string: String(path.dropFirst()), relativeTo: base)
        }
        return URL(string: path, relativeTo: base)
    }

    private static func endpoint(_ url: URL, base: URL, module: String = "N305005") -> Self? {
        let path = url.path.lowercased()
        guard url.scheme?.lowercased() == base.scheme?.lowercased(),
              url.host?.lowercased() == base.host?.lowercased(),
              url.port == base.port,
              url.user == nil, url.password == nil,
              path.hasSuffix(".html"),
              !path.hasSuffix("/login_slogin.html"), !path.hasSuffix("/index_initmenu.html"),
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: true) else { return nil }
        parts.fragment = nil
        var items = (parts.queryItems ?? []).filter { $0.name != "doType" }
        if !items.contains(where: { $0.name == "gnmkdm" && !($0.value ?? "").isEmpty }) {
            items.removeAll { $0.name == "gnmkdm" }
            items.append(URLQueryItem(name: "gnmkdm", value: module.isEmpty ? "N305005" : module))
        }
        parts.queryItems = items
        guard let page = parts.url else { return nil }
        parts.queryItems = items + [URLQueryItem(name: "doType", value: "query")]
        guard let query = parts.url else { return nil }
        return Self(page: page, query: query)
    }
}
