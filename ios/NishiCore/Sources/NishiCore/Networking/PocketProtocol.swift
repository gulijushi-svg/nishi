import CommonCrypto
import Foundation
import Security

/// PU 口袋协议。请求形态对照 Scwizard/vibe-pu-lite 的 `lib_api.dart`（MIT）。
/// 校园生活不在这里提供入口。
public enum PocketIdentity {
    public static let schoolName = "郑州师范学院"
    public static let userAgent = "client:Android version:7.1.39 Product:Pixel 6 OsVersion:12"
    public static let device = "app"
    public static let lutBase = "https://apis.pocketuni.net/"
    public static let legacyBase = "https://pocketuni.net"

    public static func isPhone(_ account: String) -> Bool {
        NishiRollout.execute(
            .pocket,
            native: { isPhoneNative(account) },
            generated: { NishiPocket.isPhone(account) }
        )
    }

    internal static func isPhoneNative(_ account: String) -> Bool {
        account.count == 11 && account.hasPrefix("1") && account.allSatisfy(\.isNumber)
    }

    /// 课表学号优先。学习通课表会把手机号写进学号，那种情况改用教务登录账号。
    public static func academicStudentId(scheduleStudentId: String?, teachingAccount: String?) -> String {
        NishiRollout.execute(
            .pocket,
            native: { academicStudentIdNative(scheduleStudentId: scheduleStudentId, teachingAccount: teachingAccount) },
            generated: { NishiPocket.academicStudentId(scheduleStudentId, teachingAccount) }
        )
    }

    private static func academicStudentIdNative(scheduleStudentId: String?, teachingAccount: String?) -> String {
        let fromSchedule = scheduleStudentId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let teaching = teachingAccount?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !fromSchedule.isEmpty && !isPhoneNative(fromSchedule) { return fromSchedule }
        return teaching
    }

    public static func isCampusLife(name: String, code: String = "") -> Bool {
        NishiRollout.execute(
            .pocket,
            native: { isCampusLifeNative(name: name, code: code) },
            generated: { NishiPocket.isCampusLife(name, code) }
        )
    }

    internal static func isCampusLifeNative(name: String, code: String = "") -> Bool {
        name.trimmingCharacters(in: .whitespacesAndNewlines) == "校园生活" || code.trimmingCharacters(in: .whitespacesAndNewlines) == "CampusLife"
    }
}

public struct PocketSchool: Codable, Sendable, Equatable {
    public var id: String
    public var name: String
    public var code: String

    public init(id: String, name: String, code: String = "") {
        self.id = id
        self.name = name
        self.code = code
    }
}

public struct PocketSession: Codable, Sendable, Equatable {
    public var lutToken: String = ""
    public var goId: String = ""
    public var oauthToken: String = ""
    public var oauthSecret: String = ""
    public var uid: String = ""
    public var userName: String = ""
    public var realname: String = ""
    public var avatarUrl: String = ""
    public var schoolGoId: String = ""
    public var schoolCode: String = ""
    public var schoolName: String = PocketIdentity.schoolName

    public var ready: Bool {
        !lutToken.isEmpty && !uid.isEmpty && !schoolGoId.isEmpty && !goId.isEmpty && goId != "0"
    }

    public mutating func clear() {
        self = PocketSession()
    }
}

public struct PocketAccountSnapshot: Sendable, Equatable {
    public var loggedIn: Bool
    public var studentId: String
    public var realname: String
    public var userName: String

    public init(loggedIn: Bool = false, studentId: String = "", realname: String = "", userName: String = "") {
        self.loggedIn = loggedIn
        self.studentId = studentId
        self.realname = realname
        self.userName = userName
    }
}

public struct PocketSmsChallenge: Sendable, Equatable {
    public var phone: String
    public var username: String
    public var sid: String
}

public struct PocketActivity: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var name: String
    public var address: String
    public var startTime: String
    public var endTime: String
    public var statusName: String
    public var credit: String
    public var puAmount: String
    public var joinUserCount: String
    public var allowUserCount: String
}

public struct PocketPage<Item: Sendable>: Sendable {
    public var items: [Item]
    public var count: Int
    public var page: Int
    public var total: Int

    public func hasMore(loaded: Int, lastBatch: Int, limit: Int) -> Bool {
        count > 0 ? loaded < count : lastBatch >= limit && lastBatch > 0
    }
}

public struct PocketActivityDetail: Sendable, Equatable {
    public var id: Int64
    public var name: String
    public var address: String
    public var startTime: String
    public var endTime: String
    public var statusName: String
    public var credit: String
    public var content: String
    public var actionLabel: String
    public var actionEvent: String
    public var actionEnabled: Bool
    public var collected: Bool
    public var ruleName: String
    public var joinStartTime: String = ""
    public var joinEndTime: String = ""
    public var duration: String = ""
    public var allowUserCount: String = ""
    public var joinUserCount: String = ""
    public var signInUserCount: String = ""
    public var signOutUserCount: String = ""
    public var creatorName: String = ""
    public var levelName: String = ""
    public var categoryName: String = ""
    public var needAudit: Bool = false
    public var signInAddress: String = ""
    public var signOutAddress: String = ""
    public var endAtMillis: Int64 = 0
    public var logoUrl: String = ""
    public var pictures: [String] = []
    public var puAmount: String = ""
    public var contact: String = ""
    public var signStartTime: String = ""
    public var signOutStartTime: String = ""
    public var signTypeName: String = ""
    public var signOutRule: String = ""
    public var newsTitle: String = ""
    public var newsContent: String = ""
    public var averageStar: String = ""
    public var joinScope: String = ""
}

public struct PocketNotice: Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var content: String
    public var time: String
    public var author: String
}

public struct PocketMember: Sendable, Equatable, Identifiable {
    public var id: String
    public var name: String
    public var level: String
    public var signName: String
    public var meta: String
}

public struct PocketSignMark: Sendable, Equatable {
    public var title: String
    public var done: Bool
    public var time: String
    public var address: String
    public var remark: String
}

public struct PocketSignRecord: Sendable, Equatable {
    public var marks: [PocketSignMark]
    public var midways: [PocketSignMark]
    public var multi: Bool
    public var multiDone: String
    public var multiTotal: String
}

public struct PocketTribe: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var name: String
    public var typeName: String
    public var college: String
    public var activeNum: String
}

public struct PocketTribeDetail: Sendable, Equatable {
    public var id: Int64
    public var name: String
    public var typeName: String
    public var college: String
    public var intro: String
    public var member: Bool
    public var pending: Bool
}

public struct PocketMessage: Sendable, Equatable, Identifiable {
    public var id: String
    public var kind: String
    public var title: String
    public var content: String
    public var time: String
    public var isUnread: Bool
}

public struct PocketFeed: Sendable, Equatable {
    public var items: [PocketMessage]
    public var more: Bool
}

public struct PocketStats: Sendable, Equatable {
    public var credit: String
    public var cx: String
    public var puAmount: String
    public var signIn: Int
    public var signOut: Int
    public var evaluate: Int

    public init(credit: String = "", cx: String = "", puAmount: String = "", signIn: Int = 0, signOut: Int = 0, evaluate: Int = 0) {
        self.credit = credit
        self.cx = cx
        self.puAmount = puAmount
        self.signIn = signIn
        self.signOut = signOut
        self.evaluate = evaluate
    }
}

public enum PocketError: LocalizedError, Equatable {
    case message(String)
    case auth(String)
    case transient(String)

    public var errorDescription: String? {
        switch self {
        case .message(let text), .auth(let text), .transient(let text):
            return text
        }
    }

    public var isAuth: Bool {
        if case .auth = self { return true }
        return false
    }

    public var isTransient: Bool {
        if case .transient = self { return true }
        return false
    }
}

/// 按键保序合并分页结果，避免偏移翻页出现重复 ID。
public func pocketMergeUnique<T, K: Hashable>(_ existing: [T], with incoming: [T], by key: (T) -> K) -> [T] {
    var seen = Set<K>()
    seen.reserveCapacity(existing.count + incoming.count)
    var out: [T] = []
    out.reserveCapacity(existing.count + incoming.count)
    for item in existing where seen.insert(key(item)).inserted {
        out.append(item)
    }
    for item in incoming where seen.insert(key(item)).inserted {
        out.append(item)
    }
    return out
}

enum PocketSign {
    private static let key: [UInt8] = [
        0x79, 0x79, 0x00, 0x13, 0x05, 0x31, 0x02, 0x2b,
        0x0d, 0x11, 0x0b, 0x09, 0x04, 0x1d, 0x3c, 0x0b,
    ]

    static func xSign(epochSeconds: Int64, echo: String, iv: [UInt8]) -> String {
        let plain = #"{"echo":"\#(echo)","client":"android","timestamp":"\#(epochSeconds)"}"#
        let encrypted = crypt(Data(plain.utf8), iv: iv, operation: CCOperation(kCCEncrypt))
        var combined = Data(iv.prefix(16))
        combined.append(encrypted)
        return combined.base64EncodedString()
    }

    static func open(_ token: String) -> String? {
        guard let raw = Data(base64Encoded: token), raw.count > 16 else { return nil }
        let iv = [UInt8](raw.prefix(16))
        let plain = crypt(raw.dropFirst(16), iv: iv, operation: CCOperation(kCCDecrypt))
        return String(data: plain, encoding: .utf8)
    }

