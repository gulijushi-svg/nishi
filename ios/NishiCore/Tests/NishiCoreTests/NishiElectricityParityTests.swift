import XCTest
@testable import NishiCore

final class NishiElectricityParityTests: XCTestCase {
    private let fixedTime: Int64 = 1766000000000

    private func native(_ result: NishiElectricity.ElectricityParseResult) -> ElectricityParseResult {
        switch result {
        case .success(let snapshot):
            return .success(ElectricitySnapshot(
                rooms: snapshot.rooms.map {
                    ElectricityRoom(roomName: $0.roomName, usedKwh: $0.usedKwh, remainingKwh: $0.remainingKwh,
                        isPoweredOn: $0.isPoweredOn, roomVerify: $0.roomVerify)
                }, fetchedAt: snapshot.fetchedAt))
        case .notBound: return .notBound
        case .roomNotFound: return .roomNotFound
        case .malformed: return .malformed
        case .unrecognized: return .unrecognized
        }
    }

    func testParseParityAcrossFiveCasesAndSyntheticSuccesses() {
        let successes = [
            #"{"body":{"roomlist":[{"roomfullname":" 东1-101 ","roomverify":" v1 ","detaillist":[{"businesstype":"0","devicename":"空调","use":"999","odd":"999","status":"1"},{"businesstype":"0","devicename":"电表","use":"12.5","odd":"33.25","status":"1"}]},{"roomnum":"B202","roomverify":"v2","modlist":[{"businessType":"0","deviceName":"照明","todayUse":"2.5","remaining":"8","status":0}]}]}}"#,
            #"{"result_":"true","body":"{\"roomfullname\":\"C\",\"roomverify\":\"v3\",\"detaillist\":[{\"businessType\":\"0\",\"deviceName\":\"照明\",\"odd\":\"7.5\",\"status\":\"1\"}]}"}"#,
            #""{\"roomnum\":\"S1\",\"modlist\":[{\"todayuse\":\"1.5\",\"remaining\":\"4\",\"status\":1}]}""#,
            #"{"roomfullname":" null ","roomnum":" C ","roomverify":null,"detaillist":[false,{"todayuse":"bad","todayUse":99,"odd":" -1e1 ","status":1}]}"#,
            #"{"message":"ok","body":{"roomfullname":"R","detaillist":[{"use":"0","odd":"0","status":0}]}}"#,
        ]
        for raw in successes {
            let expected = ElectricityParser.parse(raw, fetchedAt: fixedTime)
            guard case .success(let snapshot) = expected else {
                XCTFail("expected success for \(raw)")
                continue
            }
            XCTAssertEqual(snapshot.fetchedAt, fixedTime)
            XCTAssertEqual(native(NishiElectricity.parse(raw, fixedTime)), expected, raw)
        }
        let cases: [(String, String, ElectricityParseResult)] = [
            ("notBound", #"{"body":{"existflag":"0"}}"#, .notBound),
            ("roomNotFound", #"{"msg":"学号不存在","body":""}"#, .roomNotFound),
            ("malformed", "not-json", .malformed),
            ("malformed body", #"{"message":"账号有误","body":"{"}"#, .malformed),
            ("unrecognized", #"{"foo":"bar"}"#, .unrecognized),
            ("missing room name", #"{"detaillist":[{"odd":2}]}"#, .unrecognized),
        ]
        for (name, raw, expected) in cases {
            XCTAssertEqual(ElectricityParser.parse(raw, fetchedAt: fixedTime), expected, name)
            XCTAssertEqual(native(NishiElectricity.parse(raw, fixedTime)), expected, name)
        }
        for raw in [" 0012 ", "123", "1A23", "00001111222233334444555566667777", "000011112222333344445555666677778"] {
            XCTAssertEqual(NishiElectricity.normalizeAccount(raw), ElectricityAccount.normalize(raw), raw)
        }
    }

    func testGeneratedServiceFetchRoomsOpaqueFormExpiryAndParser() {
        let decrypted = #"{"roomlist":[{"roomfullname":"A101","roomverify":"rv-1","detaillist":[{"use":"12.5","odd":"33.25","status":"1"}]}]}"#
        let host = FakeHost(encrypted: "OPAQUE-ENC-9f2a", response: "OPAQUE-RESPONSE", decrypted: decrypted)
        let request = NishiElectricity.ElectricityService.fetchRooms(host, "2026001", "1766000000000", "ABCDEFGHIJ")
        XCTAssertEqual(request.method, "POST")
        XCTAssertEqual(request.url, "https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet")
        XCTAssertTrue(request.query.isEmpty)
        XCTAssertEqual(request.form, ["encryptData": "OPAQUE-ENC-9f2a", "randomStr": "ABCDEFGHIJ",
            "timestamp": "1766000000000", "method": "getbindroom"])
        XCTAssertFalse(request.form.values.contains("2026001"))
        XCTAssertTrue(request.expired(302, ""))
        XCTAssertTrue(request.expired(401, ""))
        XCTAssertFalse(request.expired(200, ""))
        guard case .success(let snapshot) = native(request.parse("OPAQUE-RESPONSE")) else {
            XCTFail("expected parsed success")
            return
        }
        XCTAssertEqual(snapshot.rooms, [ElectricityRoom(roomName: "A101", usedKwh: 12.5, remainingKwh: 33.25,
            isPoweredOn: true, roomVerify: "rv-1")])
        XCTAssertGreaterThan(snapshot.fetchedAt, 0)
    }
}
private struct FakeHost: NishiElectricityHost {
    let encrypted: String
    let response: String
    let decrypted: String
    func encryptRoomQuery(_ account: String, _ timestamp: String, _ randomStr: String) -> String { encrypted }
    func decryptResponse(_ raw: String) -> String { raw == response ? decrypted : "not-json" }
}
