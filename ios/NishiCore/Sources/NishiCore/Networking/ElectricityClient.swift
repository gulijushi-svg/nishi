import Foundation
import CoreFoundation

public final class ElectricityClient: ElectricityServicing, @unchecked Sendable {
    public static let schoolCodeZZNU = "510"
    public static let defaultBaseUrl = "https://xqh5.17wanxiao.com"
    public static let defaultCommand = "JBSWaterElecService"
    private static let servletPath = "/smartWaterAndElectricityService/SWAEEncryptServlet"
    private static let fallbackQueryAccount = "00000000"

    private let baseUrl: String
    private let session: URLSession

    public init(baseUrl: String = defaultBaseUrl) {
        self.baseUrl = baseUrl
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        self.session = URLSession(configuration: cfg)
    }

    public func fetchRooms(account: String) async throws -> ElectricityParseResult {
        let raw = try await post(method: "getbindroom", param: ["account": account], account: account)
        return ElectricityParser.parse(raw)
    }

    public func roomDetail(account: String, roomVerify: String) async throws -> ElectricityParseResult {
        let acct = account.isEmpty ? Self.fallbackQueryAccount : account
        let raw = try await post(
            method: "h5_getstuindexpage",
            param: ["roomverify": roomVerify, "timestamp": timestamp17()],
            account: acct,
            preserveTimestamp: true
        )
        return ElectricityParser.parse(raw)
    }

    public func zones(account: String) async throws -> [ElectricityArea] {
        let acct = account.isEmpty ? Self.fallbackQueryAccount : account
        let raw = try await post(method: "getzonelist", param: [:], account: acct)
        return parseAreas(raw, command: Self.defaultCommand)
    }

    public func buildings(account: String, zoneId: Int, command: String = defaultCommand) async throws -> [ElectricityArea] {
        let acct = account.isEmpty ? Self.fallbackQueryAccount : account
        let raw = try await post(method: "getbuildlist", param: ["zoneid": zoneId], account: acct, command: command)
        return parseAreas(raw, command: command)
    }

    public func floors(account: String, buildId: Int, command: String = defaultCommand) async throws -> [ElectricityArea] {
        let acct = account.isEmpty ? Self.fallbackQueryAccount : account
        let raw = try await post(method: "getfloorlist", param: ["buildid": buildId], account: acct, command: command)
        return parseAreas(raw, command: command)
    }

    public func rooms(account: String, floorId: Int, command: String = defaultCommand) async throws -> [ElectricityArea] {
        let acct = account.isEmpty ? Self.fallbackQueryAccount : account
        let raw = try await post(method: "getroomnumlist", param: ["floorid": floorId], account: acct, command: command)
        return parseAreas(raw, command: command)
    }

    public func bindRoom(
        account: String,
        zoneId: Int,
        buildId: Int,
        floorId: Int,
        roomNum: Int,
        command: String = defaultCommand
    ) async throws -> ElectricityBindOutcome {
        let raw = try await post(
            method: "bindroom",
            param: ["zoneid": zoneId, "buildid": buildId, "floorid": floorId, "roomnum": roomNum],
            account: account,
            command: command
        )
        return parseBind(raw)
    }

