import XCTest
@testable import NishiCore

final class PickupParseAndPrivacyTests: XCTestCase {

    // MARK: - PickupParseTest (1:1 port)

    func testSfIdentityCodeUsesCampusEpochAndStaticSegment() {
        XCTAssertEqual(
            "150610521ACS2853414300",
            SfAdapter.build(timeSec: 1_640_010_000 + 150_610_521, staticSeg: "2853414300")
        )
    }

    func testExtractsPrefixedWaybillFromCopiedMessage() {
        let raw = "您的顺丰包裹已到达，运单号 SF1234567890123，请及时取件。"
        XCTAssertEqual("SF1234567890123", WaybillNumbers.extract(raw))
        XCTAssertTrue(WaybillNumbers.isSf("SF1234567890123"))
    }

    func testSkipsPhoneNumberWhenLookingForWaybill() {
        let raw = "收件人 13800138000 单号 YT1234567890123"
        XCTAssertEqual("YT1234567890123", WaybillNumbers.extract(raw))
    }

    func testExtractsGuidedPickupCodeAndStation() {
        let body = "【菜鸟驿站】您的圆通包裹已到菜鸟驿站，取件码 5-2-1088，请凭码取件。"
        let parsed = SmsCodeExtractor.extract(body: body, date: 1_700_000_000_000)
        XCTAssertEqual("5-2-1088", parsed?.code)
        XCTAssertEqual("圆通速递", parsed?.carrier)
        XCTAssertEqual("菜鸟驿站", parsed?.station)
    }

    func testIgnoresVerificationSms() {
        XCTAssertNil(SmsCodeExtractor.extract(body: "您的验证码是 382911，请勿泄露。", date: 1))
    }

    func testNotificationFillsCainiaoStationWhenSmsPatternHasNoPlace() {
        let parsed = SmsCodeExtractor.extractFromNotification(
            packageName: "com.cainiao.wireless",
            title: "包裹到站",
            text: "取件码 A12-3456",
            whenMs: 1_700_000_000_000
        )
        XCTAssertEqual("A12-3456", parsed?.code)
        XCTAssertEqual("菜鸟驿站", parsed?.station)
    }

    // MARK: - PickupPrivacyTest (1:1 port)

    func testRestrictsLoginToPlatformOriginsAndHttps() {
        XCTAssertTrue(PickupPlatform.taobao.acceptsLoginUrl("https://login.m.taobao.com/login.htm"))
        XCTAssertTrue(PickupPlatform.taobao.acceptsLoginUrl("https://passport.taobao.com/iv/"))
        XCTAssertTrue(PickupPlatform.pdd.acceptsLoginUrl("https://mobile.yangkeduo.com/psnl_verification.html"))
        XCTAssertTrue(PickupPlatform.sf.acceptsLoginUrl("https://appassets.androidplatform.net/assets/sf_geetest.html"))

        let invalidTaobao = [
            "http://login.m.taobao.com/",
            "https://taobao.com.example.org/",
            "https://x@taobao.com/",
            "https://taobao.com:444/",
            "https://faketaobao.com/",
            "file:///android_asset/index.html",
            "data:text/plain,taobao.com",
            "intent://taobao.com",
        ]
        for invalid in invalidTaobao {
            XCTAssertFalse(PickupPlatform.taobao.acceptsLoginUrl(invalid), invalid)
        }
        XCTAssertFalse(PickupPlatform.pdd.acceptsLoginUrl("https://example.org/?url=https://mobile.yangkeduo.com/"))
        XCTAssertFalse(PickupPlatform.sf.acceptsLoginUrl("https://appassets.androidplatform.net/assets/other.html"))
    }

    func testNeverQueriesAnIsolatedPhoneNumberOrTruncatedInput() {
        let rejected = [
            "13800138000",
            "+86 13800138000",
            "联系 13800138000 取件",
            "取件码 8-2-1234",
            "https://example.com/",
            "1234567890123456789012345",
            "请用验证码 123456 登录",
        ]
        for text in rejected {
            XCTAssertEqual("", WaybillNumbers.extract(text), text)
        }
        XCTAssertEqual("SF123456789012", WaybillNumbers.extract("包裹sf123456789012已到站"))
        XCTAssertEqual("123456789012", WaybillNumbers.extract("订单 123456789099 运单号：123456789012"))
    }