    static func fresh() -> String {
        var iv = [UInt8](repeating: 0, count: 16)
        _ = SecRandomCopyBytes(kSecRandomDefault, iv.count, &iv)
        return xSign(epochSeconds: Int64(Date().timeIntervalSince1970), echo: UUID().uuidString.lowercased(), iv: iv)
    }

    private static func crypt(_ input: Data, iv: [UInt8], operation: CCOperation) -> Data {
        var ivBytes = iv
        var output = [UInt8](repeating: 0, count: input.count + kCCBlockSizeAES128)
        var written: size_t = 0
        let status = key.withUnsafeBytes { keyPtr in
            ivBytes.withUnsafeMutableBytes { ivPtr in
                input.withUnsafeBytes { inputPtr in
                    CCCrypt(
                        operation,
                        CCAlgorithm(kCCAlgorithmAES),
                        CCOptions(kCCOptionPKCS7Padding),
                        keyPtr.baseAddress, key.count,
                        ivPtr.baseAddress,
                        inputPtr.baseAddress, input.count,
                        &output, output.count,
                        &written
                    )
                }
            }
        }
        guard status == kCCSuccess else { return Data() }
        return Data(output.prefix(written))
    }
}

enum PocketJSON {
    static func object(from body: String) -> [String: Any]? {
        guard let data = body.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return object
    }

    static func text(_ value: Any?) -> String {
        guard let value, !(value is NSNull) else { return "" }
        if let text = value as? String { return text }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                return number.boolValue ? "1" : "0"
            }
            let double = number.doubleValue
            if double.rounded() == double, abs(double) < Double(Int64.max) {
                return String(number.int64Value)
            }
            return number.stringValue
        }
        return String(describing: value)
    }

    static func long(_ value: Any?) -> Int64 {
        if let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() {
            return number.int64Value
        }
        return Int64(text(value)) ?? 0
    }

    static func dict(_ value: Any?) -> [String: Any]? {
        value as? [String: Any]
    }

    static func list(_ value: Any?) -> [[String: Any]] {
        (value as? [Any])?.compactMap { $0 as? [String: Any] } ?? []
    }

    /// 报名按钮有时是数组，有时是按 "0"、"1" 编号的对象。
    static func buttonList(_ value: Any?) -> [[String: Any]] {
        if let rows = value as? [Any] {
            return rows.compactMap { $0 as? [String: Any] }
        }
        guard let object = value as? [String: Any] else { return [] }
        return object.keys.sorted { (Int($0) ?? Int.max) < (Int($1) ?? Int.max) }.compactMap { object[$0] as? [String: Any] }
    }

    static func flag(_ value: Any?) -> Bool {
        if let number = value as? NSNumber { return number.boolValue }
        return text(value) == "1" || text(value).lowercased() == "true"
    }
}

func pocketMatchSchool(_ schools: [PocketSchool]) -> PocketSchool? {
    NishiRollout.execute(
        .pocket,
        native: {
            schools.first { $0.name.trimmingCharacters(in: .whitespacesAndNewlines) == PocketIdentity.schoolName }
        },
        generated: {
            let genSchools = schools.map { NishiPocket.PocketSchool(id: $0.id, name: $0.name, code: $0.code) }
            return NishiPocket.matchZhengzhouNormal(genSchools).map { PocketSchool(id: $0.id, name: $0.name, code: $0.code) }
        }
    )
}

func pocketMergeSchoolCodes(_ schools: [PocketSchool], codes: [String: String]) -> [PocketSchool] {
    NishiRollout.execute(
        .pocket,
        native: { pocketMergeSchoolCodesNative(schools, codes: codes) },
        generated: { pocketMergeSchoolCodesGenerated(schools, codes: codes) }
    )
}

private func pocketMergeSchoolCodesNative(_ schools: [PocketSchool], codes: [String: String]) -> [PocketSchool] {
    schools.map { school in
        var copy = school
        copy.code = codes[school.name] ?? ""
        return copy
    }
}

private func pocketMergeSchoolCodesGenerated(_ schools: [PocketSchool], codes: [String: String]) -> [PocketSchool] {
    let genSchools = schools.map { NishiPocket.PocketSchool(id: $0.id, name: $0.name, code: $0.code) }
    let pairs = codes.map { NishiPocket.SchoolCodePair(name: $0.key, code: $0.value) }
    return NishiPocket.mergeSchoolCodes(genSchools, pairs).map { PocketSchool(id: $0.id, name: $0.name, code: $0.code) }
}

private func pocketIsAuthFailure(_ json: [String: Any], message: String) -> Bool {
    let code = PocketJSON.text(json["code"])
    return code == "401" || message.contains("登录已过期") || (code == "00001" && message.contains("认证"))
}

func pocketEnsureOk(_ body: String) throws -> [String: Any] {
    guard let json = PocketJSON.object(from: body) else {
        // 502/网关 HTML 页属于暂时性服务端故障，标为 transient 避免静默重登误删钥匙串密码
        throw PocketError.transient("PU 口袋返回了无法识别的数据")
    }
    let code = PocketJSON.text(json["code"])
    if code == "0" { return json }
    let message = pocketErrorText(json)
    if pocketIsAuthFailure(json, message: message) {
        throw PocketError.auth(message)
    }
    throw PocketError.message(message)
}

func pocketErrorText(_ json: [String: Any]) -> String {
    let code = PocketJSON.text(json["code"])
    let message = PocketJSON.text(json["message"]).nilIfBlank ?? PocketJSON.text(json["msg"])
    if code == "401" || message.contains("Please Login") { return "登录已过期，请重新输入密码" }
    if !message.isEmpty { return message }
    if !code.isEmpty { return "请求失败（\(code)）" }
    return "PU 口袋暂时不可用"
}

func pocketParseSchoolList(_ body: String) throws -> [PocketSchool] {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseSchoolListNative(body) },
        generated: { try pocketParseSchoolListGenerated(body) }
    )
}

private func pocketParseSchoolListGenerated(_ body: String) throws -> [PocketSchool] {
    try pocketCheckGeneratedBody(body)
    return NishiPocket.parseSchoolList(body).map { PocketSchool(id: $0.id, name: $0.name, code: $0.code) }
}

