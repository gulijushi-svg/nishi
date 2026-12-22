import XCTest
@testable import NishiCore

/// 1:1 port of Android `PickupLookupTest.kt`
final class PickupLookupTests: XCTestCase {
    private let no = "YT123456789012"

    private func response(_ items: String) throws -> [String: PickupJSON] {
        try parseTestJSONObject(
            #"{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[\#(items)]}]}}}"#
        )
    }

    func testTaobaoNeverUsesTheFirstAnonymousOrUnrelatedResult() throws {
        let adapter = TaobaoAdapter(http: MockPickupHTTPTransport())
        let unrelated = """
            {"pickupCode":"1111"},
            {"waybillNo":"YT1234****9012","pickupCode":"2222"},
            {"waybillNo":"YT123456789013","pickupCode":"3333"}
        """
        XCTAssertNil(try adapter.matchSearch(try response(unrelated), expressId: no))

        let matching = #"{"waybillNo":"yt123456789012","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}"#
        let (item, type) = try XCTUnwrap(try adapter.matchSearch(try response("\(unrelated),\(matching)"), expressId: no))
        XCTAssertEqual("YZ", type)
        XCTAssertEqual("测试驿站", item.station)
        XCTAssertEqual(PickupCode(expressId: no, platform: .taobao, code: "A-12-0304"), adapter.codeFor(item, no: no))
        XCTAssertNil(adapter.codeFor(item, no: "YT123456789013"))
    }

    func testTaobaoClosedStatusWinsEvenIfAnotherStationStillListsTheCode() throws {
        let adapter = TaobaoAdapter(http: MockPickupHTTPTransport())
        for state in [#""status":"4""#, #""pickedWaybill":true"#, #""signTime":1234"#] {
            let a = #"{"waybillNo":"\#(no)","status":"3","pickupCode":"A-12-0304"}"#
            let b = #"{"waybillNo":"\#(no)",\#(state),"pickupCode":"A-12-0304"}"#
            for items in ["\(a),\(b)", "\(b),\(a)"] {
                let item = try XCTUnwrap(try adapter.matchSearch(try response(items), expressId: no)).0
                XCTAssertEqual(.picked, item.status)
                XCTAssertNil(item.pickupCode)
                XCTAssertNil(adapter.codeFor(item, no: no))
            }
        }
    }

