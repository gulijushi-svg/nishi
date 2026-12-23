import Foundation

// MARK: - Electricity

public enum ElectricityAccount {
    public static func normalize(_ raw: String) -> String {
        NishiRollout.execute(
            .electricity,
            native: { normalizeNative(raw) },
            generated: { NishiElectricity.normalizeAccount(raw) }
        )
    }

    private static func normalizeNative(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.range(of: "^\\d{4,32}$", options: .regularExpression) != nil else { return "" }
        return trimmed
    }
}

public struct ElectricityRoom: Codable, Sendable, Equatable, Identifiable {
    public var roomName: String
    public var usedKwh: Double
    public var remainingKwh: Double
    public var isPoweredOn: Bool
    public var roomVerify: String

    public var id: String { roomVerify.isEmpty ? roomName : roomVerify }

    public init(roomName: String, usedKwh: Double, remainingKwh: Double, isPoweredOn: Bool, roomVerify: String = "") {
        self.roomName = roomName
        self.usedKwh = usedKwh
        self.remainingKwh = remainingKwh
        self.isPoweredOn = isPoweredOn
        self.roomVerify = roomVerify
    }
}

public struct ElectricitySnapshot: Codable, Sendable, Equatable {
    public var rooms: [ElectricityRoom]
    public var fetchedAt: Int64

    public init(rooms: [ElectricityRoom] = [], fetchedAt: Int64 = 0) {
        self.rooms = rooms
        self.fetchedAt = fetchedAt
    }
}

public enum ElectricityParseResult: Sendable, Equatable {
    case success(ElectricitySnapshot)
    case notBound
    case roomNotFound
    case malformed
    case unrecognized
}

public struct ElectricityArea: Codable, Sendable, Equatable, Identifiable {
    public var id: Int
    public var name: String
    public var command: String
    public var roomVerify: String

    public init(id: Int, name: String, command: String = "JBSWaterElecService", roomVerify: String = "") {
        self.id = id
        self.name = name
        self.command = command
        self.roomVerify = roomVerify
    }
}

public struct ElectricityZoneBuilding: Sendable, Equatable, Identifiable {
    public let zone: ElectricityArea
    public let building: ElectricityArea

    public var id: String { "\(zone.id)-\(building.id)-\(building.command)" }

    public init(zone: ElectricityArea, building: ElectricityArea) {
        self.zone = zone
        self.building = building
    }
}

public struct ElectricityAccountRoom: Sendable, Equatable {
    public let zoneId: Int?
    public let buildId: Int?
    public let floorId: Int?
    public let roomNum: Int
    public let roomName: String
    public let roomVerify: String
    public let command: String

    public init(zoneId: Int?, buildId: Int?, floorId: Int?, roomNum: Int, roomName: String, roomVerify: String = "", command: String = "JBSWaterElecService") {
        self.zoneId = zoneId
        self.buildId = buildId
        self.floorId = floorId
        self.roomNum = roomNum
        self.roomName = roomName
        self.roomVerify = roomVerify
        self.command = command
    }
}

public enum ElectricityBindOutcome: Sendable, Equatable {
    case success(roomName: String)
    case failed(message: String)
    case unavailable
}

// MARK: - Water

public struct WaterDevice: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}

public struct WaterDeviceStatus: Codable, Sendable, Equatable {
    public var link: Int
    public var gene: Int

    public init(link: Int, gene: Int) {
        self.link = link
        self.gene = gene
    }

    public var offline: Bool { link == 0 }
    public var disabled: Bool { gene == 98 }
    public var available: Bool { link != 0 && gene == 99 }
}

// MARK: - Wash

public struct WashDevice: Codable, Sendable, Equatable, Identifiable {
    public var goodsId: Int
    public var goodsName: String?
    public var orgId: Int
    public var orgName: String?
    public var workStatus: Int
    public var shopId: String?

    public var id: Int { goodsId }
    public var isIdle: Bool { workStatus == 10 }

    public init(goodsId: Int = 0, goodsName: String? = nil, orgId: Int = 0, orgName: String? = nil, workStatus: Int = 0, shopId: String? = nil) {
        self.goodsId = goodsId
        self.goodsName = goodsName
        self.orgId = orgId
        self.orgName = orgName
        self.workStatus = workStatus
        self.shopId = shopId
    }
}

