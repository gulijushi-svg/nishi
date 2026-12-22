import Foundation

/// 平台枚举（与 Android Platform 逐字对齐）
public enum PickupPlatform: String, Codable, Sendable, CaseIterable, Hashable, Identifiable {
    case pdd = "PDD"
    case taobao = "TAOBAO"
    case sf = "SF"

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .pdd: return "拼多多"
        case .taobao: return "淘宝"
        case .sf: return "顺丰"
        }
    }
}

/// 平台登录凭据（落盘前由 KeychainPickupCredentialStore 持久化到 Keychain）
public struct PickupCredential: Codable, Sendable, Equatable, Hashable {
    public let platform: PickupPlatform
    public let token: String
    public let extra: [String: String]
    public let capturedAt: Int64

    public init(
        platform: PickupPlatform,
        token: String,
        extra: [String: String] = [:],
        capturedAt: Int64
    ) {
        self.platform = platform
        self.token = token
        self.extra = extra
        self.capturedAt = capturedAt
    }

    public func updating(
        token: String? = nil,
        extra: [String: String]? = nil,
        capturedAt: Int64? = nil
    ) -> PickupCredential {
        PickupCredential(
            platform: platform,
            token: token ?? self.token,
            extra: extra ?? self.extra,
            capturedAt: capturedAt ?? self.capturedAt
        )
    }
}

/// 身份码类型
public enum CodeType: String, Codable, Sendable, Equatable, Hashable {
    case qr = "QR"
    case barcode = "BARCODE"
    case imageUrl = "IMAGE_URL"
}

/// 身份码
public struct IdentityCode: Codable, Sendable, Equatable, Hashable {
    public let platform: PickupPlatform
    public let type: CodeType
    public let content: String
    public let expireAt: Int64?

    public init(
        platform: PickupPlatform,
        type: CodeType,
        content: String,
        expireAt: Int64? = nil
    ) {
        self.platform = platform
        self.type = type
        self.content = content
        self.expireAt = expireAt
    }
}

/// 包裹状态（快递页三分区：待取件=waitPickup｜运输中=inTransit+unknown｜已签收=picked+timeout）
public enum ExpressStatus: String, Codable, Sendable, Equatable, Hashable {
    case waitPickup = "WAIT_PICKUP"
    case inTransit = "IN_TRANSIT"
    case picked = "PICKED"
    case timeout = "TIMEOUT"
    case unknown = "UNKNOWN"
}

/// 快递条目（列表卡片数据源）
public struct ExpressItem: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let id: String
    public let platform: PickupPlatform
    public let station: String
    public let stationAddress: String?
    public let trackingNo: String?
    public let pickupCode: String?
    public let pickupCodeSource: PickupPlatform?
    public let summary: String?
    public let imageUrl: String?
    public let status: ExpressStatus
    public let arrivedAt: Int64?
    public let fetchDeadline: Int64?
    public let raw: String?

    public init(
        id: String,
        platform: PickupPlatform,
        station: String,
        stationAddress: String? = nil,
        trackingNo: String? = nil,
        pickupCode: String? = nil,
        pickupCodeSource: PickupPlatform? = nil,
        summary: String? = nil,
        imageUrl: String? = nil,
        status: ExpressStatus = .waitPickup,
        arrivedAt: Int64? = nil,
        fetchDeadline: Int64? = nil,
        raw: String? = nil
    ) {
        self.id = id
        self.platform = platform
        self.station = station
        self.stationAddress = stationAddress
        self.trackingNo = trackingNo
        self.pickupCode = pickupCode
        self.pickupCodeSource = pickupCodeSource
        self.summary = summary
        self.imageUrl = imageUrl
        self.status = status
        self.arrivedAt = arrivedAt
        self.fetchDeadline = fetchDeadline
        self.raw = raw
    }
}

/// 物流轨迹节点（详情弹窗时间线用）
public struct TrackPoint: Codable, Sendable, Equatable, Hashable {
    public let opName: String?
    public let opTime: String?
    public let description: String?