private func pocketParseSchoolListNative(_ body: String) throws -> [PocketSchool] {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    return PocketJSON.list(data["list"]).compactMap { item in
        let name = PocketJSON.text(item["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let id = PocketJSON.text(item["id"]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, !id.isEmpty else { return nil }
        return PocketSchool(id: id, name: name)
    }
}

func pocketParseLegacySchoolCodes(_ body: String) -> [String: String] {
    NishiRollout.execute(
        .pocket,
        native: { pocketParseLegacySchoolCodesNative(body) },
        generated: { pocketParseLegacySchoolCodesGenerated(body) }
    )
}

private func pocketParseLegacySchoolCodesGenerated(_ body: String) -> [String: String] {
    var codes: [String: String] = [:]
    for pair in NishiPocket.parseLegacySchoolCodes(body) {
        codes[pair.name] = pair.code
    }
    return codes
}

private func pocketParseLegacySchoolCodesNative(_ body: String) -> [String: String] {
    let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, let data = trimmed.data(using: .utf8),
          let raw = try? JSONSerialization.jsonObject(with: data) else { return [:] }
    let array: [Any]
    if let list = raw as? [Any] {
        array = list
    } else if let object = raw as? [String: Any] {
        array = (object["content"] as? [Any]) ?? (PocketJSON.dict(object["data"])?["list"] as? [Any]) ?? []
    } else {
        return [:]
    }
    var codes: [String: String] = [:]
    for item in array {
        guard let object = item as? [String: Any] else { continue }
        let name = PocketJSON.text(object["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let code = PocketJSON.text(object["school"]).trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty, !code.isEmpty { codes[name] = code }
    }
    return codes
}

func pocketLoginBody(account: String, password: String, sid: Int64, resolvedUserName: String = "") -> [String: Any] {
    let school = NSNumber(value: sid)
    if PocketIdentity.isPhone(account) {
        return ["sid": school, "device": PocketIdentity.device, "phone": account, "userName": resolvedUserName, "password": password]
    }
    return ["userName": account, "password": password, "sid": school, "device": PocketIdentity.device]
}

func pocketApplyLogin(_ session: inout PocketSession, body: String) throws -> PocketSmsChallenge? {
    let json = try pocketEnsureOk(body)
    let data = PocketJSON.dict(json["data"]) ?? [:]
    if let mobile = PocketJSON.dict(data["mobileLogin"]), !mobile.isEmpty,
       PocketJSON.flag(mobile["needCheck"]) {
        let sid = PocketJSON.text(mobile["sid"]).nilIfBlank ?? session.schoolGoId
        return PocketSmsChallenge(phone: PocketJSON.text(mobile["phone"]), username: PocketJSON.text(mobile["username"]), sid: sid)
    }
    session.lutToken = PocketJSON.text(data["token"])
    let sid = PocketJSON.text(data["sid"]).trimmingCharacters(in: .whitespacesAndNewlines)
    session.goId = sid.isEmpty ? session.schoolGoId : sid
    let old = PocketJSON.dict(data["oldUserInfo"]) ?? [:]
    session.oauthToken = PocketJSON.text(old["oauth_token"])
    session.oauthSecret = PocketJSON.text(old["oauth_token_secret"])
    let base = PocketJSON.dict(data["baseUserInfo"]) ?? [:]
    session.avatarUrl = PocketJSON.text(PocketJSON.dict(base["avatar"])?["url"])
    session.realname = PocketJSON.text(base["realname"])
    session.uid = PocketJSON.text(base["id"])
    session.userName = PocketJSON.text(base["username"])
    if session.uid.isEmpty || session.userName.isEmpty {
        let info = PocketJSON.dict(old["user_info"]) ?? [:]
        if session.uid.isEmpty { session.uid = PocketJSON.text(info["uid"]) }
        if session.userName.isEmpty {
            session.userName = PocketJSON.text(info["user_name"]).nilIfBlank ?? PocketJSON.text(info["username"])
        }
    }
    if session.uid.isEmpty { throw PocketError.message("登录成功但没有返回用户信息") }
    if session.goId.isEmpty || session.goId == "0" { throw PocketError.message("登录成功但没有学校编号") }
    return nil
}

func pocketExtractOauth(_ body: String) -> (String, String)? {
    NishiRollout.execute(
        .pocket,
        native: { pocketExtractOauthNative(body) },
        generated: {
            NishiPocket.extractOauth(body).map { ($0.token, $0.secret) }
        },
        equivalent: { $0?.0 == $1?.0 && $0?.1 == $1?.1 }
    )
}

private func pocketExtractOauthNative(_ body: String) -> (String, String)? {
    let token = body.pocketFirstGroup(#""oauth_token"\s*:\s*"([^"]+)""#) ?? ""
    guard !token.isEmpty else { return nil }
    return (token, body.pocketFirstGroup(#""oauth_token_secret"\s*:\s*"([^"]+)""#) ?? "")
}

func pocketParseActivities(_ body: String) throws -> PocketPage<PocketActivity> {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseActivitiesNative(body) },
        generated: { try pocketParseActivitiesGenerated(body) },
        equivalent: pocketSamePage
    )
}

private func pocketParseActivitiesGenerated(_ body: String) throws -> PocketPage<PocketActivity> {
    try pocketCheckGeneratedBody(body)
    let page = NishiPocket.parseActivities(body, 0)
    return PocketPage(
        items: page.items.map(PocketRolloutBridge.toNativeActivity),
        count: page.count,
        page: page.page,
        total: page.total
    )
}

private func pocketParseActivitiesNative(_ body: String) throws -> PocketPage<PocketActivity> {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let items = PocketJSON.list(data["list"]).compactMap(pocketActivity)
    let meta = pocketPageMeta(data)
    return PocketPage(items: items, count: meta.count, page: meta.page, total: meta.total)
}

func pocketParseActivityDetail(_ body: String, nowMillis: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) throws -> PocketActivityDetail {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseActivityDetailNative(body, nowMillis: nowMillis) },
        generated: { try pocketParseActivityDetailGenerated(body, nowMillis: nowMillis) }
    )
}

private func pocketParseActivityDetailGenerated(_ body: String, nowMillis: Int64) throws -> PocketActivityDetail {
    try pocketCheckGeneratedBody(body)
    guard let detail = NishiPocket.parseActivityDetail(body, nowMillis) else {
        throw PocketError.transient("PU 口袋返回了无法识别的数据")
    }
    return PocketRolloutBridge.toNativeActivityDetail(detail)
}

private func pocketParseActivityDetailNative(_ body: String, nowMillis: Int64) throws -> PocketActivityDetail {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let base = PocketJSON.dict(data["baseInfo"]) ?? data
    let userStatus = PocketJSON.dict(data["userStatus"]) ?? [:]
    let joinInfo = PocketJSON.dict(data["joinInfo"]) ?? [:]
    let joinState = PocketJSON.dict(data["joinStatus"]) ?? [:]
    let buttons = PocketJSON.buttonList(data["buttonInfo"])
    var collectEvent = ""
    var actionName = ""
    var actionEvent: String?
    for button in buttons {
        let event = PocketJSON.text(button["event"])
        if event == "collect" || event == "cancelCollect" {
            collectEvent = event
        } else if actionEvent == nil {
            actionEvent = event
            actionName = PocketJSON.text(button["name"])
        }
    }
    let hasJoin = PocketJSON.text(userStatus["hasJoin"]) == "1"
    let hasSignIn = PocketJSON.text(userStatus["hasSignIn"]) == "1"
    let hasSignOut = PocketJSON.text(userStatus["hasSignOut"]) == "1"
    let statusCode = Int(PocketJSON.long(joinState["joinStatus"]))
    let action: (String, String, Bool)
    if let actionEvent {
        let enabled = !actionEvent.isEmpty
        action = (actionName.nilIfBlank ?? (enabled ? "确定" : "暂不可操作"), actionEvent, enabled)
    } else if hasJoin {
        let label: String
        if statusCode == 1 { label = "已报名 · 审核中" }
        else if statusCode == 3 { label = "已报名 · 签到流程中" }
        else if hasSignOut { label = "已报名 · 已签退" }
        else if hasSignIn { label = "已报名 · 已签到" }
        else { label = "已报名" }
        action = (label, "", false)
    } else if PocketJSON.text(joinInfo["event"]) == "join" {
        action = pocketJoinWindow(base, nowMillis: nowMillis)
    } else {
        let fallback = buttons.count > 1 ? PocketJSON.text(buttons[1]["name"]) : ""
        action = (fallback.nilIfBlank ?? "报名未开始", "", false)
    }
    let id = PocketJSON.long(base["id"]).nonZero ?? PocketJSON.long(data["id"])
    let startTime = PocketJSON.text(base["startTime"])
    let endTime = PocketJSON.text(base["endTime"])
    let facts = pocketDetailFacts(base: base, data: data)
    return PocketActivityDetail(
        id: id,
        name: PocketJSON.text(base["name"]).nilIfBlank ?? "活动",
        address: PocketJSON.text(base["address"]),
        startTime: startTime,
        endTime: endTime,
        statusName: PocketJSON.text(base["statusName"]),
        credit: PocketJSON.text(base["credit"]),
        content: facts.content,
        actionLabel: action.0,
        actionEvent: action.1,
        actionEnabled: action.2,
        collected: collectEvent == "cancelCollect",
        ruleName: PocketJSON.text(joinState["ruleName"]),
        joinStartTime: PocketJSON.text(base["joinStartTime"]),
        joinEndTime: PocketJSON.text(base["joinEndTime"]),
        duration: pocketActivityDuration(startTime, endTime),
        allowUserCount: PocketJSON.text(base["allowUserCount"]).nilIfBlank ?? "0",
        joinUserCount: PocketJSON.text(base["joinUserCount"]).nilIfBlank ?? "0",
        signInUserCount: PocketJSON.text(base["signInUserCount"]).nilIfBlank ?? "0",
        signOutUserCount: PocketJSON.text(base["signOutUserCount"]).nilIfBlank ?? "0",
        creatorName: facts.creatorName,
        levelName: PocketJSON.text(base["levelName"]),
        categoryName: PocketJSON.text(base["categoryName"]),
        needAudit: PocketJSON.text(base["joinType"]) == "2",
        signInAddress: facts.signInAddress,
        signOutAddress: PocketJSON.text(base["signOutAddress"]),
        endAtMillis: pocketParseTime(endTime) ?? 0,
        logoUrl: facts.logoUrl,
        pictures: facts.pictures,
        puAmount: facts.puAmount,
        contact: facts.contact,
        signStartTime: facts.signStartTime,
        signOutStartTime: facts.signOutStartTime,
        signTypeName: facts.signTypeName,
        signOutRule: facts.signOutRule,
        newsTitle: facts.newsTitle,
        newsContent: facts.newsContent,
        averageStar: facts.averageStar,
        joinScope: facts.joinScope
    )
}

struct PocketDetailFacts {
    var content = ""
    var logoUrl = ""
    var pictures: [String] = []
    var creatorName = ""
    var signInAddress = ""
    var puAmount = ""
    var contact = ""
    var signStartTime = ""
    var signOutStartTime = ""
    var signTypeName = ""
    var signOutRule = ""
    var newsTitle = ""
    var newsContent = ""
    var averageStar = ""
    var joinScope = ""
}

func pocketDetailFacts(base: [String: Any], data: [String: Any]) -> PocketDetailFacts {
    let rawDescription = PocketJSON.text(base["description"])
    let rawContent = PocketJSON.text(base["content"])
    let plainDescription = pocketPlainText(rawDescription)
    let plainContent = pocketPlainText(rawContent)
    let logoUrl = pocketMediaUrl(PocketJSON.text(base["logo"]).nilIfBlank ?? PocketJSON.text(base["cover"]))
    let place = PocketJSON.text(base["signInAddress"]).nilIfBlank ?? PocketJSON.text(base["signPlace"])
    let radius = PocketJSON.long(base["signRadius"])
    let news = PocketJSON.dict(data["newsInfo"]) ?? [:]
    let phone = pocketPhone(PocketJSON.text(base["contactPhone"]))
    let needSignOut = PocketJSON.text(base["needSignOut"])
    var facts = PocketDetailFacts()
    facts.content = plainDescription.count >= plainContent.count ? plainDescription : plainContent
    facts.logoUrl = logoUrl
    var seen = Set<String>()
    facts.pictures = (pocketImageUrls(rawDescription) + pocketImageUrls(rawContent)).filter { $0 != logoUrl && seen.insert($0).inserted }
    facts.creatorName = PocketJSON.text(base["creatorName"]).nilIfBlank
        ?? PocketJSON.text(base["sponsor"]).nilIfBlank
        ?? PocketJSON.text(PocketJSON.dict(base["szDetail"])?["sponsor"])
    if place.isEmpty {
        facts.signInAddress = ""
    } else if radius > 0 {
        facts.signInAddress = "\(place)（\(radius)米内）"
    } else {
        facts.signInAddress = place
    }
    facts.puAmount = pocketAmount(base["puAmount"])
    facts.contact = [PocketJSON.text(base["contact"]), phone].filter { !$0.isEmpty }.joined(separator: " · ")
    facts.signStartTime = PocketJSON.text(base["signStartTime"])
    facts.signOutStartTime = PocketJSON.text(base["signOutStartTime"])
    facts.signTypeName = pocketSignTypeName(base["signType"])
    if needSignOut.isEmpty {
        facts.signOutRule = ""
    } else if PocketJSON.flag(base["needSignOut"]) {
        facts.signOutRule = "需要签退"
    } else {
        facts.signOutRule = "无需签退"
    }
    facts.newsTitle = PocketJSON.text(news["title"])
    facts.newsContent = pocketPlainText(PocketJSON.text(news["content"]))
    facts.averageStar = pocketAmount(PocketJSON.dict(data["evaluateInfo"])?["averageStar"])
    facts.joinScope = [
        pocketNamedList(base["allowCollege"]),
        pocketNamedList(base["allowYear"], allowPureYear: true),
        pocketNamedList(base["allowTribe"]),
    ]
        .filter { !$0.isEmpty }
        .joined(separator: " · ")
    return facts
}

func pocketMediaUrl(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed.hasPrefix("https://") || trimmed.hasPrefix("http://") else { return "" }
    return trimmed.replacingOccurrences(of: "://img.pocketuni.net//", with: "://img.pocketuni.net/")
}

func pocketImageUrls(_ raw: String) -> [String] {
    guard let regex = try? NSRegularExpression(pattern: "<img\\b[^>]*?\\bsrc\\s*=\\s*[\"']([^\"']+)[\"']", options: .caseInsensitive) else { return [] }
    let range = NSRange(raw.startIndex..., in: raw)
    return regex.matches(in: raw, range: range).compactMap { match in
        guard let span = Range(match.range(at: 1), in: raw) else { return nil }
        let url = pocketMediaUrl(String(raw[span]))
        return url.isEmpty ? nil : url
    }
}

func pocketAmount(_ value: Any?) -> String {
    let text = PocketJSON.text(value).trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty || text == "0" || text == "0.0" || text == "0.00" { return "" }
    return text
}

func pocketPhone(_ raw: String) -> String {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    return text.contains(where: \.isNumber) ? text : ""
}

func pocketSignTypeName(_ value: Any?) -> String {
    switch PocketJSON.long(value) {
    case 1: return "扫码签到"
    case 2: return "定位签到"
    default: return ""
    }
}

func pocketNamedList(_ value: Any?, allowPureYear: Bool = false) -> String {
    guard let items = value as? [Any] else { return "" }
    var names: [String] = []
    for item in items {
        let rawName: String
        if let object = item as? [String: Any] {
            rawName = (PocketJSON.text(object["name"]).nilIfBlank ?? PocketJSON.text(object["title"]))
                .trimmingCharacters(in: .whitespacesAndNewlines)
        } else if let text = item as? String {
            rawName = text.trimmingCharacters(in: .whitespacesAndNewlines)
        } else if allowPureYear, let number = item as? NSNumber {
            rawName = PocketJSON.text(number).trimmingCharacters(in: .whitespacesAndNewlines)
        } else {
            continue
        }
        guard !rawName.isEmpty, rawName != "全部" else { continue }
        let formatted: String
        if rawName.allSatisfy(\.isNumber) {
            guard allowPureYear, let year = Int(rawName), (2000...2099).contains(year) else { continue }
            formatted = "\(year)级"
        } else {
            formatted = rawName
        }
        if !names.contains(formatted) { names.append(formatted) }
    }
    return names.joined(separator: "、")
}

func pocketActivityDuration(_ start: String, _ end: String) -> String {
    guard let from = pocketParseTime(start), let to = pocketParseTime(end) else { return "" }
    let minutes = (to - from) / 60_000
    guard minutes > 0 else { return "" }
    let hours = minutes / 60
    let rest = minutes % 60
    return (hours > 0 ? "\(hours)小时" : "") + (rest > 0 ? "\(rest)分" : "")
}

public func pocketCountdownText(endAtMillis: Int64, nowMillis: Int64) -> String {
    NishiRollout.execute(
        .pocket,
        native: { pocketCountdownTextNative(endAtMillis: endAtMillis, nowMillis: nowMillis) },
        generated: { NishiPocket.countdownText(endAtMillis, nowMillis) }
    )
}

private func pocketCountdownTextNative(endAtMillis: Int64, nowMillis: Int64) -> String {
    guard endAtMillis > 0 else { return "" }
    let diff = endAtMillis - nowMillis
    guard diff > 0 else { return "活动已结束" }
    let total = diff / 1000
    let days = total / 86_400
    let hours = (total % 86_400) / 3_600
    let minutes = (total % 3_600) / 60
    let seconds = total % 60
    func two(_ value: Int64) -> String { value < 10 ? "0\(value)" : "\(value)" }
    return "\(days)天 \(two(hours)):\(two(minutes)):\(two(seconds))"
}

public func pocketPlaceText(line: String = "", parts: [String]) -> String {
    NishiRollout.execute(
        .pocket,
        native: { pocketPlaceTextNative(line: line, parts: parts) },
        generated: { pocketPlaceTextGenerated(line: line, parts: parts) }
    )
}

private func pocketPlaceTextGenerated(line: String, parts: [String]) -> String {
    guard parts.count <= 5 else { return pocketPlaceTextNative(line: line, parts: parts) }
    let p: (Int) -> String = { $0 < parts.count ? parts[$0] : "" }
    return NishiPocket.pocketPlaceText(
        NishiPocket.PocketPlace(line: line, admin: p(0), locality: p(1), district: p(2), street: p(3), name: p(4))
    )
}

private func pocketPlaceTextNative(line: String = "", parts: [String]) -> String {
    let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if !trimmed.isEmpty { return trimmed }
    var seen = Set<String>()
    return parts
        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty && seen.insert($0).inserted }
        .joined()
}

func pocketParseNotices(_ body: String) throws -> PocketPage<PocketNotice> {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseNoticesNative(body) },
        generated: { try pocketParseNoticesGenerated(body) },
        equivalent: pocketSamePage
    )
}