public struct WashMessage: Codable, Sendable, Equatable {
    public var id: Int
    public var content: String?
    public var createTime: String?
    public var read: Int

    public init(id: Int = 0, content: String? = nil, createTime: String? = nil, read: Int = 0) {
        self.id = id
        self.content = content
        self.createTime = createTime
        self.read = read
    }
}

public struct WashMessageOrder: Codable, Sendable, Equatable {
    public var orderNo: String?
    public var goodsCategory: String?
    public var shopName: String?
    public var skuName: String?
    public var goodsName: String?
    public var finishTime: String?

    public init(orderNo: String? = nil, goodsCategory: String? = nil, shopName: String? = nil, skuName: String? = nil, goodsName: String? = nil, finishTime: String? = nil) {
        self.orderNo = orderNo
        self.goodsCategory = goodsCategory
        self.shopName = shopName
        self.skuName = skuName
        self.goodsName = goodsName
        self.finishTime = finishTime
    }
}

public struct WashMessageRow: Codable, Sendable, Equatable {
    public var message: WashMessage?
    public var order: WashMessageOrder?

    public init(message: WashMessage? = nil, order: WashMessageOrder? = nil) {
        self.message = message
        self.order = order
    }
}

public struct WashGoodsDetail: Codable, Sendable, Equatable {
    public var goodsId: Int
    public var name: String?
    public var categoryCode: String?
    public var orgId: Int
    public var orgName: String?
    public var shopId: String?
    public var soldState: Int
    public var payTypes: [Int]?
    public var brandName: String?
    public var serviceTelephone: String?

    public init(
        goodsId: Int = 0,
        name: String? = nil,
        categoryCode: String? = nil,
        orgId: Int = 0,
        orgName: String? = nil,
        shopId: String? = nil,
        soldState: Int = 0,
        payTypes: [Int]? = nil,
        brandName: String? = nil,
        serviceTelephone: String? = nil
    ) {
        self.goodsId = goodsId
        self.name = name
        self.categoryCode = categoryCode
        self.orgId = orgId
        self.orgName = orgName
        self.shopId = shopId
        self.soldState = soldState
        self.payTypes = payTypes
        self.brandName = brandName
        self.serviceTelephone = serviceTelephone
    }
}

public struct WashAddon: Codable, Sendable, Equatable, Identifiable {
    public var goodsId: String
    public var skuId: String
    public var name: String
    public var price: String
    public var feature: String
    public var description: String
    public var copies: Int
    public var checkbox: Bool

    public var id: String { "\(goodsId):\(skuId)" }
    public var isConfigured: Bool { !goodsId.isEmpty && !skuId.isEmpty }

    public init(goodsId: String = "", skuId: String = "", name: String = "", price: String = "", feature: String = "", description: String = "", copies: Int = 1, checkbox: Bool = true) {
        self.goodsId = goodsId
        self.skuId = skuId
        self.name = name
        self.price = price
        self.feature = feature
        self.description = description
        self.copies = copies
        self.checkbox = checkbox
    }
}

public struct WashTimeTier: Sendable, Equatable {
    public var minutes: Int
    public var price: String
    public var enabled: Bool

    public init(minutes: Int, price: String, enabled: Bool) {
        self.minutes = minutes
        self.price = price
        self.enabled = enabled
    }
}

public struct WashSku: Codable, Sendable, Equatable, Identifiable {
    public var skuId: Int
    public var name: String?
    public var feature: String?
    public var price: String?
    public var vipDiscountPrice: String?
    public var discountPrice: String?
    public var unit: String?
    public var stockState: Int?
    public var attach: Int
    public var hasAttachData: Bool
    /// 吹风机、烘干机时长档的原始 JSON。可能是字符串，也可能直接是对象。
    public var extAttr: String?
    /// 出风口能否使用。缺省为可用。
    public var scanAvailable: Bool?

    public var id: Int { skuId }

    public var isAddon: Bool {
        let text = "\(name ?? "") \(feature ?? "") \(unit ?? "")".lowercased()
        return ["消毒", "洗衣液", "洗衣粉", "柔顺", "除菌", "护理"].contains { text.contains($0) }
    }

