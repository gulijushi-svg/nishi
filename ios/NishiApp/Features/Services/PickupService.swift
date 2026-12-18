// Campus express pickup. The five entries match the signed shortcut「快递取件」:
// Pinduoduo, Cainiao, and Taobao pickup codes, plus the Pinduoduo and Taobao package lists.
import Foundation

struct PickupDestination: Identifiable, Equatable {
    enum Group: String, Equatable {
        case code = "取件码"
        case list = "快递列表"
    }

    let id: String
    let group: Group
    let title: String
    let appName: String
    let systemImage: String
    let appURL: URL
    /// HTTPS page embedded by the Taobao links. Used when Taobao itself is not installed.
    let webURL: URL?

    var detail: String {
        if webURL != nil {
            return "打开\(appName)，未安装时用 Safari"
        }
        return "打开\(appName)"
    }

    static let latest: [PickupDestination] = [
        entry(
            id: "pdd-code",
            group: .code,
            title: "拼多多取件码",
            appName: "拼多多",
            systemImage: "qrcode",
            app: "pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11"
        ),
        entry(
            id: "cainiao-code",
            group: .code,
            title: "菜鸟取件码",
            appName: "菜鸟",
            systemImage: "qrcode",
            app: "cainiao://desktop/station_code"
        ),
        entry(
            id: "taobao-code",
            group: .code,
            title: "淘宝取件码",
            appName: "淘宝",
            systemImage: "qrcode",
            app: "taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100410%2Flast-mile-fe%2Fm-end-identity-code%2Fhome"
        ),
        entry(
            id: "pdd-list",
            group: .list,
            title: "拼多多",
            appName: "拼多多",
            systemImage: "shippingbox",
            app: "pinduoduo://com.xunmeng.pinduoduo/mdkd/package"
        ),
        entry(
            id: "taobao-list",
            group: .list,
            title: "淘宝",
            appName: "淘宝",
            systemImage: "shippingbox",
            app: "taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100333%2Flast-mile-fe%2Fm-end-school-tab%2Fhome"
        ),
    ]

    static func inGroup(_ group: Group) -> [PickupDestination] {
        latest.filter { $0.group == group }
    }

    private static func entry(
        id: String,
        group: Group,
        title: String,
        appName: String,
        systemImage: String,
        app: String
    ) -> PickupDestination {
        guard let appURL = URL(string: app) else {
            preconditionFailure("Invalid pickup URL \(app)")
        }
        return PickupDestination(
            id: id,
            group: group,
            title: title,
            appName: appName,
            systemImage: systemImage,
            appURL: appURL,
            webURL: webFallback(from: appURL)
        )
    }

    /// The Taobao shortcut opens an app link whose `h5Url` is the same page.
    static func webFallback(from appURL: URL) -> URL? {
        guard appURL.scheme == "taobao",
              let components = URLComponents(url: appURL, resolvingAgainstBaseURL: false),
              let raw = components.queryItems?.first(where: { $0.name == "h5Url" })?.value,
              let web = URL(string: raw),
              web.scheme == "https",
              web.host == "pages-fast.m.taobao.com" else {
            return nil
        }
        return web
    }
}

enum PickupLaunch: Equatable {
    case app(URL)
    case web(URL)
    case unavailable(appName: String, title: String)

    static func choose(_ destination: PickupDestination, canOpen: (URL) -> Bool) -> PickupLaunch {
        if canOpen(destination.appURL) {
            return .app(destination.appURL)
        }
        if let webURL = destination.webURL {
            return .web(webURL)
        }
        return .unavailable(appName: destination.appName, title: destination.title)
    }

    var url: URL? {
        switch self {
        case .app(let url), .web(let url):
            return url
        case .unavailable:
            return nil
        }
    }

    var notice: String? {
        switch self {
        case .app:
            return nil
        case .web:
            return "未安装淘宝，已改在 Safari 打开。"
        case .unavailable(let appName, let title):
            return "请先安装\(appName)，再打开\(title)。"
        }
    }
}