private func pocketParseNoticesGenerated(_ body: String) throws -> PocketPage<PocketNotice> {
    try pocketCheckGeneratedBody(body)
    let page = NishiPocket.parseNotices(body, 0)
    return PocketPage(
        items: page.items.map { PocketNotice(id: $0.id, title: $0.title, content: $0.content, time: $0.time, author: $0.author) },
        count: page.count,
        page: page.page,
        total: page.total
    )
}

private func pocketParseNoticesNative(_ body: String) throws -> PocketPage<PocketNotice> {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let items = PocketJSON.list(data["list"]).enumerated().map { index, item in
        let title = PocketJSON.text(item["title"]).nilIfBlank ?? "公告"
        let time = PocketJSON.text(item["createdAt"])
        let creater = item["creater"]
        let author: String
        if let object = creater as? [String: Any] {
            author = PocketJSON.text(object["realname"]).nilIfBlank ?? PocketJSON.text(object["name"])
        } else {
            author = PocketJSON.text(creater).nilIfBlank ?? PocketJSON.text(item["realname"])
        }
        return PocketNotice(
            id: PocketJSON.text(item["id"]).nilIfBlank ?? "\(title)-\(time)-\(index)",
            title: title,
            content: pocketPlainText(PocketJSON.text(item["content"])),
            time: time,
            author: author
        )
    }
    let meta = pocketPageMeta(data)
    return PocketPage(items: items, count: meta.count, page: meta.page, total: meta.total)
}

func pocketParseMembers(_ body: String) throws -> PocketPage<PocketMember> {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseMembersNative(body) },
        generated: { try pocketParseMembersGenerated(body) },
        equivalent: pocketSamePage
    )
}

private func pocketParseMembersGenerated(_ body: String) throws -> PocketPage<PocketMember> {
    try pocketCheckGeneratedBody(body)
    let page = NishiPocket.parseMembers(body, 0)
    return PocketPage(
        items: page.items.map { PocketMember(id: $0.id, name: $0.name, level: $0.level, signName: $0.signName, meta: $0.meta) },
        count: page.count,
        page: page.page,
        total: page.total
    )
}