    public var timeTiers: [WashTimeTier] { washTimeTiers(extAttr: extAttr) }

    public var portAvailable: Bool { washPortAvailable(stockState: stockState, scanAvailable: scanAvailable, extAttr: extAttr) }

    public init(skuId: Int = 0, name: String? = nil, feature: String? = nil, price: String? = nil, vipDiscountPrice: String? = nil, discountPrice: String? = nil, unit: String? = nil, stockState: Int? = nil, attach: Int = 0, hasAttachData: Bool = false, extAttr: String? = nil, scanAvailable: Bool? = nil) {
        self.skuId = skuId
        self.name = name
        self.feature = feature
        self.price = price
        self.vipDiscountPrice = vipDiscountPrice
        self.discountPrice = discountPrice
        self.unit = unit
        self.stockState = stockState
        self.attach = attach
        self.hasAttachData = hasAttachData
        self.extAttr = extAttr
        self.scanAvailable = scanAvailable
    }
}

public struct WashGoodsScan: Codable, Sendable, Equatable {
    public var id: String?
    public var categoryCode: String?
    public var categoryName: String?
    public var type: String?

    public init(id: String? = nil, categoryCode: String? = nil, categoryName: String? = nil, type: String? = nil) {
        self.id = id
        self.categoryCode = categoryCode
        self.categoryName = categoryName
        self.type = type
    }
}

public struct WashCreateTrade: Codable, Sendable, Equatable {
    public var tradeType: Int
    public var tradeNo: String?
    public var orderId: String?

    public init(tradeType: Int = 0, tradeNo: String? = nil, orderId: String? = nil) {
        self.tradeType = tradeType
        self.tradeNo = tradeNo
        self.orderId = orderId
    }
}

public struct WashPrePay: Codable, Sendable, Equatable {
    public var exist: Bool
    public var messageId: String?
    public var gateway: String?
    public var prepayParam: String?

    public init(exist: Bool = false, messageId: String? = nil, gateway: String? = nil, prepayParam: String? = nil) {
        self.exist = exist
        self.messageId = messageId
        self.gateway = gateway
        self.prepayParam = prepayParam
    }
}

public struct WashOrderItem: Codable, Sendable, Equatable, Identifiable {
    public var id: String?
    public var orderNo: String?
    public var orderType: Int
    public var orderStatus: Int
    public var createTime: String?
    public var markPrice: String?
    public var payPrice: String?
    public var machineType: Int
    public var machineName: String?
    public var shopAutoId: Int
    public var shopId: String?
    public var shopName: String?
    public var isBluetooth: Int
    public var markMinutes: Int
    public var machineFunctionName: String?
    public var parentTypeId: String?

    public var stableId: String { orderNo ?? id ?? UUID().uuidString }

    public init(
        id: String? = nil,
        orderNo: String? = nil,
        orderType: Int = 0,
        orderStatus: Int = 0,
        createTime: String? = nil,
        markPrice: String? = nil,
        payPrice: String? = nil,
        machineType: Int = 0,
        machineName: String? = nil,
        shopAutoId: Int = 0,
        shopId: String? = nil,
        shopName: String? = nil,
        isBluetooth: Int = 0,
        markMinutes: Int = 0,
        machineFunctionName: String? = nil,
        parentTypeId: String? = nil
    ) {
        self.id = id
        self.orderNo = orderNo
        self.orderType = orderType
        self.orderStatus = orderStatus
        self.createTime = createTime
        self.markPrice = markPrice
        self.payPrice = payPrice
        self.machineType = machineType
        self.machineName = machineName
        self.shopAutoId = shopAutoId
        self.shopId = shopId
        self.shopName = shopName
        self.isBluetooth = isBluetooth
        self.markMinutes = markMinutes
        self.machineFunctionName = machineFunctionName
        self.parentTypeId = parentTypeId
    }
}

public struct WashOrderPage: Codable, Sendable, Equatable {
    public var total: Int
    public var items: [WashOrderItem]?

    public init(total: Int = 0, items: [WashOrderItem]? = nil) {
        self.total = total
        self.items = items
    }
}