    func testAvoidsMistakingOtherMessagesForParcels() {
        let rejected = [
            "验证码123456，取件码 1111",
            "凭码 13800138000",
            "取件码 https://example.com",
            "生日为 12-12-2001",
            "安全码 123456，取件码是123",
            "取件码 123456789",
        ]
        for text in rejected {
            XCTAssertNil(SmsCodeExtractor.extract(body: text, date: 1), text)
        }
        XCTAssertEqual("1009", SmsCodeExtractor.extract(body: "请凭1009取件", date: 1)?.code)
        XCTAssertEqual("5-2-1008", SmsCodeExtractor.extract(body: "快递已到凭5-2-1008到店取货", date: 1)?.code)
    }

    func testDistinguishesMaskedCodesAndNormalizesNotificationText() throws {
        XCTAssertNil(SmsCodeExtractor.extract(body: "取件码 123***", date: 1))
        XCTAssertNil(SmsCodeExtractor.extract(body: "取件码 ***123", date: 1))
        XCTAssertNil(SmsCodeExtractor.extract(body: "取件码是SF12345678", date: 1))

        let message = try XCTUnwrap(SmsCodeExtractor.extract(body: "顺丰快递已到菜鸟驿站，取件码为【5－1－1008】", date: 1))
        XCTAssertEqual("5-1-1008", message.code)
        XCTAssertEqual("菜鸟驿站", message.station)

        let noWaybill = try XCTUnwrap(SmsCodeExtractor.extract(body: "您的包裹已到妈妈驿站，请凭 A-12-0345 取件", date: 1))
        XCTAssertNil(noWaybill.trackingNo)
        XCTAssertEqual("妈妈驿站", noWaybill.station)
        XCTAssertEqual("A-12-0345", noWaybill.code)
    }

    func testKeepsOnlyRecognizedFieldsAndDeduplicatesDefaultStation() throws {
        let sms = try XCTUnwrap(SmsCodeExtractor.extract(
            body: "【菜鸟驿站】张三 13900001111，运单号SF123456789012，取件码 5-1-1088，其他私密文字",
            date: 1234
        ))
        let notification = try XCTUnwrap(SmsCodeExtractor.extractFromNotification(
            packageName: "com.cainiao.wireless",
            title: "快递到站",
            text: "取件码 5-1-1088",
            whenMs: 1200
        ))
        XCTAssertEqual(sms.id, notification.id)
        let rows = SmsCodeExtractor.retained(items: [notification, sms], now: 2000)
        XCTAssertEqual([sms], rows)
        let saved = SmsCodeExtractor.serialize(rows)
        XCTAssertTrue(saved.contains("SF123456789012"))
        XCTAssertFalse(saved.contains("张三"))
        XCTAssertFalse(saved.contains("13900001111"))
        XCTAssertFalse(saved.contains("其他私密文字"))
    }

    func testStationCleanupPreservesOldPickedAndDeletedRecordsAcrossUpgrades() throws {
        let now: Int64 = 1_800_000_000_000
        let fresh = try XCTUnwrap(SmsCodeExtractor.extract(body: "中通包裹已到妈妈驿站，请凭 A-12-0345 取件", date: now))
        let old = fresh.updating(
            id: fresh.id.replacingOccurrences(of: "妈妈驿站", with: "包裹已到妈妈驿站"),
            station: "包裹已到妈妈驿站"
        )
        XCTAssertEqual(fresh.id, SmsCodeExtractor.normalizedId(old.id))
        XCTAssertEqual([fresh], SmsCodeExtractor.retained(items: [old, fresh], now: now))

        let oldDeleted: Set<String> = ["\(now):\(SmsCodeExtractor.stableHashCode(old.id))"]
        XCTAssertTrue(SmsCodeExtractor.retained(items: [fresh], now: now, deleted: oldDeleted).isEmpty)

        let deleted: Set<String> = [SmsCodeExtractor.deletedKey(for: fresh)]
        XCTAssertTrue(SmsCodeExtractor.retained(items: [fresh.updating(receivedAt: now - 500)], now: now, deleted: deleted).isEmpty)

        let next = try XCTUnwrap(SmsCodeExtractor.extract(body: "取件码 1-2-3456", date: now))
        XCTAssertEqual([next], SmsCodeExtractor.retained(items: [next], now: now, deleted: deleted))
    }