private func pocketParseMembersNative(_ body: String) throws -> PocketPage<PocketMember> {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let items = PocketJSON.list(data["list"]).enumerated().map { index, item in
        let name = PocketJSON.text(item["realname"]).nilIfBlank ?? "同学"
        let major = PocketJSON.text(item["major"]).nilIfBlank ?? PocketJSON.text(item["college"])
        let meta = [PocketJSON.text(item["class"]), major].filter { !$0.isEmpty }.joined(separator: " · ")
        return PocketMember(
            id: PocketJSON.text(item["uid"]).nilIfBlank ?? PocketJSON.text(item["id"]).nilIfBlank ?? "\(name)-\(index)",
            name: name,
            level: PocketJSON.text(item["level"]),
            signName: PocketJSON.text(item["signName"]),
            meta: meta
        )
    }
    let meta = pocketPageMeta(data)
    return PocketPage(items: items, count: meta.count, page: meta.page, total: meta.total)
}

func pocketParseSignRecord(_ body: String) throws -> PocketSignRecord {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseSignRecordNative(body) },
        generated: { try pocketParseSignRecordGenerated(body) }
    )
}

private func pocketParseSignRecordGenerated(_ body: String) throws -> PocketSignRecord {
    try pocketCheckGeneratedBody(body)
    guard let g = NishiPocket.parseSignRecord(body) else {
        throw PocketError.transient("PU 口袋返回了无法识别的数据")
    }
    return PocketSignRecord(
        marks: g.marks.map { PocketSignMark(title: $0.title, done: $0.done, time: $0.time, address: $0.address, remark: $0.remark) },
        midways: g.midways.map { PocketSignMark(title: $0.title, done: $0.done, time: $0.time, address: $0.address, remark: $0.remark) },
        multi: g.multi,
        multiDone: g.multiDone,
        multiTotal: g.multiTotal
    )
}

private func pocketParseSignRecordNative(_ body: String) throws -> PocketSignRecord {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    func mark(_ title: String, _ flag: String, _ time: String, _ address: String, _ remark: String) -> PocketSignMark {
        PocketSignMark(
            title: title,
            done: PocketJSON.flag(data[flag]),
            time: PocketJSON.text(data[time]),
            address: PocketJSON.text(data[address]),
            remark: PocketJSON.text(data[remark])
        )
    }
    let midways = PocketJSON.flag(data["isMidSign"]) ? PocketJSON.list(data["midSignList"]).map { item in
        PocketSignMark(
            title: PocketJSON.text(item["name"]).nilIfBlank ?? PocketJSON.text(item["title"]).nilIfBlank ?? PocketJSON.text(item["remark"]).nilIfBlank ?? "中途签到",
            done: true,
            time: PocketJSON.text(item["createdAt"]).nilIfBlank ?? PocketJSON.text(item["time"]),
            address: PocketJSON.text(item["address"]),
            remark: ""
        )
    } : []
    return PocketSignRecord(
        marks: [
            mark("签到", "isSignIn", "signInTime", "signInAddress", "signInRemark"),
            mark("签退", "isSignOut", "signOutTime", "signOutAddress", "signOutRemark"),
        ],
        midways: midways,
        multi: PocketJSON.flag(data["multiSign"]),
        multiDone: PocketJSON.text(data["multiSignOkCount"]).nilIfBlank ?? "0",
        multiTotal: PocketJSON.text(data["multiSignCount"]).nilIfBlank ?? "0"
    )
}

func pocketParseTribes(_ body: String) throws -> PocketPage<PocketTribe> {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseTribesNative(body) },
        generated: { try pocketParseTribesGenerated(body) },
        equivalent: pocketSamePage
    )
}

private func pocketParseTribesGenerated(_ body: String) throws -> PocketPage<PocketTribe> {
    try pocketCheckGeneratedBody(body)
    let page = NishiPocket.parseTribes(body, 0)
    return PocketPage(
        items: page.items.map { PocketTribe(id: $0.id, name: $0.name, typeName: $0.typeName, college: $0.college, activeNum: $0.activeNum) },
        count: page.count,
        page: page.page,
        total: page.total
    )
}

private func pocketParseTribesNative(_ body: String) throws -> PocketPage<PocketTribe> {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let items: [PocketTribe] = PocketJSON.list(data["list"]).compactMap { item in
        let id = PocketJSON.long(item["id"])
        guard id != 0 else { return nil }
        return PocketTribe(
            id: id,
            name: PocketJSON.text(item["name"]).nilIfBlank ?? "部落",
            typeName: PocketJSON.text(item["typeName"]),
            college: PocketJSON.text(item["college"]),
            activeNum: PocketJSON.text(item["activeNum"])
        )
    }
    let meta = pocketPageMeta(data)
    return PocketPage(items: items, count: meta.count, page: meta.page, total: meta.total)
}

func pocketParseTribeDetail(infoBody: String, joinBody: String?) throws -> PocketTribeDetail {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseTribeDetailNative(infoBody: infoBody, joinBody: joinBody) },
        generated: { try pocketParseTribeDetailGenerated(infoBody: infoBody, joinBody: joinBody) }
    )
}

private func pocketParseTribeDetailGenerated(infoBody: String, joinBody: String?) throws -> PocketTribeDetail {
    try pocketCheckGeneratedBody(infoBody)
    guard let g = NishiPocket.parseTribeDetail(infoBody, joinBody) else {
        throw PocketError.transient("PU 口袋返回了无法识别的数据")
    }
    return PocketTribeDetail(
        id: g.id,
        name: g.name,
        typeName: g.typeName,
        college: g.college,
        intro: g.intro,
        member: g.member,
        pending: g.pending
    )
}

private func pocketParseTribeDetailNative(infoBody: String, joinBody: String?) throws -> PocketTribeDetail {
    let info = PocketJSON.dict(try pocketEnsureOk(infoBody)["data"]) ?? [:]
    let join = joinBody.flatMap(PocketJSON.object)
    let pending = join != nil && PocketJSON.text(join?["code"]) == "0" && PocketJSON.dict(join?["data"]) != nil
    let member = PocketJSON.text(info["joinStatus"]) == "3"
    let intro = ["intro", "description", "content", "remark"]
        .compactMap { PocketJSON.text(info[$0]).nilIfBlank }
        .first ?? ""
    return PocketTribeDetail(
        id: PocketJSON.long(info["id"]),
        name: PocketJSON.text(info["name"]).nilIfBlank ?? "部落",
        typeName: PocketJSON.text(info["typeName"]),
        college: PocketJSON.text(info["college"]),
        intro: pocketPlainText(intro),
        member: member,
        pending: pending && !member
    )
}

func pocketParseStats(_ body: String) throws -> PocketStats {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseStatsNative(body) },
        generated: { try pocketParseStatsGenerated(body) }
    )
}

private func pocketParseStatsGenerated(_ body: String) throws -> PocketStats {
    try pocketCheckGeneratedBody(body)
    let g = NishiPocket.parseStatsOverview(body)
    return PocketStats(credit: g.credit, cx: g.cx, puAmount: g.puAmount, signIn: g.signIn, signOut: g.signOut, evaluate: g.evaluate)
}

private func pocketParseStatsNative(_ body: String) throws -> PocketStats {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    return PocketStats(credit: PocketJSON.text(data["credit"]), cx: PocketJSON.text(data["cx"]), puAmount: PocketJSON.text(data["puAmount"]))
}

func pocketParseTodoCount(_ body: String) throws -> Int {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketParseTodoCountNative(body) },
        generated: { try pocketParseTodoCountGenerated(body) }
    )
}

private func pocketParseTodoCountGenerated(_ body: String) throws -> Int {
    try pocketCheckGeneratedBody(body)
    return NishiPocket.parseTodoCount(body)
}

private func pocketParseTodoCountNative(_ body: String) throws -> Int {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    if let info = PocketJSON.dict(data["pageInfo"]), info["count"] != nil {
        return Int(PocketJSON.long(info["count"]))
    }
    return PocketJSON.list(data["list"]).count
}

func pocketMergeMessages(system body: String, school schoolBody: String) throws -> PocketFeed {
    try NishiRollout.executeThrowing(
        .pocket,
        native: { try pocketMergeMessagesNative(system: body, school: schoolBody) },
        generated: { try pocketMergeMessagesGenerated(system: body, school: schoolBody) }
    )
}

private func pocketMergeMessagesGenerated(system body: String, school schoolBody: String) throws -> PocketFeed {
    switch NishiPocket.mergeMessages(body, schoolBody) {
    case .ok(let feed):
        return PocketFeed(
            items: feed.items.map {
                PocketMessage(id: $0.key, kind: $0.kind, title: $0.title, content: $0.content, time: $0.time, isUnread: !$0.serverRead)
            },
            more: feed.more
        )
    case .failed(let error):
        throw PocketRolloutBridge.toNativeError(error)
    }
}