public struct WashOrderLineItem: Codable, Sendable, Equatable {
    public var goodsId: Int
    public var skuId: Int
    public var skuName: String?
    public var realPrice: String?

    public init(goodsId: Int = 0, skuId: Int = 0, skuName: String? = nil, realPrice: String? = nil) {
        self.goodsId = goodsId
        self.skuId = skuId
        self.skuName = skuName
        self.realPrice = realPrice
    }
}

public struct WashOrderDetail: Codable, Sendable, Equatable {
    public var id: String?
    public var orderNo: String?
    public var orderStatus: Int
    public var createTime: String?
    public var completeTime: String?
    public var finishTime: String?
    public var markPrice: String?
    public var payPrice: String?
    public var machineName: String?
    public var machineFunctionName: String?
    public var lineItems: [WashOrderLineItem]?

    public init(
        id: String? = nil,
        orderNo: String? = nil,
        orderStatus: Int = 0,
        createTime: String? = nil,
        completeTime: String? = nil,
        finishTime: String? = nil,
        markPrice: String? = nil,
        payPrice: String? = nil,
        machineName: String? = nil,
        machineFunctionName: String? = nil,
        lineItems: [WashOrderLineItem]? = nil
    ) {
        self.id = id
        self.orderNo = orderNo
        self.orderStatus = orderStatus
        self.createTime = createTime
        self.completeTime = completeTime
        self.finishTime = finishTime
        self.markPrice = markPrice
        self.payPrice = payPrice
        self.machineName = machineName
        self.machineFunctionName = machineFunctionName
        self.lineItems = lineItems
    }
}

public struct WashUserInfo: Codable, Sendable, Equatable {
    public var id: String?
    public var phone: String?
    public var balance: String?

    public init(id: String? = nil, phone: String? = nil, balance: String? = nil) {
        self.id = id
        self.phone = phone
        self.balance = balance
    }
}

private enum WashJSONValue: Decodable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: WashJSONValue])
    case array([WashJSONValue])
    case null

    var object: Any {
        switch self {
        case .string(let value): return value
        case .number(let value): return value
        case .bool(let value): return value
        case .object(let value): return value.mapValues(\.object)
        case .array(let value): return value.map(\.object)
        case .null: return NSNull()
        }
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([String: WashJSONValue].self) {
            self = .object(value)
        } else if let value = try? container.decode([WashJSONValue].self) {
            self = .array(value)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "extAttr")
        }
    }
}

extension KeyedDecodingContainer {
    func flexInt(_ key: Key, fallback: Int = 0) -> Int {
        flexIntOrNil(key) ?? fallback
    }

    func flexIntOrNil(_ key: Key) -> Int? {
        if let value = try? decodeIfPresent(Int.self, forKey: key) { return value }
        if let value = try? decodeIfPresent(Double.self, forKey: key) { return Int(value) }
        if let value = try? decodeIfPresent(Bool.self, forKey: key) { return value ? 1 : 0 }
        if let text = try? decodeIfPresent(String.self, forKey: key) {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if let value = Int(trimmed) { return value }
            if let value = Double(trimmed) { return Int(value) }
        }
        return nil
    }

    func flexString(_ key: Key) -> String? {
        if let text = try? decodeIfPresent(String.self, forKey: key) {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed == "null" { return nil }
            return trimmed
        }
        if let value = try? decodeIfPresent(Int.self, forKey: key) { return String(value) }
        if let value = try? decodeIfPresent(Double.self, forKey: key) {
            if value.rounded() == value { return String(Int(value)) }
            return String(value)
        }
        return nil
    }

    func flexBool(_ key: Key, fallback: Bool = false) -> Bool {
        flexBoolOrNil(key) ?? fallback
    }

    func flexBoolOrNil(_ key: Key) -> Bool? {
        if let value = try? decodeIfPresent(Bool.self, forKey: key) { return value }
        if let value = try? decodeIfPresent(Int.self, forKey: key) { return value != 0 }
        if let text = try? decodeIfPresent(String.self, forKey: key) {
            let normalized = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if ["1", "true", "yes"].contains(normalized) { return true }
            if ["0", "false", "no"].contains(normalized) { return false }
        }
        return nil
    }