    func testOnlyConfirmedPasteRestoresTheDeletedCodeAndKeepsOtherDeletions() throws {
        let now: Int64 = 1_800_000_000_000
        let a = try XCTUnwrap(SmsCodeExtractor.extract(body: "菜鸟驿站取件码 5-1-1088", date: now - 1000))
        let b = try XCTUnwrap(SmsCodeExtractor.extract(body: "取件码 5-1-1089", date: now - 2000))
        let deleted: Set<String> = [SmsCodeExtractor.deletedKey(for: a), SmsCodeExtractor.deletedKey(for: b)]
        let pasted = a.updating(receivedAt: now)

        XCTAssertTrue(SmsCodeExtractor.retained(items: [a, b, pasted], now: now, deleted: deleted).isEmpty)
        let updated = SmsCodeExtractor.afterExplicitAdd(deleted: deleted, item: pasted)
        XCTAssertEqual([SmsCodeExtractor.deletedKey(for: b)], updated)
        XCTAssertEqual([pasted], SmsCodeExtractor.retained(items: [a, b, pasted], now: now, deleted: updated))
    }

    func testAppliesRetentionLimitAndDeletionBeforeMerging() throws {
        let now: Int64 = 1_800_000_000_000
        let sample = try XCTUnwrap(SmsCodeExtractor.extract(body: "取件码 5-1-1088", date: now))
        let older = sample.updating(id: "old", receivedAt: now - 8 * 86_400_000)
        let deleted: Set<String> = ["\(sample.receivedAt):\(SmsCodeExtractor.stableHashCode(sample.id))"]
        XCTAssertTrue(SmsCodeExtractor.retained(items: [older, sample], now: now, deleted: deleted).isEmpty)

        let rows = (0...130).map { i in sample.updating(id: "\(i)", receivedAt: now - Int64(i)) }
        XCTAssertEqual(Array(rows.prefix(100)), SmsCodeExtractor.retained(items: rows.reversed(), now: now))
    }

