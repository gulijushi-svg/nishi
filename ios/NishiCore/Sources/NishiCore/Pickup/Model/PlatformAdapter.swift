import Foundation

/// 登录方式
public enum LoginMode: String, Codable, Sendable, Equatable, Hashable {
    /// 顺丰/拼多多——内嵌扫码或协议登录换平台登录态
    case remoteService = "REMOTE_SERVICE"

    /// 淘宝/顺丰——App 内输入手机号+短信验证码，协议直调
    case phoneCode = "PHONE_CODE"

    /// WebView 登录兜底
    case webView = "WEBVIEW"
}

/// WebView 请求拦截上下文
public struct CapturedRequest: Sendable, Equatable {
    public let url: String
    public let method: String
    public let headers: [String: String]

    public init(url: String, method: String, headers: [String: String] = [:]) {
        self.url = url
        self.method = method
        self.headers = headers
    }
}

/// PDD anti-content 生成提供者。
/// NishiCore 不依赖 WebKit；Stage 2 在 NishiApp 中提供 WKWebView 实现，单元测试可注入 Stub。
public protocol PddAntiContentProviding: Sendable {
    func generate() async throws -> String
}

/// 平台适配器契约（与 Android PlatformAdapter 1:1 对齐）
public protocol PlatformAdapter: Sendable {
    var platform: PickupPlatform { get }
    var loginMode: LoginMode { get }

    func remoteLogin() async throws -> PickupCredential?
    func sendSmsCode(phone: String) async throws
    func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential
    func loginUrl() -> String
    func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential?
    func checkAlive(cred: PickupCredential) async throws -> Bool
    func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode
    func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem]
    func lookupAfterList(cred: PickupCredential, expressId: String) async throws -> PickupCode?
    func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode?
    func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail?
}

public extension PlatformAdapter {
    var loginMode: LoginMode { .remoteService }

    func remoteLogin() async throws -> PickupCredential? { nil }

    func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        throw PlatformError.parseFailed(platform: platform, detail: "\(platform.label) 不支持身份码")
    }

    func lookupAfterList(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        try await fetchPickupCode(cred: cred, expressId: expressId)
    }

    func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        nil
    }
}

/// 平台注册表：各平台适配器按 PickupPlatform 索引
public final class PickupPlatformRegistry: Sendable {
    public let adapters: [PickupPlatform: any PlatformAdapter]

    public init(adapters: [PickupPlatform: any PlatformAdapter]) {
        self.adapters = adapters
    }

    public func adapter(for platform: PickupPlatform) -> (any PlatformAdapter)? {
        adapters[platform]
    }
}