    func flexJSONText(_ key: Key) -> String? {
        guard let value = try? decodeIfPresent(WashJSONValue.self, forKey: key) else { return nil }
        switch value {
        case .string(let text):
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        default:
            guard JSONSerialization.isValidJSONObject(value.object),
                  let data = try? JSONSerialization.data(withJSONObject: value.object),
                  let text = String(data: data, encoding: .utf8), !text.isEmpty else { return nil }
            return text
        }
    }

    func flexInts(_ key: Key) -> [Int]? {
        if let values = try? decodeIfPresent([Int].self, forKey: key) { return values }
        if let values = try? decodeIfPresent([String].self, forKey: key) {
            let parsed = values.compactMap { Int($0) }
            return parsed.isEmpty ? nil : parsed
        }
        return nil
    }
}

extension WashDevice {
    enum CodingKeys: String, CodingKey {
        case goodsId, goodsName, orgId, orgName, workStatus, shopId
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            goodsId: c.flexInt(.goodsId),
            goodsName: c.flexString(.goodsName),
            orgId: c.flexInt(.orgId),
            orgName: c.flexString(.orgName),
            workStatus: c.flexInt(.workStatus),
            shopId: c.flexString(.shopId)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(goodsId, forKey: .goodsId)
        try c.encodeIfPresent(goodsName, forKey: .goodsName)
        try c.encode(orgId, forKey: .orgId)
        try c.encodeIfPresent(orgName, forKey: .orgName)
        try c.encode(workStatus, forKey: .workStatus)
        try c.encodeIfPresent(shopId, forKey: .shopId)
    }
}

extension WashGoodsDetail {
    enum CodingKeys: String, CodingKey {
        case goodsId, name, categoryCode, orgId, orgName, shopId, soldState, payTypes, brandName, serviceTelephone
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            goodsId: c.flexInt(.goodsId),
            name: c.flexString(.name),
            categoryCode: c.flexString(.categoryCode),
            orgId: c.flexInt(.orgId),
            orgName: c.flexString(.orgName),
            shopId: c.flexString(.shopId),
            soldState: c.flexInt(.soldState),
            payTypes: c.flexInts(.payTypes),
            brandName: c.flexString(.brandName),
            serviceTelephone: c.flexString(.serviceTelephone)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(goodsId, forKey: .goodsId)
        try c.encodeIfPresent(name, forKey: .name)
        try c.encodeIfPresent(categoryCode, forKey: .categoryCode)
        try c.encode(orgId, forKey: .orgId)
        try c.encodeIfPresent(orgName, forKey: .orgName)
        try c.encodeIfPresent(shopId, forKey: .shopId)
        try c.encode(soldState, forKey: .soldState)
        try c.encodeIfPresent(payTypes, forKey: .payTypes)
        try c.encodeIfPresent(brandName, forKey: .brandName)
        try c.encodeIfPresent(serviceTelephone, forKey: .serviceTelephone)
    }
}

extension WashAddon {
    enum CodingKeys: String, CodingKey {
        case goodsId, skuId, name, price, feature, description, copies, checkbox
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            goodsId: c.flexString(.goodsId) ?? "",
            skuId: c.flexString(.skuId) ?? "",
            name: c.flexString(.name) ?? "",
            price: c.flexString(.price) ?? "",
            feature: c.flexString(.feature) ?? "",
            description: c.flexString(.description) ?? "",
            copies: max(1, c.flexInt(.copies, fallback: 1)),
            checkbox: c.flexBool(.checkbox, fallback: true)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(goodsId, forKey: .goodsId)
        try c.encode(skuId, forKey: .skuId)
        try c.encode(name, forKey: .name)
        try c.encode(price, forKey: .price)
        try c.encode(feature, forKey: .feature)
        try c.encode(description, forKey: .description)
        try c.encode(copies, forKey: .copies)
        try c.encode(checkbox, forKey: .checkbox)
    }
}