private func pocketMergeMessagesNative(system body: String, school schoolBody: String) throws -> PocketFeed {
    let systemRaw = PocketJSON.object(from: body)
    let schoolRaw = PocketJSON.object(from: schoolBody)
    let system = systemRaw.flatMap { PocketJSON.text($0["code"]) == "0" ? $0 : nil }
    let school = schoolRaw.flatMap { PocketJSON.text($0["code"]) == "0" ? $0 : nil }
    if system == nil && school == nil {
        for raw in [systemRaw, schoolRaw].compactMap({ $0 }) {
            let message = pocketErrorText(raw)
            if pocketIsAuthFailure(raw, message: message) {
                throw PocketError.auth(message)
            }
        }
        guard let raw = systemRaw ?? schoolRaw else {
            throw PocketError.transient("消息暂时不可用")
        }
        throw PocketError.message(pocketErrorText(raw))
    }
    var items: [PocketMessage] = []
    var more = false
    if let system {
        let data = PocketJSON.dict(system["data"]) ?? [:]
        for item in PocketJSON.list(data["list"]) {
            let code = PocketJSON.text(item["code"])
            let time = PocketJSON.text(item["createdAt"])
            let title = PocketJSON.text(item["title"])
            items.append(PocketMessage(
                id: "sys:\(code):\(time):\(title)",
                kind: "sys",
                title: title.nilIfBlank ?? "系统通知",
                content: pocketPlainText(PocketJSON.text(item["content"])),
                time: time,
                isUnread: PocketJSON.text(item["isRead"]) == "1"
            ))
        }
        more = more || pocketPageHasMore(data)
    }
    if let school {
        let data = PocketJSON.dict(school["data"]) ?? [:]
        let list = PocketJSON.list(data["msgList"]).nilIfEmpty ?? PocketJSON.list(data["list"])
        for (index, item) in list.enumerated() {
            let id = PocketJSON.text(item["id"])
            let time = PocketJSON.text(item["updatedAt"]).nilIfBlank ?? PocketJSON.text(item["createdAt"])
            let title = PocketJSON.text(item["title"])
            let unread = item["isRead"] != nil ? PocketJSON.text(item["isRead"]) == "1" : false
            items.append(PocketMessage(
                id: "sch:" + (id.nilIfBlank ?? "\(title):\(time):\(index)"),
                kind: "school",
                title: title.nilIfBlank ?? "校内通知",
                content: pocketPlainText(PocketJSON.text(item["content"]).nilIfBlank ?? PocketJSON.text(item["shortX"])),
                time: time,
                isUnread: unread
            ))
        }
        more = more || pocketPageHasMore(data)
    }
    items.sort { $0.time > $1.time }
    return PocketFeed(items: pocketMergeUnique([], with: items, by: \.id), more: more)
}

func pocketParseEntries(_ body: String) -> [(name: String, code: String)] {
    NishiRollout.execute(
        .pocket,
        native: { pocketParseEntriesNative(body) },
        generated: { pocketParseEntriesGenerated(body) },
        equivalent: pocketSameEntries
    )
}

private func pocketParseEntriesGenerated(_ body: String) -> [(name: String, code: String)] {
    NishiPocket.parseEntries(body).map { (name: $0.name, code: $0.code) }
}

private func pocketSameEntries(_ lhs: [(name: String, code: String)], _ rhs: [(name: String, code: String)]) -> Bool {
    guard lhs.count == rhs.count else { return false }
    for (a, b) in zip(lhs, rhs) where a.name != b.name || a.code != b.code {
        return false
    }
    return true
}

private func pocketParseEntriesNative(_ body: String) -> [(name: String, code: String)] {
    guard let content = PocketJSON.object(from: body)?["content"] else { return [] }
    return PocketJSON.list(content).compactMap { item in
        let name = PocketJSON.text(item["name"])
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let code = PocketJSON.text(item["code"])
        guard !PocketIdentity.isCampusLifeNative(name: name, code: code) else { return nil }
        return (name, code)
    }
}

public enum PocketLinks {
    private static let embeddedUrlRegex = try? NSRegularExpression(
        pattern: #"(?:https?://h5\.pocketuni\.net|puapp://pocketuni\.net|nishi://pocket|xyhui://)[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+"#,
        options: [.caseInsensitive]
    )

    public static let webHosts = ["pocketuni.net", "mobile.pocketuni.net", "class.pocketuni.net", "h5.pocketuni.net"]
    public static func isTrustedWebUrl(_ raw: String?) -> Bool {
        NishiRollout.execute(
            .pocket,
            native: { isTrustedWebUrlNative(raw) },
            generated: { NishiPocket.isTrustedWebUrl(raw) }
        )
    }

    private static func isTrustedWebUrlNative(_ raw: String?) -> Bool {
        let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !text.isEmpty, let components = URLComponents(string: text) else { return false }
        let scheme = components.scheme?.lowercased() ?? ""
        var host = components.host?.lowercased() ?? ""
        while host.hasSuffix(".") { host.removeLast() }
        guard scheme == "https", components.user == nil, components.password == nil,
              components.port == nil || components.port == 443 else { return false }
        return webHosts.contains(host)
    }

    /// 从整段聊天/分享文案或纯链接中提取活动编号。
    public static func extractActivityId(_ raw: String?) -> Int64? {
        NishiRollout.execute(
            .pocket,
            native: { extractActivityIdNative(raw) },
            generated: { NishiPocket.extractActivityId(raw) }
        )
    }

    private static func extractActivityIdNative(_ raw: String?) -> Int64? {
        let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !text.isEmpty else { return nil }
        if let direct = activityIdNative(text) { return direct }
        guard let regex = embeddedUrlRegex else { return nil }
        let nsRange = NSRange(text.startIndex..., in: text)
        let trimChars = CharacterSet(charactersIn: ".,;!?。，；！？")
        for match in regex.matches(in: text, range: nsRange) {
            guard let range = Range(match.range, in: text) else { continue }
            let candidate = String(text[range]).trimmingCharacters(in: trimChars)
            if let id = activityIdNative(candidate) { return id }
        }
        return nil
    }

    public static func activityId(_ raw: String?) -> Int64? {
        NishiRollout.execute(
            .pocket,
            native: { activityIdNative(raw) },
            generated: { NishiPocket.activityId(raw) }
        )
    }

    internal static func activityIdNative(_ raw: String?) -> Int64? {
        let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !text.isEmpty, let components = URLComponents(string: text) else { return nil }
        let scheme = components.scheme?.lowercased() ?? ""
        let host = components.host?.lowercased() ?? ""
        switch scheme {
        case "https", "http":
            guard host == "h5.pocketuni.net" else { return nil }
            return pocketActivityIdFromH5(components)
        case "puapp":
            guard host == "pocketuni.net", pocketIsSharePath(components.path) else { return nil }
            if let ext = pocketQueryValue(components.queryItems, named: "ExtPar"),
               let id = pocketActivityIdFromExtPar(ext) {
                return id
            }
            if let param = pocketQueryValue(components.queryItems, named: "param"),
               let id = pocketActivityIdFromParam(param) {
                return id
            }
            return pocketPositiveId(pocketQueryValue(components.queryItems, named: "activityId"))
        case "nishi":
            guard host == "pocket" else { return nil }
            return pocketActivityIdFromNishi(components)
        case "xyhui":
            guard host == "activity" || host == "event" else { return nil }
            let firstSegment = components.path.split(separator: "/").first.map(String.init)
            return pocketPositiveId(firstSegment)
        default:
            return nil
        }
    }
}

private func pocketActivityIdFromH5(_ components: URLComponents) -> Int64? {
    if pocketIsActivityPath(components.path) {
        return pocketPositiveId(pocketQueryValue(components.queryItems, named: "activityId"))
    }
    guard let fragment = components.fragment?.trimmingCharacters(in: .whitespacesAndNewlines), !fragment.isEmpty else {
        return nil
    }
    let parts = fragment.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    guard pocketIsActivityPath(String(parts[0])), parts.count == 2 else { return nil }
    let fragComponents = URLComponents(string: "https://h5.pocketuni.net/?" + parts[1])
    return pocketPositiveId(pocketQueryValue(fragComponents?.queryItems, named: "activityId"))
}

private func pocketActivityIdFromNishi(_ components: URLComponents) -> Int64? {
    if let direct = pocketPositiveId(pocketQueryValue(components.queryItems, named: "activityId")) {
        return direct
    }
    let parts = components.path.split(separator: "/").map(String.init)
    if parts.count >= 2 {
        let head = parts[0].lowercased()
        if head == "activity" || head == "event" {
            return pocketPositiveId(parts[1])
        }
    }
    return nil
}

private func pocketQueryValue(_ items: [URLQueryItem]?, named key: String) -> String? {
    items?.first { $0.name.caseInsensitiveCompare(key) == .orderedSame }?.value
}

private func pocketIsActivityPath(_ path: String) -> Bool {
    path.trimmingCharacters(in: CharacterSet(charactersIn: "/")) == "share/activityDetail"
        || path == "/share/activityDetail" || path == "/share/activityDetail/"
}

private func pocketIsSharePath(_ path: String) -> Bool {
    let normalized = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    return normalized.isEmpty || normalized == "share"
}

private func pocketPositiveId(_ raw: String?) -> Int64? {
    let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !text.isEmpty, text.allSatisfy(\.isNumber), let value = Int64(text), value > 0 else { return nil }
    return value
}