    func testSanitizesPddErrorMessagesBeforeSurfacing() {
        XCTAssertEqual(
            "拼多多请求失败（错误码 40012）",
            PddAdapter.sanitizePddError("手机号 13800138000 发码过频", errCode: "40012")
        )
        XCTAssertEqual(
            "拼多多请求失败（错误码 40012）",
            PddAdapter.sanitizePddError("138****1234", errCode: "40012")
        )
        XCTAssertEqual(
            "拼多多请求失败（错误码 40012）",
            PddAdapter.sanitizePddError(#"{"uid":123456}"#, errCode: "40012")
        )
        XCTAssertEqual(
            "拼多多请求失败（错误码 40012）",
            PddAdapter.sanitizePddError("见 https://example.com/help", errCode: "40012")
        )
        XCTAssertEqual(
            "拼多多请求失败（错误码 40012）",
            PddAdapter.sanitizePddError("账户 123456789 异常", errCode: "40012")
        )
        XCTAssertEqual(
            "操作过于频繁，请稍后再试 (54001)",
            PddAdapter.sanitizePddError("操作过于频繁，请稍后再试", errCode: "54001")
        )
    }

    func testEncryptsMigratesAndDropsCorruptSmsStorage() {
        let raw = "id\u{0002}5-1-1088\u{0002}顺丰速运\u{0002}菜鸟驿站\u{0002}no:\u{0002}1000"
        let encoded = SmsCodeExtractor.encodeStoredItems(raw) { "ENC(\($0))" }
        XCTAssertTrue(encoded.hasPrefix(SmsCodeExtractor.encPrefix))

        let decoded = SmsCodeExtractor.decodeStoredItems(encoded) { cipher in
            String(cipher.dropFirst("ENC(".count).dropLast())
        }
        XCTAssertEqual(raw, decoded.raw)
        XCTAssertFalse(decoded.needsRewrite)

        // Legacy plaintext triggers transparent rewrite.
        let legacy = SmsCodeExtractor.decodeStoredItems(raw) { _ in
            XCTFail("should not decrypt plaintext")
            throw PickupTransportError("unexpected")
        }
        XCTAssertEqual(raw, legacy.raw)
        XCTAssertTrue(legacy.needsRewrite)

        // Corrupt ciphertext is discarded and rewritten cleanly.
        let corrupt = SmsCodeExtractor.decodeStoredItems("\(SmsCodeExtractor.encPrefix)bad") { _ in
            throw PickupTransportError("boom")
        }
        XCTAssertNil(corrupt.raw)
        XCTAssertTrue(corrupt.needsRewrite)

        // Broken encryption degrades without crashing.
        let degraded = SmsCodeExtractor.encodeStoredItems(raw) { _ in
            throw PickupTransportError("no key")
        }
        XCTAssertEqual(raw, degraded)
    }

    // MARK: - AggFormats & StationLease tests

    func testAggFormatsEncodeAndDecodeV2RoundTrip() {
        let ordered: [(PickupPlatform, String)] = [
            (.pdd, "DD001"),
            (.taobao, "XNST|002"),
            (.sf, "150610521ACS2853414300"),
        ]
        XCTAssertEqual(AggFormats.all().count, 5)
        XCTAssertEqual(AggFormats.V1Pipe().encode(ordered), "AGG1P:DD001|T:XNST|002|S:150610521ACS2853414300")
        let v2 = AggFormats.V2LenPrefix().encode(ordered)
        XCTAssertEqual(v2, "AGG2P0005DD001T0008XNST|002S0022150610521ACS2853414300")
        XCTAssertEqual(
            AggFormats.decodeV2(v2),
            [.pdd: "DD001", .taobao: "XNST|002", .sf: "150610521ACS2853414300"]
        )
        XCTAssertNil(AggFormats.decodeV2("BAD"))
        XCTAssertNil(AggFormats.decodeV2("AGG2P9999SHORT"))
        XCTAssertEqual(
            AggFormats.V3Json().encode(ordered),
            #"{"v":1,"p":"PDD:DD001;TAOBAO:XNST|002;SF:150610521ACS2853414300"}"#
        )
        XCTAssertEqual(
            AggFormats.V4Tsv().encode(ordered),
            "PDD\tDD001\tTAOBAO\tXNST|002\tSF\t150610521ACS2853414300"
        )
        XCTAssertEqual(
            AggFormats.V5Hex().encode(ordered),
            "DD001XNST|002150610521ACS2853414300"
        )
    }

    func testStationLeaseAlternatesSlotsAndTracksOwnerStrictly() throws {
        let first = StationLease.fresh()
        XCTAssertFalse(first.alternate)
        XCTAssertEqual(first.profileName, "pickup-station-web")
        XCTAssertEqual(StationLease.parse(first.value), first)

        let second = StationLease.fresh(previous: first)
        XCTAssertTrue(second.alternate)
        XCTAssertEqual(second.profileName, "pickup-station-alt")
        XCTAssertFalse(StationLease.fresh(previous: second).alternate)

        XCTAssertNil(StationLease.parse("c-12345678-1234-1234-1234-1234567890ab"))
        XCTAssertNil(StationLease.parse("a-INVALID"))

        let cred1 = PickupCredential(platform: .taobao, token: "t1", extra: ["unb": "123456"], capturedAt: 1)
        let bound1 = StationLease.bind(credential: cred1, previous: nil)
        let lease1 = try XCTUnwrap(StationLease.current(bound1))
        XCTAssertFalse(lease1.alternate)

        // Same numeric owner keeps the same lease
        let cred1Relogin = PickupCredential(platform: .taobao, token: "t2", extra: ["unb": "123456"], capturedAt: 2)
        let boundSame = StationLease.bind(credential: cred1Relogin, previous: bound1)
        XCTAssertEqual(StationLease.current(boundSame), lease1)

        // Different owner switches slot
        let cred2 = PickupCredential(platform: .taobao, token: "t3", extra: ["unb": "654321"], capturedAt: 3)
        let boundOther = StationLease.bind(credential: cred2, previous: bound1)
        let leaseOther = try XCTUnwrap(StationLease.current(boundOther))
        XCTAssertNotEqual(leaseOther, lease1)
        XCTAssertTrue(leaseOther.alternate)

        // Non-numeric / zero unb is never considered same owner
        let zeroUnb = PickupCredential(platform: .taobao, token: "t4", extra: ["unb": "0000"], capturedAt: 4)
        XCTAssertFalse(StationLease.sameOwner(next: zeroUnb, previous: zeroUnb))
    }
}