    func testTaobaoMaskedCodeKeepsTheStationButNeverReturnsAShelfNumber() throws {
        let adapter = TaobaoAdapter(http: MockPickupHTTPTransport())
        let data = try response(#"{"waybillNo":"\#(no)","status":"3","stationType":"other","pickupCode":"1-**-1234"}"#)
        let (item, type) = try XCTUnwrap(try adapter.matchSearch(data, expressId: no))
        XCTAssertEqual(.waitPickup, item.status)
        XCTAssertNil(type)
        XCTAssertNil(item.pickupCode)
        XCTAssertNil(adapter.codeFor(item, no: no))
    }

    func testPddExpiryUsesMillisecondsAndNeverRevivesExpiredOrMaskedIdentities() throws {
        let now: Int64 = 1_850_000_000_000
        func parse(_ expiry: String, code: String = "DD-SAMPLE-01") throws -> IdentityCode {
            let obj = try parseTestJSONObject(#"{"identification_code":"\#(code)","expire_mills":\#(expiry)}"#)
            return try PddAdapter.pddIdentity(obj, requestedAt: now)
        }
        let code = try parse("603000")
        XCTAssertEqual(now + 603_000, code.expireAt)
        XCTAssertEqual(code, try parse(#""603000""#))
        XCTAssertEqual(code, try parse("\(now + 603_000)"))

        for expiry in ["0", "-1", "1", "null", #""wrong""#, "\(now - 1)", "\(Int64.max)"] {
            XCTAssertThrowsError(try parse(expiry), "Expected failure for expiry \(expiry)")
        }
        XCTAssertThrowsError(try parse("603000", code: "DD-****-01"))
        XCTAssertThrowsError(try PddAdapter.pddIdentity(nil, requestedAt: now))
    }

    func testPddCombinesExplicitPickupFieldsAndIgnoresBusinessAndMaskedValues() throws {
        let r1 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"status_type":400,"pick_code":"取件码：A-05-0432"}"#))
        XCTAssertEqual(r1.0, .waitPickup)
        XCTAssertEqual(r1.1, "A-05-0432")

        let r2 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"pick_code":"***","track_desc":"已放入驿站，取货码 4-12-0801"}"#))
        XCTAssertEqual(r2.0, .waitPickup)
        XCTAssertEqual(r2.1, "4-12-0801")

        XCTAssertNil(PddAdapter.pddPickup(try parseTestJSONObject(#"{"track_desc":"取件码 123***","verify_code":"663344"}"#)).1)
        XCTAssertNil(PddAdapter.pddPickup(try parseTestJSONObject(#"{"tracking_number":"\#(no)","pickup_code":"\#(no)"}"#)).1)
    }

    func testPddPickedAndExpiredOrdersNeverExposeHistoricCodes() throws {
        let r1 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"status_type":"500","pick_code":"1111"}"#))
        XCTAssertEqual(r1.0, .picked)
        XCTAssertNil(r1.1)

        let r2 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"track_desc":"已取件，取件码 1111"}"#))
        XCTAssertEqual(r2.0, .picked)
        XCTAssertNil(r2.1)

        let r3 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"status_type_desc":"已过期","pick_code":"1111"}"#))
        XCTAssertEqual(r3.0, .timeout)
        XCTAssertNil(r3.1)

        let r4 = PddAdapter.pddPickup(try parseTestJSONObject(#"{"status_type":200,"status_type_desc":"待签收"}"#))
        XCTAssertEqual(r4.0, .inTransit)
        XCTAssertNil(r4.1)
    }

    func testSfOnlyAcceptsAnExplicitPickupCodeAndRejectsAlreadyCollectedParcels() throws {
        let sfNo = "SF123456789012"
        XCTAssertNil(SfAdapter.sfPickup(item: try parseTestJSONObject(#"{"code":"200"}"#), requested: sfNo))
        XCTAssertNil(SfAdapter.sfPickup(item: try parseTestJSONObject(#"{"billCode":"SF123456789013","pickupCode":"4112"}"#), requested: sfNo))
        XCTAssertNil(SfAdapter.sfPickup(item: try parseTestJSONObject(#"{"state":"already_out_warehouse","pickupCode":"4112"}"#), requested: sfNo))
        XCTAssertNil(SfAdapter.sfPickup(item: try parseTestJSONObject(#"{"outTime":100,"state":"wait_out_warehouse","pickupCode":"4112"}"#), requested: sfNo))
        XCTAssertEqual("0412", SfAdapter.sfPickup(item: try parseTestJSONObject(#"{"outTime":0,"pickupCode":"0412"}"#), requested: sfNo)?.code)
    }

    func testLookupResultIsBoundToThePlatformAndFullWaybill() {
        let code = PickupCode(expressId: no, platform: .pdd, code: "0123")
        XCTAssertEqual(code, PickupCodes.match(code, no: no, platform: .pdd))
        XCTAssertNil(PickupCodes.match(code, no: no, platform: .taobao))

        for bad in ["12-xx-3344", "***", "123＊456", "12--33", "123-", "13800138000", no] {
            let candidate = PickupCode(expressId: no, platform: .pdd, code: bad)
            XCTAssertNil(PickupCodes.match(candidate, no: no, platform: .pdd), bad)
        }
        for input in ["\(no)***", "单号 \(no)＊", "****123456789012", "YT12345678****9012"] {
            XCTAssertEqual("", WaybillNumbers.extract(input), input)
        }
    }

    func testSuppressesDatesAndRedactedFragmentsInNotificationsButKeepsLabeledCodes() {
        for raw in ["快递将在12-12-2026送达", "菜鸟驿站 4-56-789＊", "中通包裹 *4-56-789", "取件码 4-xx-789"] {
            XCTAssertNil(SmsCodeExtractor.extract(body: raw, date: 1), raw)
        }
        XCTAssertEqual("12-12-2026", SmsCodeExtractor.extract(body: "取件码 12-12-2026", date: 1)?.code)
        XCTAssertEqual("442-2-809", SmsCodeExtractor.extract(body: "妈妈驿站 12-12-2026，凭442-2-809到店领取", date: 1)?.code)
        XCTAssertEqual("A1-3-0543", SmsCodeExtractor.extract(body: "菜鸟驿站 A1-3-0543", date: 1)?.code)
    }
}