private func pocketActivityIdFromExtPar(_ raw: String) -> Int64? {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    if let json = PocketJSON.object(from: text) {
        let type = PocketJSON.text(json["redirect_type"]).trimmingCharacters(in: .whitespacesAndNewlines)
        if !type.isEmpty && type != "event" { return nil }
        let id = PocketJSON.long(json["relation_id"])
        if id > 0 { return id }
        return PocketLinks.activityIdNative(PocketJSON.text(json["redirect_url"]))
    }
    if let type = text.pocketFirstGroup(#""redirect_type"\s*:\s*"([^"]*)""#), !type.isEmpty, type != "event" {
        return nil
    }
    return text.pocketFirstGroup(#""relation_id"\s*:\s*"?(\d+)"#).flatMap(pocketPositiveId)
}

private func pocketActivityIdFromParam(_ raw: String) -> Int64? {
    let compact = raw
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "\\s", with: "", options: .regularExpression)
        .replacingOccurrences(of: "-", with: "+")
        .replacingOccurrences(of: "_", with: "/")
    guard !compact.isEmpty else { return nil }
    let padded = compact + String(repeating: "=", count: (4 - compact.count % 4) % 4)
    guard let data = Data(base64Encoded: padded),
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return PocketLinks.activityIdNative(PocketJSON.text(json["url"]))
}

private func pocketActivity(_ item: [String: Any]) -> PocketActivity? {
    let id = PocketJSON.long(item["id"]).nonZero ?? PocketJSON.long(item["activityId"])
    guard id != 0 else { return nil }
    return PocketActivity(
        id: id,
        name: PocketJSON.text(item["name"]).nilIfBlank ?? "活动",
        address: PocketJSON.text(item["address"]),
        startTime: PocketJSON.text(item["startTime"]),
        endTime: PocketJSON.text(item["endTime"]),
        statusName: PocketJSON.text(item["statusName"]),
        credit: PocketJSON.text(item["credit"]),
        puAmount: PocketJSON.text(item["puAmount"]),
        joinUserCount: PocketJSON.text(item["joinUserCount"]),
        allowUserCount: PocketJSON.text(item["allowUserCount"])
    )
}

private func pocketPageMeta(_ data: [String: Any]) -> (count: Int, page: Int, total: Int) {
    let info = PocketJSON.dict(data["pageInfo"]) ?? [:]
    return (Int(PocketJSON.long(info["count"])), Int(PocketJSON.long(info["page"])), Int(PocketJSON.long(info["total"])))
}

private func pocketPageHasMore(_ data: [String: Any]) -> Bool {
    guard let info = PocketJSON.dict(data["pageInfo"]) else { return false }
    let page = max(Int(PocketJSON.long(info["page"])), 1)
    return Int(PocketJSON.long(info["total"])) > page
}

private func pocketJoinWindow(_ base: [String: Any], nowMillis: Int64) -> (String, String, Bool) {
    let start = pocketParseTime(PocketJSON.text(base["joinStartTime"]))
    let end = pocketParseTime(PocketJSON.text(base["joinEndTime"]))
    let allow = PocketJSON.long(base["allowUserCount"])
    let joined = PocketJSON.long(base["joinUserCount"])
    if let start, nowMillis < start { return ("报名未开始", "", false) }
    if let end, nowMillis > end { return ("报名已结束", "", false) }
    if allow > 0 && joined >= allow { return ("名额已满", "", false) }
    return ("我要报名", "join", true)
}

private func pocketParseTime(_ raw: String) -> Int64? {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    for format in ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss"] {
        formatter.dateFormat = format
        if let date = formatter.date(from: text) {
            return Int64(date.timeIntervalSince1970 * 1000)
        }
    }
    return nil
}

func pocketPlainText(_ raw: String) -> String {
    var text = raw
    text = text.replacingOccurrences(of: "(?i)<br\\s*/?>", with: "\n", options: .regularExpression)
    text = text.replacingOccurrences(of: "(?i)</p>", with: "\n", options: .regularExpression)
    text = text.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    text = text.replacingOccurrences(of: "&nbsp;", with: " ")
    text = text.replacingOccurrences(of: "&amp;", with: "&")
    text = text.replacingOccurrences(of: "&lt;", with: "<")
    text = text.replacingOccurrences(of: "&gt;", with: ">")
    return text.trimmingCharacters(in: .whitespacesAndNewlines)
}

private extension String {
    var nilIfBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    func pocketFirstGroup(_ pattern: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: self, range: NSRange(startIndex..., in: self)),
              match.numberOfRanges > 1,
              let range = Range(match.range(at: 1), in: self) else { return nil }
        return String(self[range])
    }
}

private extension Int64 {
    var nonZero: Int64? { self == 0 ? nil : self }
}

private extension Array {
    var nilIfEmpty: [Element]? { isEmpty ? nil : self }
}

public struct PocketWebPage: Sendable, Equatable, Identifiable {
    public var name: String
    public var code: String
    public var url: String
    public var id: String { code }

    public init(name: String, code: String, url: String) {
        self.name = name
        self.code = code
        self.url = url
    }
}

public struct PocketWebSession: Sendable, Equatable {
    public var token: String
    public var sid: String
    public var uid: String
    public var oauthToken: String
    public var oauthSecret: String

    public init(token: String = "", sid: String = "", uid: String = "", oauthToken: String = "", oauthSecret: String = "") {
        self.token = token
        self.sid = sid
        self.uid = uid
        self.oauthToken = oauthToken
        self.oauthSecret = oauthSecret
    }
}

public struct PocketQrCode: Sendable, Equatable {
    public var kind: String
    public var raw: String
    public var uid: String
    public var name: String
    public var timestamp: Int64?
    public var activityId: Int64?
    public var url: String

    /// 兼容 `xyhui://activity/<id>` 与 `xyhui://event/<id>` 两种活动二维码。
    public var opensActivity: Bool {
        (kind == "activity" || kind == "event") && (activityId ?? 0) > 0
    }
}

/// 第二课堂里用网页打开的入口。校园生活不在其中。
public func pocketH5Pages() -> [PocketWebPage] {
    NishiRollout.execute(
        .pocket,
        native: { pocketH5PagesNative() },
        generated: { pocketH5PagesGenerated() }
    )
}

private func pocketH5PagesNative() -> [PocketWebPage] {
    [
        PocketWebPage(name: "学分认定", code: "apply", url: "https://mobile.pocketuni.net/applyNew/#/"),
        PocketWebPage(name: "活动案例", code: "nationwide_activity", url: "https://mobile.pocketuni.net/activity/#/event"),
        PocketWebPage(name: "青年资讯", code: "youthnews", url: "https://mobile.pocketuni.net/general/#/news/list"),
        PocketWebPage(name: "问卷调查", code: "survey", url: "https://mobile.pocketuni.net/applyNew/#/questionnaire"),
    ]
}

private func pocketH5PagesGenerated() -> [PocketWebPage] {
    NishiPocket.pocketH5Pages().map { PocketWebPage(name: $0.name, code: $0.code, url: $0.url) }
}

/// 严格校验 `https://class.pocketuni.net` 主机后才附加 token，防止子串伪造域名泄露凭据。
public func pocketClassWebUrl(_ url: String, token: String, sid: String) -> String {
    NishiRollout.execute(
        .pocket,
        native: { pocketClassWebUrlNative(url, token: token, sid: sid) },
        generated: { NishiPocket.classWebUrl(url, token, sid) }
    )
}

private func pocketClassWebUrlNative(_ url: String, token: String, sid: String) -> String {
    guard !token.isEmpty,
          let components = URLComponents(string: url.trimmingCharacters(in: .whitespacesAndNewlines)),
          components.scheme?.lowercased() == "https",
          components.host?.lowercased() == "class.pocketuni.net" else { return url }
    let hash = url.firstIndex(of: "#")
    let base = hash.map { String(url[..<$0]) } ?? url
    let fragment = hash.map { String(url[$0...]) } ?? ""
    let separator = base.contains("?") ? "&" : "?"
    var allowed = CharacterSet.urlQueryAllowed
    allowed.remove(charactersIn: " &=+#")
    let encodedToken = token.addingPercentEncoding(withAllowedCharacters: allowed) ?? token
    let encodedSid = sid.addingPercentEncoding(withAllowedCharacters: allowed) ?? sid
    return base + separator + "token=" + encodedToken + "&sid=" + encodedSid + fragment
}

public func pocketMonthEpochRange(year: Int, month: Int) -> (Int64, Int64) {
    NishiRollout.execute(
        .pocket,
        native: { pocketMonthEpochRangeNative(year: year, month: month) },
        generated: { pocketMonthEpochRangeGenerated(year: year, month: month) },
        equivalent: { $0.0 == $1.0 && $0.1 == $1.1 }
    )
}

private func pocketMonthEpochRangeGenerated(year: Int, month: Int) -> (Int64, Int64) {
    let range = NishiPocket.monthEpochRange(year, month)
    return (range.startSec, range.endSec)
}

private func pocketMonthEpochRangeNative(year: Int, month: Int) -> (Int64, Int64) {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
    let start = calendar.date(from: DateComponents(year: year, month: month, day: 1)) ?? Date()
    let next = calendar.date(byAdding: .month, value: 1, to: start) ?? start
    return (Int64(start.timeIntervalSince1970), Int64(next.timeIntervalSince1970) - 1)
}

public func pocketMarkedDays(in items: [PocketActivity], year: Int, month: Int) -> Set<Int> {
    NishiRollout.execute(
        .pocket,
        native: { pocketMarkedDaysNative(in: items, year: year, month: month) },
        generated: {
            Set(NishiPocket.markedDaysInMonth(items.map(PocketRolloutBridge.toGeneratedActivity), year, month))
        }
    )
}

