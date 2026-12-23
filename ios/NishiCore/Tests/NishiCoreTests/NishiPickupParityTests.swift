import XCTest
@testable import NishiCore

final class NishiPickupParityTests: XCTestCase {
    private func nativePlatform(_ platform: NishiPickup.Platform) -> PickupPlatform {
        switch platform {
        case .pdd: return .pdd
        case .taobao: return .taobao
        case .sf: return .sf
        }
    }

    private func genPlatform(_ platform: PickupPlatform) -> NishiPickup.Platform {
        switch platform {
        case .pdd: return .pdd
        case .taobao: return .taobao
        case .sf: return .sf
        }
    }

    private func nativeCodeType(_ type: NishiPickup.CodeType) -> CodeType {
        switch type {
        case .qr: return .qr
        case .barcode: return .barcode
        case .imageUrl: return .imageUrl
        }
    }

    private func nativeStatus(_ status: NishiPickup.ExpressStatus) -> ExpressStatus {
        switch status {
        case .waitPickup: return .waitPickup
        case .inTransit: return .inTransit
        case .picked: return .picked
        case .timeout: return .timeout
        case .unknown: return .unknown
        }
    }

    private func nativePickupCode(_ code: NishiPickup.PickupCode?) -> PickupCode? {
        guard let code else { return nil }
        return PickupCode(
            expressId: code.expressId,
            platform: nativePlatform(code.platform),
            code: code.code,
            qrContent: code.qrContent
        )
    }

    private func nativeIdentity(_ identity: NishiPickup.IdentityCode?) -> IdentityCode? {
        guard let identity else { return nil }
        return IdentityCode(
            platform: nativePlatform(identity.platform),
            type: nativeCodeType(identity.type),
            content: identity.content,
            expireAt: identity.expireAt
        )
    }

    private func nativeSms(_ item: NishiPickup.SmsPickup?) -> SmsPickup? {
        guard let item else { return nil }
        return SmsPickup(
            id: item.id,
            code: item.code,
            carrier: item.carrier,
            station: item.station,
            trackingNo: item.trackingNo,
            receivedAt: item.receivedAt
        )
    }

    func testPlatformLabelsAndNormalizationMatch() {
        for platform in PickupPlatform.allCases {
            XCTAssertEqual(NishiPickup.platformLabel(genPlatform(platform)), platform.label)
            XCTAssertEqual(NishiPickup.normalizePlatform(platform.rawValue).map(nativePlatform), platform)
            XCTAssertEqual(
                NishiPickup.normalizePlatform("  \(platform.rawValue.lowercased())  ").map(nativePlatform),
                platform
            )
        }
        XCTAssertNil(NishiPickup.normalizePlatform(""))
        XCTAssertNil(NishiPickup.normalizePlatform("cainiao"))
    }

    func testWaybillValidationAndExtractionMatch() {
        let completeSamples = [
            "", "12345", "123456", "YT123456789012", "yt123456789012", "SF1234567890123",
            "13800138000", "8613800138000", "ABC12345", "YT1234****9012", "1234567890123456789012345",
        ]
        for sample in completeSamples {
            XCTAssertEqual(NishiPickup.isCompleteWaybill(sample), WaybillNumbers.isComplete(sample), sample)
            XCTAssertEqual(NishiPickup.isSfWaybill(sample), WaybillNumbers.isSf(sample), sample)
        }

        let extractSamples = [
            "您的顺丰包裹已到达，运单号 SF1234567890123，请及时取件。",
            "收件人 13800138000 单号 YT1234567890123",
            "包裹sf123456789012已到站",
            "订单 123456789099 运单号：123456789012",
            "13800138000",
            "+86 13800138000",
            "联系 13800138000 取件",
            "取件码 8-2-1234",
            "https://example.com/",
            "1234567890123456789012345",
            "请用验证码 123456 登录",
            "YT123456789012***",
            "单号 YT123456789012＊",
            "****123456789012",
            "YT12345678****9012",
            "123456789012",
        ]
        for sample in extractSamples {
            XCTAssertEqual(NishiPickup.extractWaybill(sample), WaybillNumbers.extract(sample), sample)
            XCTAssertEqual(
                NishiPickup.extractWaybillFromMessage(sample),
                WaybillNumbers.extractFromMessage(sample),
                sample
            )
        }
    }

