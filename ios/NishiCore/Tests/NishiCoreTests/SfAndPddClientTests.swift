import XCTest
@testable import NishiCore

final class SfAndPddClientTests: XCTestCase {

    // MARK: - SF Crypto & Signer

    func testSfCryptoEncryptDecryptKvRoundTripAndJwtDecode() throws {
        let plain = #"{"success":true,"code":"200","data":{"records":[]}}"#
        let cipher = try SfCrypto.encryptKv(k: "nonce-key-123", plainText: plain)
        let decrypted = try SfCrypto.decryptKv(k: "nonce-key-123", v: cipher)
        XCTAssertEqual(decrypted, plain)

        XCTAssertThrowsError(try SfCrypto.decryptKv(k: "nonce-key-123", v: "not-valid-base64!!!"))

        let payloadJson = #"{"userId":"u100","mobile":"13800001111","exp":1893456000}"#
        let payloadB64Url = Data(payloadJson.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let jwt = "eyJhbGciOiJIUzI1NiJ9.\(payloadB64Url).signature"
        let parsed = try XCTUnwrap(SfCrypto.parseJwtPayload(jwt))
        XCTAssertEqual(parsed.optStr("userId"), "u100")
        XCTAssertEqual(SfCrypto.parseJwtExp(jwt), 1_893_456_000)

        XCTAssertNil(SfCrypto.parseJwtPayload("not-a-jwt"))
        XCTAssertNil(SfCrypto.parseJwtExp("a.!!!.c"))
    }

    func testSfSignerDeterministicHeadersForPostAndGet() {
        let body = #"{"pageNum":1,"pageSize":10,"scanFlag":false}"#
        let postHeaders = SfSigner.signedHeaders(
            method: "post",
            token: "jwt-token",
            body: body,
            nonce: "11111111-2222-3333-4444-555555555555",
            timestampMs: 1_700_000_000_000
        )
        let bodyMd5 = SfSigner.md5Hex(body)
        let expectedPostSign = SfSigner.md5Hex(
            "BODY=\(bodyMd5)&METHOD=POST&X-Ca-Nonce=11111111-2222-3333-4444-555555555555"
                + "&X-Ca-Sign-Type=MD5&X-Ca-Timestamp=1700000000000&YJY-Auth=jwt-token&key=VMnINXNTHW9ij3Il"
        )
        XCTAssertEqual(postHeaders[SfSigner.headerSignature], expectedPostSign)
        XCTAssertEqual(postHeaders[SfSigner.headerAuth], "jwt-token")

        let getHeaders = SfSigner.signedHeaders(
            method: "GET",
            token: "",
            body: nil,
            query: ["billCode": "SF123456789012", "expressBrandCode": "SF"],
            nonce: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            timestampMs: 1_700_000_000_001
        )
        let expectedGetSign = SfSigner.md5Hex(
            "METHOD=GET&X-Ca-Nonce=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
                + "&X-Ca-Sign-Type=MD5&X-Ca-Timestamp=1700000000001"
                + "&billCode=SF123456789012&expressBrandCode=SF&key=VMnINXNTHW9ij3Il"
        )
        XCTAssertEqual(getHeaders[SfSigner.headerSignature], expectedGetSign)
    }

    // MARK: - SF MIMP & Legacy Adapter

    func testSfAdapterSmsLoginMintsStaticSegAndBuildsLocalIdentityCode() async throws {
        final class RefreshRecorder: @unchecked Sendable {
            private let lock = NSLock()
            var refreshed: (String, String)?
            func record(_ old: String, _ new: String) {
                lock.lock()
                refreshed = (old, new)
                lock.unlock()
            }
        }
        let recorder = RefreshRecorder()
        let transport = MockPickupHTTPTransport(replies: [
            // sendValidCode
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"success":true}"#),
            // loginByMobile
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true}"#,
                setCookies: [
                    "JSESSIONID=sess123; Path=/",
                    "deleted_key=old; Max-Age=0; Path=/",
                    "_login_user_id_=u99; Path=/",
                ]
            ),
            // createIdentityCode during loginWithSmsCode
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true,"obj":"150610521ACS2853414300"}"#,
                setCookies: ["JSESSIONID=sess456; Path=/", "expired=x; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]
            ),
        ])
        let fixedNow: Int64 = (1_640_010_000 + 150_610_521) * 1_000
        let adapter = SfAdapter(
            http: transport,
            onCookieRefreshed: { old, new in recorder.record(old, new) },
            minCallIntervalMs: 0,
            jitterMs: 0,
            nowMs: { fixedNow }
        )

        // Missing GeeTest four-tuple must be rejected before making a network call
        do {
            try await adapter.sendSmsCode(phone: "13800138000")
            XCTFail("Expected parseFailed when gt is missing")
        } catch PlatformError.parseFailed {
            XCTAssertEqual(transport.requests.count, 0)
        }

        try await adapter.sendSmsCode(phone: "13800138000", gt: [
            "lot_number": "lot",
            "captcha_output": "out",
            "pass_token": "tok",
            "gen_time": "123",
        ])
        let cred = try await adapter.loginWithSmsCode(phone: "13800138000", smsCode: "123456")
        XCTAssertEqual(cred.platform, .sf)
        XCTAssertEqual(cred.token, "JSESSIONID=sess123; _login_user_id_=u99")
        XCTAssertEqual(cred.extra["mimp"], "1")
        XCTAssertEqual(cred.extra["mobile"], "13800138000")
        XCTAssertEqual(cred.extra["staticSeg"], "2853414300")
        XCTAssertEqual(recorder.refreshed?.1, "JSESSIONID=sess456; _login_user_id_=u99")

        // Subsequent identity code uses local formula without network calls
        let idCode = try await adapter.fetchIdentityCode(cred: cred)
        XCTAssertEqual(idCode.content, "150610521ACS2853414300")
        XCTAssertEqual(idCode.type, .barcode)
        XCTAssertEqual(transport.requests.count, 3)
    }

    func testSfAdapterCampusExpressListAndLegacyKvDecryptionAndSuffixLookup() async throws {
        let encryptedPayload = try SfCrypto.encryptKv(
            k: "k42",
            plainText: #"""
            {
              "success": true,
              "code": "200",
              "data": {
                "records": [
                  {
                    "billCode": "SF123456789012",
                    "stationId": "ST1",
                    "stationName": "北门驿站",
                    "state": "wait_out_warehouse",
                    "pickupCode": "5-1-2026",
                    "inTime": 1700000000000
                  }
                ]
              }
            }
            """#
        )
        let transport = MockPickupHTTPTransport(replies: [
            // Campus MIMP queryStudentWaittingWaybill
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true,"obj":[{"storeName":"南区驿站","pickUpCode":"8-2-0011","waitingPickType":"1","originateContacts":"张三","destinationContacts":"李四"}]}"#
            ),
            // Legacy searchWaybill (k/v AES encrypted)
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"k":"k42","v":"\#(encryptedPayload)"}"#
            ),
            // fetchPickupCodeWithSuffix: searchWaybill p1
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true,"data":{"records":[{"billCode":"SF999999999999","stationId":"ST1"}]}}"#
            ),
            // fetchPickupCodeWithSuffix: searchWaybill p2 empty
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true,"data":{"records":[]}}"#
            ),
            // fetchPickupCodeWithSuffix: v2/getWaybillPickupCode
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true,"data":{"billCode":"SF123456789012","pickupCode":"9-3-4455"}}"#
            ),
            // checkAlive 401 -> false
            PickupHTTPResponse(statusCode: 401, bodyString: ""),
        ])
        let adapter = SfAdapter(http: transport, minCallIntervalMs: 0, jitterMs: 0)

        let mimpCred = PickupCredential(platform: .sf, token: "JSESSIONID=abc", extra: ["mimp": "1"], capturedAt: 1)
        let campusItems = try await adapter.fetchExpressList(cred: mimpCred, page: 1)
        XCTAssertEqual(campusItems.count, 1)
        XCTAssertEqual(campusItems[0].station, "南区驿站（丰巢柜）")
        XCTAssertEqual(campusItems[0].pickupCode, "8-2-0011")
        XCTAssertEqual(campusItems[0].summary, "寄 张三 · 收 李四")
        let campusPage2 = try await adapter.fetchExpressList(cred: mimpCred, page: 2)
        XCTAssertTrue(campusPage2.isEmpty)

        let legacyCred = PickupCredential(platform: .sf, token: "legacy-jwt", extra: [:], capturedAt: 2)
        let legacyItems = try await adapter.fetchExpressList(cred: legacyCred, page: 1)
        XCTAssertEqual(legacyItems.count, 1)
        XCTAssertEqual(legacyItems[0].trackingNo, "SF123456789012")
        XCTAssertEqual(legacyItems[0].pickupCode, "5-1-2026")
        XCTAssertEqual(legacyItems[0].status, .waitPickup)

        let suffixCode = try await adapter.fetchPickupCodeWithSuffix(cred: legacyCred, billCode: "SF123456789012", mobileSuffix: "8000")
        XCTAssertEqual(suffixCode?.code, "9-3-4455")

        let alive = try await adapter.checkAlive(cred: legacyCred)
        XCTAssertFalse(alive)
    }

    // MARK: - PDD QR Client

    func testPddQrClientGenPollAuthAndQuizFlow() async throws {
        let transport = MockPickupHTTPTransport(replies: [
            // genQr
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"secret_key":"sk_1","data":"https://mobile.yangkeduo.com/down_scan.html?k=1"}"#),
            // checkQr -> waiting
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"error_code":"60022"}"#),
            // checkQr -> expired
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"error_code":"60020"}"#),
            // checkQr -> ticket
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ticket":"tk_99"}"#),
            // authTicket -> 54002 needVerify
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"error_code":"54002","verify_auth_token":"vat_1"}"#),
            // vcPreCk -> plain response (e: false)
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"e":false,"server_time":1700000000000,"salt":"salt_1"}"#),
            // obtainCaptcha -> type 101
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"e":false,"code":0,"type":101}"#),
            // challengeCaptcha -> quiz
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"e":false,"code":0,"question_id":7,"question_desc":"请选择","question_style":"text","correct_answer_cnt":1,"question_order":1,"options":{"A":"选项A","B":"选项B"}}"#),
            // challengeVerify -> 0 pass
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"code":0}"#),
            // authTicket(status: 1) -> ok with Set-Cookie
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"success":true}"#,
                setCookies: ["PDDAccessToken=pdd_tok_abc; Path=/", "pdd_user_id=1001; Path=/", "pdd_user_uin=UIN9; Path=/"]
            ),
        ])
        let qrClient = PddQrClient(antiContent: StubPddAntiContent(), http: transport, nowMs: { 1_700_000_000_000 })

        let qr = try await qrClient.genQr()
        XCTAssertEqual(qr.secretKey, "sk_1")
        let waitingResult = try await qrClient.checkQr(secretKey: "sk_1")
        XCTAssertEqual(waitingResult, .waiting)
        let expiredResult = try await qrClient.checkQr(secretKey: "sk_1")
        XCTAssertEqual(expiredResult, .expired)
        let ticketResult = try await qrClient.checkQr(secretKey: "sk_1")
        XCTAssertEqual(ticketResult, .ticket("tk_99"))

        let firstAuth = try await qrClient.authTicket(ticket: "tk_99", secretKey: "sk_1")
        XCTAssertEqual(firstAuth, .needVerify(verifyAuthToken: "vat_1"))

        let preCk = try await qrClient.vcPreCk(vat: "vat_1")
        XCTAssertEqual(preCk.salt, "salt_1")
        // Verify RSA key exchange fields a and v were sent
        let preCkBody = String(data: try XCTUnwrap(transport.requests[5].httpBody), encoding: .utf8) ?? ""
        XCTAssertTrue(preCkBody.contains(#""a":"#))
        XCTAssertTrue(preCkBody.contains(#""v":"#))

        let captchaType = try await qrClient.obtainCaptcha(vat: "vat_1", salt: "salt_1")
        XCTAssertEqual(captchaType, 101)

        let fetchedQuiz = try await qrClient.challengeCaptcha(vat: "vat_1", salt: "salt_1")
        let quiz = try XCTUnwrap(fetchedQuiz)
        XCTAssertEqual(quiz.questionId, 7)
        XCTAssertEqual(quiz.options["A"], "选项A")

        let verifyCode = try await qrClient.challengeVerify(vat: "vat_1", salt: "salt_1", questionId: 7, optionKeys: ["A"], questionOrderNumber: 1)
        XCTAssertEqual(verifyCode, 0)

        let finalAuth = try await qrClient.authTicket(ticket: "tk_99", secretKey: "sk_1", vat: "vat_1", status: 1)
        guard case .ok(let cred) = finalAuth else { return XCTFail("Expected .ok") }
        XCTAssertEqual(cred.token, "pdd_tok_abc")
        XCTAssertEqual(cred.extra["pdd_user_id"], "1001")
        XCTAssertEqual(cred.extra["pdd_uin"], "UIN9")

        let verifyUrl = PddQrClient.verifyPageUrl(vat: "v&1", secretKey: "s=2", ticket: "t+3")
        XCTAssertTrue(verifyUrl.contains("VerifyAuthToken=v%261"))
        XCTAssertTrue(verifyUrl.contains("secret_key=s%3D2"))
        XCTAssertTrue(verifyUrl.contains("ticket=t%2B3"))
    }

    // MARK: - PDD Adapter

    func testPddAdapterMergesAssistantAndStationSourcesAndFetchesIdentityCode() async throws {
        let now: Int64 = 1_850_000_000_000
        let assistantJson = #"""
        {
          "error_code": 0,
          "result": {
            "track_info_list": [
              {
                "tracking_number": "YT123456789012",
                "status_type": 200,
                "status_type_desc": "运输中",
                "goods_name": "机械键盘",
                "pic_url": "https://img.example.test/kb.jpg",
                "track_desc": "快件正在派送"
              }
            ]
          }
        }
        """#
        let stationJson = #"""
        {
          "error_code": 0,
          "result": {
            "combine_list": [
              {
                "company_name": "西门多多驿站",
                "address": "西门2栋",
                "combine_track_list": [
                  {
                    "tracking_number": "YT123456789012",
                    "pick_code": "12-3-0044",
                    "operation_time": "2026-10-25 09:30:00"
                  },
                  {
                    "tracking_number": "JT987654321098",
                    "pick_code": "15-1-0088",
                    "shipping_name": "极兔速递"
                  }
                ]
              }
            ]
          }
        }
        """#
        let idCodeJson = #"{"error_code":0,"result":{"identification_code":"DD123456789012345678","expire_mills":600000}}"#
        let expiredJson = #"{"error_code":40001,"error_msg":"session expired"}"#

        let transport = MockPickupHTTPTransport(replies: [
            PickupHTTPResponse(statusCode: 200, bodyString: assistantJson),
            PickupHTTPResponse(statusCode: 200, bodyString: stationJson),
            PickupHTTPResponse(statusCode: 200, bodyString: idCodeJson),
            PickupHTTPResponse(statusCode: 200, bodyString: expiredJson),
        ])
        let adapter = PddAdapter(
            antiContent: StubPddAntiContent(token: "ac_test_token"),
            http: transport,
            pageDelayMs: 0,
            sourceDelayMs: 0,
            minRequestGapMs: 0,
            rateLimitBackoffsMs: [0],
            nowMs: { now }
        )
        let cred = PickupCredential(platform: .pdd, token: "pdd_token", extra: ["pdd_user_id": "42"], capturedAt: 1)

        // lookupAfterList intentionally returns nil (both sources are read in list refresh)
        let afterListCode = try await adapter.lookupAfterList(cred: cred, expressId: "YT123456789012")
        XCTAssertNil(afterListCode)

        let items = try await adapter.fetchExpressList(cred: cred, page: 1)
        XCTAssertEqual(items.count, 2)
        // Merged item gets station name/address/code/WAIT_PICKUP from station + goods_name/image from assistant
        XCTAssertEqual(items[0].trackingNo, "YT123456789012")
        XCTAssertEqual(items[0].station, "西门多多驿站")
        XCTAssertEqual(items[0].stationAddress, "西门2栋")
        XCTAssertEqual(items[0].pickupCode, "12-3-0044")
        XCTAssertEqual(items[0].summary, "机械键盘")
        XCTAssertEqual(items[0].status, .waitPickup)

        XCTAssertEqual(items[1].trackingNo, "JT987654321098")
        XCTAssertEqual(items[1].pickupCode, "15-1-0088")

        // Verify anti-content & accesstoken headers were injected
        XCTAssertEqual(transport.requests[0].value(forHTTPHeaderField: "anti-content"), "ac_test_token")
        XCTAssertEqual(transport.requests[0].value(forHTTPHeaderField: "accesstoken"), "pdd_token")

        let idCode = try await adapter.fetchIdentityCode(cred: cred)
        XCTAssertEqual(idCode.content, "DD123456789012345678")
        XCTAssertEqual(idCode.expireAt, now + 600_000)

        let alive = try await adapter.checkAlive(cred: cred)
        XCTAssertFalse(alive)
    }

    func testPddAdapterRateLimitRetriesAndThrowsRateLimited() async throws {
        let rateLimited = PickupHTTPResponse(statusCode: 200, bodyString: #"{"error_code":54001,"error_msg":"查询太频繁"}"#)
        let transport = MockPickupHTTPTransport(replies: [rateLimited, rateLimited, rateLimited])
        let adapter = PddAdapter(
            antiContent: StubPddAntiContent(),
            http: transport,
            pageDelayMs: 0,
            sourceDelayMs: 0,
            minRequestGapMs: 0,
            rateLimitBackoffsMs: [0, 0]
        )
        let cred = PickupCredential(platform: .pdd, token: "tok", capturedAt: 1)
        do {
            _ = try await adapter.fetchIdentityCode(cred: cred)
            XCTFail("Expected rateLimited")
        } catch PlatformError.rateLimited(let p) {
            XCTAssertEqual(p, .pdd)
        }
        XCTAssertEqual(transport.requests.count, 3)
    }
}