    private func post(
        method: String,
        param: [String: Any],
        account: String,
        command: String = defaultCommand,
        preserveTimestamp: Bool = false
    ) async throws -> String {
        let timestamp = String(Int64(Date().timeIntervalSince1970 * 1000))
        let randomStr = ElectricityCrypto.randomString(length: 10)
        var fullParam = param
        fullParam["cmd"] = method
        fullParam["account"] = account
        if !preserveTimestamp || fullParam["timestamp"] == nil {
            fullParam["timestamp"] = timestamp
        }
        let paramData = try JSONSerialization.data(withJSONObject: fullParam)
        let paramStr = String(data: paramData, encoding: .utf8) ?? "{}"
        let envelope: [String: Any] = [
            "param": paramStr,
            "customercode": Self.schoolCodeZZNU,
            "method": method,
            "command": command,
        ]
        let envData = try JSONSerialization.data(withJSONObject: envelope)
        let envStr = String(data: envData, encoding: .utf8) ?? "{}"
        let key = ElectricityCrypto.requestKey(timestamp: timestamp, randomStr: randomStr)
        let encrypted = try ElectricityCrypto.encrypt(envStr, key: key)

        guard let url = URL(string: baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + Self.servletPath) else {
            throw NishiError.invalidInput("无效电费服务地址")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.httpBody = FormEncoding.encode([
            ("encryptData", encrypted), ("randomStr", randomStr),
            ("timestamp", timestamp), ("method", method),
        ])
        req.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        req.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        req.setValue("application/json, text/plain, */*", forHTTPHeaderField: "Accept")
        req.setValue(Self.defaultBaseUrl, forHTTPHeaderField: "Origin")
        req.setValue("com.newcapec.mobile.ncp", forHTTPHeaderField: "X-Requested-With")
        req.setValue("https://xqh5.17wanxiao.com/userwaterelecmini/index.html", forHTTPHeaderField: "Referer")

        let (data, resp) = try await session.data(for: req)
        guard let httpResp = resp as? HTTPURLResponse, (200..<300).contains(httpResp.statusCode) else {
            throw NishiError.server("宿舍电费接口暂时不可用")
        }
        let raw = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if raw.isEmpty { throw NishiError.server("宿舍电费接口返回为空") }
        return Self.decryptEnvelope(raw)
    }

    static func decryptEnvelope(_ raw: String) -> String {
        guard let data = raw.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let encrypted = root["encryptData"] as? String, !encrypted.isEmpty,
              let ts = (root["timestamp"] as? String) ?? (root["timestamp"] as? NSNumber)?.stringValue,
              let rs = root["randomStr"] as? String else {
            return raw
        }
        let key = ElectricityCrypto.requestKey(timestamp: ts, randomStr: rs)
        guard let clear = try? ElectricityCrypto.decrypt(encrypted, key: key) else {
            return raw
        }
        guard let env = try? JSONSerialization.jsonObject(with: Data(clear.utf8)) as? [String: Any],
              (env["result_"] as? String) == "true" || (env["result_"] as? Bool) == true else {
            return clear
        }
        if let s = env["body"] as? String { return s }
        if let d = env["body"] as? [String: Any], let bd = try? JSONSerialization.data(withJSONObject: d),
           let bs = String(data: bd, encoding: .utf8) {
            return bs
        }
        return clear
    }

    private func parseAreas(_ raw: String, command: String) -> [ElectricityArea] {
        guard let root = unwrap(raw) else { return [] }
        let arrayKeys = ["data", "list", "zonelist", "buildlist", "floorlist", "roomnumlist", "rows"]
        guard let arr = arrayKeys.lazy.compactMap({ root[$0] as? [[String: Any]] }).first else { return [] }
        return arr.compactMap { item in
            let idKeys = ["id", "value", "zoneid", "buildid", "floorid", "roomnum", "room_num"]
            guard let id = idKeys.lazy.compactMap({ self.intVal(item[$0]) }).first else { return nil }
            let nameKeys = ["name", "label", "zonename", "buildname", "floorname", "roomname", "roomfullname"]
            let name = nameKeys.lazy.compactMap { self.strVal(item[$0]) }.first { !$0.isEmpty } ?? String(id)
            return ElectricityArea(id: id, name: name, command: command, roomVerify: strVal(item["roomverify"]) ?? "")
        }
    }

    func parseBind(_ raw: String) -> ElectricityBindOutcome {
        guard let root = unwrap(raw), root["encryptData"] == nil else { return .unavailable }
        let codes = ["result", "code_", "code"].compactMap { root[$0] }
        guard !codes.isEmpty else { return .unavailable }
        let success = codes.allSatisfy { raw in
            if let number = raw as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() { return false }
            return strVal(raw) == "0"
        }
        let msg = strVal(root["message"]) ?? strVal(root["msg"]) ?? strVal(root["message_"]) ?? ""
        if !success {
            return .failed(message: msg.isEmpty ? "绑定失败，请检查房间信息" : msg)
        }
        if (root["result_"] as? Bool) == false || strVal(root["result_"])?.caseInsensitiveCompare("false") == .orderedSame {
            return .failed(message: msg.isEmpty ? "绑定失败，请检查房间信息" : msg)
        }
        let roomName = strVal(root["roomfullname"]) ?? "房间"
        return .success(roomName: roomName)
    }

    private func unwrap(_ raw: String) -> [String: Any]? {
        var current: Any? = try? JSONSerialization.jsonObject(with: Data(raw.utf8), options: [.fragmentsAllowed])
        for _ in 0..<3 {
            if let str = current as? String, let d = str.data(using: .utf8) {
                current = try? JSONSerialization.jsonObject(with: d, options: [.fragmentsAllowed])
            } else if let dict = current as? [String: Any] {
                if (dict["result_"] as? Bool) == false || strVal(dict["result_"])?.caseInsensitiveCompare("false") == .orderedSame {
                    return dict
                }
                if let bodyStr = dict["body"] as? String, !bodyStr.isEmpty, let d = bodyStr.data(using: .utf8) {
                    current = try? JSONSerialization.jsonObject(with: d, options: [.fragmentsAllowed])
                } else if let bodyDict = dict["body"] as? [String: Any] {
                    current = bodyDict
                } else if let bodyArr = dict["body"] as? [Any] {
                    return ["data": bodyArr]
                } else {
                    return dict
                }
            } else if let arr = current as? [Any] {
                return ["data": arr]
            } else {
                return nil
            }
        }
        return current as? [String: Any]
    }

    private func intVal(_ any: Any?) -> Int? {
        if let n = any as? NSNumber { return n.intValue }
        if let s = any as? String { return Int(s.trimmingCharacters(in: .whitespaces)) }
        return nil
    }

    private func strVal(_ any: Any?) -> String? {
        guard let any, !(any is NSNull) else { return nil }
        let s = String(describing: any).trimmingCharacters(in: .whitespacesAndNewlines)
        return (s.isEmpty || s == "null") ? nil : s
    }

    private func timestamp17() -> String {
        let df = DateFormatter()
        df.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .current
        df.dateFormat = "yyyyMMddHHmmss"
        return df.string(from: Date()) + "000"
    }

    private static let userAgent = "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 Wanxiao/5.8.6"
}