    public init(
        opName: String?,
        opTime: String?,
        description: String? = nil
    ) {
        self.opName = opName
        self.opTime = opTime
        self.description = description
    }
}

/// 快递详情（点击卡片弹窗懒加载）：状态 + 商品信息 + 完整轨迹 + 收寄信息
public struct ExpressDetail: Codable, Sendable, Equatable, Hashable {
    public let trackingNo: String
    public let statusDesc: String?
    public let courier: String?
    public let goodsName: String?
    public let goodsImage: String?
    public let tracks: [TrackPoint]
    public let fromTo: String?
    public let sender: String?
    public let receiver: String?

    public init(
        trackingNo: String,
        statusDesc: String? = nil,
        courier: String? = nil,
        goodsName: String? = nil,
        goodsImage: String? = nil,
        tracks: [TrackPoint] = [],
        fromTo: String? = nil,
        sender: String? = nil,
        receiver: String? = nil
    ) {
        self.trackingNo = trackingNo
        self.statusDesc = statusDesc
        self.courier = courier
        self.goodsName = goodsName
        self.goodsImage = goodsImage
        self.tracks = tracks
        self.fromTo = fromTo
        self.sender = sender
        self.receiver = receiver
    }
}

/// 取件码详情
public struct PickupCode: Codable, Sendable, Equatable, Hashable {
    public let expressId: String
    public let platform: PickupPlatform
    public let code: String
    public let qrContent: String?

    public init(
        expressId: String,
        platform: PickupPlatform,
        code: String,
        qrContent: String? = nil
    ) {
        self.expressId = expressId
        self.platform = platform
        self.code = code
        self.qrContent = qrContent
    }
}

/// 平台登录态（「我的」/「快递账号」页数据源）
public struct PlatformLoginState: Codable, Sendable, Equatable, Hashable {
    public let platform: PickupPlatform
    public let loggedIn: Bool
    public let needRelogin: Bool
    public let lastCheckAt: Int64?

    public init(
        platform: PickupPlatform,
        loggedIn: Bool,
        needRelogin: Bool = false,
        lastCheckAt: Int64? = nil
    ) {
        self.platform = platform
        self.loggedIn = loggedIn
        self.needRelogin = needRelogin
        self.lastCheckAt = lastCheckAt
    }
}

/// A missing signal must not be presented as an explicit verification challenge.
public enum StationRequirement: String, Codable, Sendable, Equatable, Hashable {
    case profile = "PROFILE"
    case mobile = "MOBILE"
    case authorization = "AUTHORIZATION"
    case verification = "VERIFICATION"
    case checkWeb = "CHECK_WEB"
}

/// 统一平台错误模型
public enum PlatformError: Error, LocalizedError, Sendable {
    case needRelogin(platform: PickupPlatform)
    case needActivate(platform: PickupPlatform, detail: String, requirement: StationRequirement = .authorization)
    case signFailed(platform: PickupPlatform, detail: String)
    case rateLimited(platform: PickupPlatform)
    case parseFailed(platform: PickupPlatform, detail: String)
    case networkError(platform: PickupPlatform, cause: any Error)

    public var platform: PickupPlatform {
        switch self {
        case .needRelogin(let platform),
             .needActivate(let platform, _, _),
             .signFailed(let platform, _),
             .rateLimited(let platform),
             .parseFailed(let platform, _),
             .networkError(let platform, _):
            return platform
        }
    }

    public var errorDescription: String? {
        switch self {
        case .needRelogin:
            return "登录态失效"
        case .needActivate(_, let detail, _):
            return "需激活：\(detail)"
        case .signFailed(_, let detail):
            return "签名失败：\(detail)"
        case .rateLimited:
            return "请求过于频繁"
        case .parseFailed(_, let detail):
            return "解析失败：\(detail)"
        case .networkError(_, let cause):
            return "网络错误：\(cause.localizedDescription)"
        }
    }
}

/// 轻量网络错误包装（避免各平台重复定义局部 Error）
public struct PickupTransportError: Error, LocalizedError, Sendable, Equatable {
    public let message: String

    public init(_ message: String) {
        self.message = message
    }

    public var errorDescription: String? { message }
}