private func pocketMarkedDaysNative(in items: [PocketActivity], year: Int, month: Int) -> Set<Int> {
    let prefix = String(format: "%04d-%02d-", year, month)
    var days = Set<Int>()
    for item in items where item.startTime.hasPrefix(prefix) && item.startTime.count >= 10 {
        let start = item.startTime.index(item.startTime.startIndex, offsetBy: 8)
        let end = item.startTime.index(item.startTime.startIndex, offsetBy: 10)
        if let day = Int(item.startTime[start..<end]) {
            days.insert(day)
        }
    }
    return days
}

public func pocketActivitiesOnDay(_ items: [PocketActivity], day: Date) -> [PocketActivity] {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
    let parts = calendar.dateComponents([.year, .month, .day], from: day)
    let year = parts.year ?? 0
    let month = parts.month ?? 0
    let dayNum = parts.day ?? 0
    return NishiRollout.execute(
        .pocket,
        native: { pocketActivitiesOnDayNative(items, year: year, month: month, day: dayNum) },
        generated: { pocketActivitiesOnDayGenerated(items, year: year, month: month, day: dayNum) }
    )
}

private func pocketActivitiesOnDayNative(_ items: [PocketActivity], year: Int, month: Int, day: Int) -> [PocketActivity] {
    let key = String(format: "%04d-%02d-%02d", year, month, day)
    return items.filter { $0.startTime.hasPrefix(key) }
}

private func pocketActivitiesOnDayGenerated(_ items: [PocketActivity], year: Int, month: Int, day: Int) -> [PocketActivity] {
    NishiPocket.activitiesOnDay(items.map(PocketRolloutBridge.toGeneratedActivity), year, month, day)
        .map(PocketRolloutBridge.toNativeActivity)
}

public func pocketQrFresh(timestamp: Int64?, nowSeconds: Int64, limitSeconds: Int64) -> Bool {
    NishiRollout.execute(
        .pocket,
        native: { pocketQrFreshNative(timestamp: timestamp, nowSeconds: nowSeconds, limitSeconds: limitSeconds) },
        generated: { pocketQrFreshGenerated(timestamp: timestamp, nowSeconds: nowSeconds, limitSeconds: limitSeconds) }
    )
}

private func pocketQrFreshNative(timestamp: Int64?, nowSeconds: Int64, limitSeconds: Int64) -> Bool {
    guard let timestamp else { return true }
    return abs(nowSeconds - timestamp) <= limitSeconds
}

private func pocketQrFreshGenerated(timestamp: Int64?, nowSeconds: Int64, limitSeconds: Int64) -> Bool {
    let qr = NishiPocket.PocketQr(kind: "user", raw: "", uid: "", name: "", timestamp: timestamp, activityId: nil, url: "")
    return NishiPocket.qrFresh(qr, nowSeconds, limitSeconds)
}

public func pocketDesDecrypt(_ encoded: String) -> String? {
    let compact = encoded.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !compact.isEmpty, let data = Data(base64Encoded: compact), !data.isEmpty, data.count.isMultiple(of: 8) else { return nil }
    let key: [UInt8] = [0x54, 0x46, 0x31, 0x32, 0x32, 0x20, 0x40, 0x23]
    var output = [UInt8](repeating: 0, count: data.count + kCCBlockSizeDES)
    var written: size_t = 0
    let status = key.withUnsafeBytes { keyPtr in
        data.withUnsafeBytes { dataPtr in
            CCCrypt(
                CCOperation(kCCDecrypt),
                CCAlgorithm(kCCAlgorithmDES),
                CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
                keyPtr.baseAddress, key.count,
                nil,
                dataPtr.baseAddress, data.count,
                &output, output.count,
                &written
            )
        }
    }
    guard status == kCCSuccess else { return nil }
    return String(bytes: output.prefix(written), encoding: .utf8)
}

public func pocketParseQr(_ scanned: String) -> PocketQrCode {
    let text = scanned.trimmingCharacters(in: .whitespacesAndNewlines)
    let decrypted: String?
    if text.hasPrefix("http://") || text.hasPrefix("https://") {
        decrypted = nil
    } else if let plain = pocketDesDecrypt(text), plain.hasPrefix("xyhui://") {
        decrypted = plain
    } else {
        decrypted = nil
    }
    let raw = decrypted ?? text
    return NishiRollout.execute(
        .pocket,
        native: { pocketParseQrRawNative(raw) },
        generated: { pocketParseQrRawGenerated(raw) }
    )
}

private func pocketParseQrRawGenerated(_ raw: String) -> PocketQrCode {
    let g = NishiPocket.parsePocketQr(raw)
    return PocketQrCode(
        kind: g.kind,
        raw: g.raw,
        uid: g.uid,
        name: g.name,
        timestamp: g.timestamp,
        activityId: g.activityId,
        url: g.url
    )
}

private func pocketParseQrRawNative(_ raw: String) -> PocketQrCode {
    if raw.hasPrefix("xyhui://user/") {
        let parts = raw.dropFirst("xyhui://user/".count).split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        let nameRaw = parts.dropFirst(2).joined(separator: "/")
        return PocketQrCode(
            kind: "user",
            raw: raw,
            uid: parts.first ?? "",
            name: nameRaw.removingPercentEncoding ?? nameRaw,
            timestamp: parts.count > 1 ? Int64(parts[1]) : nil,
            activityId: nil,
            url: ""
        )
    }
    if raw.hasPrefix("xyhui://") {
        let parts = raw.dropFirst("xyhui://".count).split(separator: "/").map(String.init)
        return PocketQrCode(
            kind: parts.first == "activity" ? "activity" : "event",
            raw: raw,
            uid: "",
            name: "",
            timestamp: parts.count > 2 ? Int64(parts[2]) : nil,
            activityId: parts.count > 1 ? Int64(parts[1]) : nil,
            url: ""
        )
    }
    if raw.hasPrefix("http://") || raw.hasPrefix("https://") {
        return PocketQrCode(kind: "url", raw: raw, uid: "", name: "", timestamp: nil, activityId: nil, url: raw)
    }
    return PocketQrCode(kind: "text", raw: raw, uid: "", name: "", timestamp: nil, activityId: nil, url: "")
}

internal func pocketSamePage<Item: Equatable>(_ lhs: PocketPage<Item>, _ rhs: PocketPage<Item>) -> Bool {
    lhs.items == rhs.items && lhs.count == rhs.count && lhs.page == rhs.page && lhs.total == rhs.total
}

internal func pocketCheckGeneratedBody(_ body: String) throws {
    switch NishiPocket.checkPocketBody(body) {
    case .ok:
        return
    case .failed(let error):
        throw PocketRolloutBridge.toNativeError(error)
    }
}

private enum PocketRolloutBridge {
    static func toNativeError(_ error: NishiPocket.PocketError) -> PocketError {
        switch error.kind {
        case .auth: return .auth(error.message)
        case .transient: return .transient(error.message)
        case .message: return .message(error.message)
        }
    }

    static func toNativeActivity(_ g: NishiPocket.PocketActivity) -> PocketActivity {
        PocketActivity(
            id: g.id,
            name: g.name,
            address: g.address,
            startTime: g.startTime,
            endTime: g.endTime,
            statusName: g.statusName,
            credit: g.credit,
            puAmount: g.puAmount,
            joinUserCount: g.joinUserCount,
            allowUserCount: g.allowUserCount
        )
    }

    static func toGeneratedActivity(_ a: PocketActivity) -> NishiPocket.PocketActivity {
        NishiPocket.PocketActivity(
            id: a.id,
            name: a.name,
            address: a.address,
            startTime: a.startTime,
            endTime: a.endTime,
            statusName: a.statusName,
            credit: a.credit,
            puAmount: a.puAmount,
            joinUserCount: a.joinUserCount,
            allowUserCount: a.allowUserCount
        )
    }

    static func toNativeActivityDetail(_ g: NishiPocket.PocketActivityDetail) -> PocketActivityDetail {
        PocketActivityDetail(
            id: g.id,
            name: g.name,
            address: g.address,
            startTime: g.startTime,
            endTime: g.endTime,
            statusName: g.statusName,
            credit: g.credit,
            content: g.content,
            actionLabel: g.actionLabel,
            actionEvent: g.actionEvent,
            actionEnabled: g.actionEnabled,
            collected: g.collected,
            ruleName: g.ruleName,
            joinStartTime: g.joinStartTime,
            joinEndTime: g.joinEndTime,
            duration: g.duration,
            allowUserCount: g.allowUserCount,
            joinUserCount: g.joinUserCount,
            signInUserCount: g.signInUserCount,
            signOutUserCount: g.signOutUserCount,
            creatorName: g.creatorName,
            levelName: g.levelName,
            categoryName: g.categoryName,
            needAudit: g.needAudit,
            signInAddress: g.signInAddress,
            signOutAddress: g.signOutAddress,
            endAtMillis: g.endAtMillis,
            logoUrl: g.logoUrl,
            pictures: g.pictures,
            puAmount: g.puAmount,
            contact: g.contact,
            signStartTime: g.signStartTime,
            signOutStartTime: g.signOutStartTime,
            signTypeName: g.signTypeName,
            signOutRule: g.signOutRule,
            newsTitle: g.newsTitle,
            newsContent: g.newsContent,
            averageStar: g.averageStar,
            joinScope: g.joinScope
        )
    }
}
