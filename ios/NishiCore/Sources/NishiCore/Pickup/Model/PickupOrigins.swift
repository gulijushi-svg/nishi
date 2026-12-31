import Foundation

/// 登录页和带凭据的请求都按解析后的 HTTPS 来源判断，包含重定向的每一跳。
public extension PickupPlatform {
    func acceptsLoginUrl(_ urlString: String) -> Bool {
        guard !urlString.contains("\\"),
              urlString.unicodeScalars.allSatisfy({ !CharacterSet.controlCharacters.contains($0) }),
              let url = URL(string: urlString) else {
            return false
        }
        return acceptsLoginUrl(url)
    }

    func acceptsLoginUrl(_ url: URL) -> Bool {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: true),
              components.scheme?.lowercased() == "https",
              components.port == nil || components.port == 443,
              (components.user ?? "").isEmpty,
              (components.password ?? "").isEmpty,
              let host = components.host?.lowercased(),
              !host.isEmpty else {
            return false
        }
        switch self {
        case .taobao:
            return host == "taobao.com" || host.hasSuffix(".taobao.com")
        case .pdd:
            return host == "mobile.yangkeduo.com"
        case .sf:
            return host == "appassets.androidplatform.net" && components.percentEncodedPath == "/assets/sf_geetest.html"
        }
    }
}