extension WashSku {
    enum CodingKeys: String, CodingKey {
        case skuId, name, feature, price, vipDiscountPrice, discountPrice, unit, stockState, attach, hasAttachData, extAttr, scanAvailable
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            skuId: c.flexInt(.skuId),
            name: c.flexString(.name),
            feature: c.flexString(.feature),
            price: c.flexString(.price),
            vipDiscountPrice: c.flexString(.vipDiscountPrice),
            discountPrice: c.flexString(.discountPrice),
            unit: c.flexString(.unit),
            stockState: c.flexIntOrNil(.stockState),
            attach: c.flexInt(.attach),
            hasAttachData: c.flexBool(.hasAttachData),
            extAttr: c.flexJSONText(.extAttr),
            scanAvailable: c.flexBoolOrNil(.scanAvailable)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(skuId, forKey: .skuId)
        try c.encodeIfPresent(name, forKey: .name)
        try c.encodeIfPresent(feature, forKey: .feature)
        try c.encodeIfPresent(price, forKey: .price)
        try c.encodeIfPresent(vipDiscountPrice, forKey: .vipDiscountPrice)
        try c.encodeIfPresent(discountPrice, forKey: .discountPrice)
        try c.encodeIfPresent(unit, forKey: .unit)
        try c.encodeIfPresent(stockState, forKey: .stockState)
        try c.encode(attach, forKey: .attach)
        try c.encode(hasAttachData, forKey: .hasAttachData)
        try c.encodeIfPresent(extAttr, forKey: .extAttr)
        try c.encodeIfPresent(scanAvailable, forKey: .scanAvailable)
    }
}

extension WashOrderItem {
    enum CodingKeys: String, CodingKey {
        case id, orderNo, orderType, orderStatus, createTime, markPrice, payPrice, machineType, machineName
        case shopAutoId, shopId, shopName, isBluetooth, markMinutes, machineFunctionName, parentTypeId
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: c.flexString(.id),
            orderNo: c.flexString(.orderNo),
            orderType: c.flexInt(.orderType),
            orderStatus: c.flexInt(.orderStatus),
            createTime: c.flexString(.createTime),
            markPrice: c.flexString(.markPrice),
            payPrice: c.flexString(.payPrice),
            machineType: c.flexInt(.machineType),
            machineName: c.flexString(.machineName),
            shopAutoId: c.flexInt(.shopAutoId),
            shopId: c.flexString(.shopId),
            shopName: c.flexString(.shopName),
            isBluetooth: c.flexInt(.isBluetooth),
            markMinutes: c.flexInt(.markMinutes),
            machineFunctionName: c.flexString(.machineFunctionName),
            parentTypeId: c.flexString(.parentTypeId)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(id, forKey: .id)
        try c.encodeIfPresent(orderNo, forKey: .orderNo)
        try c.encode(orderType, forKey: .orderType)
        try c.encode(orderStatus, forKey: .orderStatus)
        try c.encodeIfPresent(createTime, forKey: .createTime)
        try c.encodeIfPresent(markPrice, forKey: .markPrice)
        try c.encodeIfPresent(payPrice, forKey: .payPrice)
        try c.encode(machineType, forKey: .machineType)
        try c.encodeIfPresent(machineName, forKey: .machineName)
        try c.encode(shopAutoId, forKey: .shopAutoId)
        try c.encodeIfPresent(shopId, forKey: .shopId)
        try c.encodeIfPresent(shopName, forKey: .shopName)
        try c.encode(isBluetooth, forKey: .isBluetooth)
        try c.encode(markMinutes, forKey: .markMinutes)
        try c.encodeIfPresent(machineFunctionName, forKey: .machineFunctionName)
        try c.encodeIfPresent(parentTypeId, forKey: .parentTypeId)
    }
}

extension WashOrderPage {
    enum CodingKeys: String, CodingKey {
        case total, items
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(total: c.flexInt(.total), items: try c.decodeIfPresent([WashOrderItem].self, forKey: .items))
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(total, forKey: .total)
        try c.encodeIfPresent(items, forKey: .items)
    }
}

extension WashOrderLineItem {
    enum CodingKeys: String, CodingKey {
        case goodsId, skuId, skuName, realPrice
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            goodsId: c.flexInt(.goodsId),
            skuId: c.flexInt(.skuId),
            skuName: c.flexString(.skuName),
            realPrice: c.flexString(.realPrice)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(goodsId, forKey: .goodsId)
        try c.encode(skuId, forKey: .skuId)
        try c.encodeIfPresent(skuName, forKey: .skuName)
        try c.encodeIfPresent(realPrice, forKey: .realPrice)
    }
}