    func testPickupCodeUsabilityAndMatchingMatch() {
        let no = "YT123456789012"
        let codes: [String?] = [
            nil, "", "12", "0123", "A-12-0304", "12345678", "123456789",
            "12-xx-3344", "12-XX-3344", "***", "123＊456", "12--33", "123-", "13800138000", "ABC", no,
        ]
        for code in codes {
            XCTAssertEqual(NishiPickup.usablePickupCode(code), PickupCodes.usable(code), code ?? "nil")
            if let code {
                for platform in PickupPlatform.allCases {
                    let nativeRes = PickupCodes.match(
                        PickupCode(expressId: no, platform: .pdd, code: code),
                        no: no,
                        platform: platform
                    )
                    let genRes = nativePickupCode(
                        NishiPickup.matchPickupCode(
                            NishiPickup.PickupCode(expressId: no, platform: .pdd, code: code),
                            no,
                            genPlatform(platform)
                        )
                    )
                    XCTAssertEqual(genRes, nativeRes, "\(platform):\(code)")
                }
            }
        }
        XCTAssertNil(NishiPickup.matchPickupCode(nil, no, .pdd))
    }

    func testSmsAndNotificationExtractionMatch() {
        let messages = [
            "【菜鸟驿站】您的圆通包裹已到菜鸟驿站，取件码 5-2-1088，请凭码取件。",
            "您的验证码是 382911，请勿泄露。",
            "Your OTP is 123456",
            "验证码123456，取件码 1111",
            "凭码 13800138000",
            "取件码 https://example.com",
            "生日为 12-12-2001",
            "安全码 123456，取件码是123",
            "取件码 123456789",
            "请凭1009取件",
            "快递已到凭5-2-1008到店取货",
            "取件码 123***",
            "取件码 ***123",
            "取件码是SF12345678",
            "顺丰快递已到菜鸟驿站，取件码为【5－1－1008】",
            "您的包裹已到妈妈驿站，请凭 A-12-0345 取件",
            "【菜鸟驿站】张三 13900001111，运单号SF123456789012，取件码 5-1-1088，其他私密文字",
            "快递将在12-12-2026送达",
            "菜鸟驿站 4-56-789＊",
            "中通包裹 *4-56-789",
            "取件码 4-xx-789",
            "取件码 12-12-2026",
            "妈妈驿站 12-12-2026，凭442-2-809到店领取",
            "菜鸟驿站 A1-3-0543",
            "取件码 1234" + String(repeating: " ", count: 500),
        ]
        let whenMs: Int64 = 1_700_000_000_000
        for body in messages {
            XCTAssertEqual(
                NishiPickup.containsVerificationCode(body),
                SmsCodeExtractor.containsVerificationCode(body),
                body
            )
            XCTAssertEqual(
                nativeSms(NishiPickup.extractPickupMessage(body, whenMs)),
                SmsCodeExtractor.extract(body: body, date: whenMs),
                body
            )
        }

        let notifications: [(String, String, String)] = [
            ("com.cainiao.wireless", "包裹到站", "取件码 A12-3456"),
            ("com.taobao.taobao", "菜鸟提醒", "取件码 5-1-1088"),
            ("com.xunmeng.pinduoduo", "到站提醒", "取件码 3-2-1009"),
            ("com.fcbox.hivebox", "", "取件码 582963"),
            ("com.example.other", "快递通知", "取件码 9-8-7654"),
            ("com.cainiao.wireless", "", ""),
        ]
        for (pkg, title, text) in notifications {
            XCTAssertEqual(
                nativeSms(NishiPickup.extractPickupNotification(pkg, title, text, whenMs)),
                SmsCodeExtractor.extractFromNotification(packageName: pkg, title: title, text: text, whenMs: whenMs),
                "\(pkg):\(title):\(text)"
            )
        }

        for station in ["包裹已到妈妈驿站", "菜鸟驿站", "东门代收点", "丰巢智能柜东区"] {
            let expected = String(SmsCodeExtractor.normalizedId("1-2-3|\(station)|0").split(separator: "|")[1])
            XCTAssertEqual(NishiPickup.normalizeStationName(station), expected, station)
        }
    }