extension WashOrderDetail {
    enum CodingKeys: String, CodingKey {
        case id, orderNo, orderStatus, createTime, completeTime, finishTime
        case markPrice, payPrice, machineName, machineFunctionName, lineItems
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: c.flexString(.id),
            orderNo: c.flexString(.orderNo),
            orderStatus: c.flexInt(.orderStatus),
            createTime: c.flexString(.createTime),
            completeTime: c.flexString(.completeTime),
            finishTime: c.flexString(.finishTime),
            markPrice: c.flexString(.markPrice),
            payPrice: c.flexString(.payPrice),
            machineName: c.flexString(.machineName),
            machineFunctionName: c.flexString(.machineFunctionName),
            lineItems: try c.decodeIfPresent([WashOrderLineItem].self, forKey: .lineItems)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(id, forKey: .id)
        try c.encodeIfPresent(orderNo, forKey: .orderNo)
        try c.encode(orderStatus, forKey: .orderStatus)
        try c.encodeIfPresent(createTime, forKey: .createTime)
        try c.encodeIfPresent(completeTime, forKey: .completeTime)
        try c.encodeIfPresent(finishTime, forKey: .finishTime)
        try c.encodeIfPresent(markPrice, forKey: .markPrice)
        try c.encodeIfPresent(payPrice, forKey: .payPrice)
        try c.encodeIfPresent(machineName, forKey: .machineName)
        try c.encodeIfPresent(machineFunctionName, forKey: .machineFunctionName)
        try c.encodeIfPresent(lineItems, forKey: .lineItems)
    }
}

extension WashCreateTrade {
    enum CodingKeys: String, CodingKey {
        case tradeType, tradeNo, orderId
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            tradeType: c.flexInt(.tradeType),
            tradeNo: c.flexString(.tradeNo),
            orderId: c.flexString(.orderId)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(tradeType, forKey: .tradeType)
        try c.encodeIfPresent(tradeNo, forKey: .tradeNo)
        try c.encodeIfPresent(orderId, forKey: .orderId)
    }
}

extension WashPrePay {
    enum CodingKeys: String, CodingKey {
        case exist, messageId, gateway, prepayParam
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            exist: c.flexBool(.exist),
            messageId: c.flexString(.messageId),
            gateway: c.flexString(.gateway),
            prepayParam: c.flexString(.prepayParam)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(exist, forKey: .exist)
        try c.encodeIfPresent(messageId, forKey: .messageId)
        try c.encodeIfPresent(gateway, forKey: .gateway)
        try c.encodeIfPresent(prepayParam, forKey: .prepayParam)
    }
}

extension WashGoodsScan {
    enum CodingKeys: String, CodingKey {
        case id, categoryCode, categoryName, type
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: c.flexString(.id),
            categoryCode: c.flexString(.categoryCode),
            categoryName: c.flexString(.categoryName),
            type: c.flexString(.type)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(id, forKey: .id)
        try c.encodeIfPresent(categoryCode, forKey: .categoryCode)
        try c.encodeIfPresent(categoryName, forKey: .categoryName)
        try c.encodeIfPresent(type, forKey: .type)
    }
}

extension WashUserInfo {
    enum CodingKeys: String, CodingKey {
        case id, phone, balance
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: c.flexString(.id),
            phone: c.flexString(.phone),
            balance: c.flexString(.balance)
        )
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(id, forKey: .id)
        try c.encodeIfPresent(phone, forKey: .phone)
        try c.encodeIfPresent(balance, forKey: .balance)
    }
}

// MARK: - Update Checker

public struct AppReleaseInfo: Sendable, Equatable {
    public let tagName: String
    public let title: String
    public let body: String
    public let pageUrl: String
    public let publishedAt: String

    public init(tagName: String, title: String, body: String, pageUrl: String, publishedAt: String) {
        self.tagName = tagName
        self.title = title
        self.body = body
        self.pageUrl = pageUrl
        self.publishedAt = publishedAt
    }
}