    func testSfIdentityFormulaAndPickupParserMatch() throws {
        let timeSec: Int64 = 1_640_010_000 + 150_610_521
        XCTAssertEqual(
            NishiPickup.buildSfIdentityCode(timeSec, "2853414300"),
            SfAdapter.build(timeSec: timeSec, staticSeg: "2853414300")
        )
        let sfNo = "SF123456789012"
        let payloads = [
            #"{"code":"200"}"#,
            #"{"billCode":"SF123456789013","pickupCode":"4112"}"#,
            #"{"billCode":"SF123456789012","pickupCode":"4112"}"#,
            #"{"billCode":null,"pickupCode":"4112"}"#,
            #"{"state":"already_out_warehouse","pickupCode":"4112"}"#,
            #"{"outTime":100,"state":"wait_out_warehouse","pickupCode":"4112"}"#,
            #"{"outTime":0,"pickupCode":"0412"}"#,
        ]
        for raw in payloads {
            let nativeRes = SfAdapter.sfPickup(item: try parseTestJSONObject(raw), requested: sfNo)
            let genRes = nativePickupCode(NishiPickup.parseSfPickup(raw, sfNo))
            XCTAssertEqual(genRes, nativeRes, raw)
        }
    }

    func testPddErrorSanitizerIdentityAndPickupParserMatch() throws {
        let errors: [(String?, String)] = [
            ("手机号 13800138000 发码过频", "40012"),
            ("138****1234", "40012"),
            (#"{"uid":123456}"#, "40012"),
            ("见 https://example.com/help", "40012"),
            ("账户 123456789 异常", "40012"),
            ("操作过于频繁，请稍后再试", "54001"),
            (nil, "40001"),
            ("   ", "40002"),
        ]
        for (msg, code) in errors {
            XCTAssertEqual(
                NishiPickup.sanitizePddError(msg, code),
                PddAdapter.sanitizePddError(msg, errCode: code),
                "\(msg ?? "nil")/\(code)"
            )
        }

        let now: Int64 = 1_850_000_000_000
        let identityPayloads = [
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":603000}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":"603000"}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":\#(now + 603_000)}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":0}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":-1}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":1}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":null}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":"wrong"}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":\#(now - 1)}"#,
            #"{"identification_code":"DD-SAMPLE-01","expire_mills":\#(Int64.max)}"#,
            #"{"identification_code":"DD-****-01","expire_mills":603000}"#,
            #"{"identification_code":12345678,"expire_mills":603000}"#,
        ]
        for raw in identityPayloads {
            let nativeRes = try? PddAdapter.pddIdentity(try parseTestJSONObject(raw), requestedAt: now)
            let genRes = nativeIdentity(NishiPickup.parsePddIdentity(raw, now))
            XCTAssertEqual(genRes, nativeRes, raw)
        }

        let no = "YT123456789012"
        let pickupPayloads = [
            #"{"status_type":400,"pick_code":"取件码：A-05-0432"}"#,
            #"{"pick_code":"***","track_desc":"已放入驿站，取货码 4-12-0801"}"#,
            #"{"track_desc":"取件码 123***","verify_code":"663344"}"#,
            #"{"tracking_number":"\#(no)","pickup_code":"\#(no)"}"#,
            #"{"status_type":"500","pick_code":"1111"}"#,
            #"{"track_desc":"已取件，取件码 1111"}"#,
            #"{"status_type_desc":"已过期","pick_code":"1111"}"#,
            #"{"status_type":200,"status_type_desc":"待签收"}"#,
            #"{"track_desc":"已到达[妈妈驿站]东门门店，取件码 9-1-2026"}"#,
        ]
        for raw in pickupPayloads {
            let (nativeSt, nativeCode) = PddAdapter.pddPickup(try parseTestJSONObject(raw))
            let parsed = try XCTUnwrap(NishiPickup.parsePddPickup(raw), raw)
            XCTAssertEqual(nativeStatus(parsed.status), nativeSt, raw)
            XCTAssertEqual(parsed.code, nativeCode, raw)
        }
    }

    func testTaobaoSearchMatchingMatches() throws {
        let adapter = TaobaoAdapter(http: MockPickupHTTPTransport())
        let no = "YT123456789012"
        func wrap(_ items: String) -> String {
            #"{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[\#(items)]}]}}}"#
        }

        let cases = [
            wrap(#"{"pickupCode":"1111"},{"waybillNo":"YT1234****9012","pickupCode":"2222"},{"waybillNo":"YT123456789013","pickupCode":"3333"}"#),
            wrap(#"{"pickupCode":"1111"},{"waybillNo":"yt123456789012","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}"#),
            wrap(#"{"waybillNo":"\#(no)","status":"3","pickupCode":"A-12-0304"},{"waybillNo":"\#(no)","status":"4","pickupCode":"A-12-0304"}"#),
            wrap(#"{"waybillNo":"\#(no)","pickedWaybill":true,"pickupCode":"A-12-0304"},{"waybillNo":"\#(no)","status":"3","pickupCode":"A-12-0304"}"#),
            wrap(#"{"waybillNo":"\#(no)","status":"3","pickupCode":"A-12-0304"},{"waybillNo":"\#(no)","signTime":1234,"pickupCode":"A-12-0304"}"#),
            wrap(#"{"waybillNo":"\#(no)","status":"3","stationType":"other","pickupCode":"1-**-1234"}"#),
        ]
        for raw in cases {
            let nativeMatch = try adapter.matchSearch(try parseTestJSONObject(raw), expressId: no)
            let genMatch = NishiPickup.matchTaobaoSearch(raw, no)
            if let (item, stationType) = nativeMatch {
                let actual = try XCTUnwrap(genMatch, raw)
                XCTAssertEqual(actual.station, item.station, raw)
                XCTAssertEqual(actual.stationType, stationType, raw)
                XCTAssertEqual(actual.pickupCode, item.pickupCode, raw)
                XCTAssertEqual(nativeStatus(actual.status), item.status, raw)
            } else {
                XCTAssertNil(genMatch, raw)
            }
        }
    }

    func testLoginUrlVerificationMatches() {
        let urls = [
            "https://login.m.taobao.com/login.htm",
            "https://passport.taobao.com/iv/",
            "https://taobao.com:443/",
            "https://mobile.yangkeduo.com/psnl_verification.html",
            "https://appassets.androidplatform.net/assets/sf_geetest.html",
            "https://appassets.androidplatform.net/assets/other.html",
            "http://login.m.taobao.com/",
            "https://taobao.com.example.org/",
            "https://x@taobao.com/",
            "https://taobao.com:444/",
            "https://faketaobao.com/",
            "file:///android_asset/index.html",
            "data:text/plain,taobao.com",
            "intent://taobao.com",
            "https://example.org/?url=https://mobile.yangkeduo.com/",
        ]
        for platform in PickupPlatform.allCases {
            for url in urls {
                XCTAssertEqual(
                    NishiPickup.acceptsLoginUrl(genPlatform(platform), url),
                    platform.acceptsLoginUrl(url),
                    "\(platform):\(url)"
                )
            }
        }
    }
}
