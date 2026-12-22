import XCTest
@testable import NishiCore

/// 1:1 port of Android `CainiaoIdentityTest.kt` + `TaobaoLoginClientTest.kt` + MTOP/MtH5Signer/TaobaoAdapter tests.
final class CainiaoIdentityAndTaobaoTests: XCTestCase {
    private let sampleModel = #"{"identityCode":"CS-SAMPLE-001","expireTime":"600"}"#
    private let verifiedCookies = ["cookie2=test-only; Secure", "unb=test-only; Secure"]
    private let aliveReply = PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS::ok"],"data":{"time":123}}"#)
    private let expiredReply = PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["FAIL_SYS_SESSION_EXPIRED::expired"]}"#)
    private let syntheticHeader = "cookie2=sample;unb=demo"

    private func parseCainiao(_ data: String, now: Int64 = 100) throws -> IdentityCode {
        let obj = try parseTestJSONObject(#"{"data":\#(data)}"#)
        return try CainiaoIdentity.parse(obj, requestedAt: now)
    }

    private func jsonStringLiteral(_ raw: String) -> String {
        PickupJSON.string(raw).toJSONString()
    }

    // MARK: - CainiaoIdentityTest (1:1 port)

    func testTaobaoDoesNotReplaceAnUnavailableQrWithAnotherCode() throws {
        func qr(_ data: String) throws -> IdentityCode {
            try CainiaoIdentity.parseTaobao(try parseTestJSONObject(#"{"data":\#(data)}"#), requestedAt: 100)
        }
        let code = try qr(#"{"data":{"identityCode":"XNST-SAMPLE-1"}}"#)
        XCTAssertEqual(.qr, code.type)
        XCTAssertEqual("XNST-SAMPLE-1", code.content)
        XCTAssertEqual(180_100, code.expireAt)

        for invalid in [
            #"{"model":\#(sampleModel)}"#,
            #"{"data":{"identityCode":true}}"#,
            #"{"data":{"phone":"12345678901","code":"OTHER-123"}}"#,
            #"{"data":{"identityCode":"XNST-****-1"}}"#,
            #"{"success":false,"data":{"identityCode":"XNST-SAMPLE-1"}}"#,
        ] {
            do {
                _ = try qr(invalid)
                XCTFail("Expected parseFailed for \(invalid)")
            } catch PlatformError.parseFailed {
                // expected
            }
        }
    }

    func testBothEndpointsRespectNestedBindingErrorsBeforeAnyCachedCode() throws {
        for flag in [#""needBindPhone":true"#, #""errorCode":"waybill-5026""#] {
            let response = try parseTestJSONObject(
                #"{"data":{"data":{\#(flag),"model":\#(sampleModel),"identityCode":"OLD-1234"}}}"#
            )
            XCTAssertThrowsError(try CainiaoIdentity.parseTaobao(response, requestedAt: 0)) { error in
                guard case PlatformError.needActivate = error else {
                    return XCTFail("Expected needActivate, got \(error)")
                }
            }
            XCTAssertThrowsError(try CainiaoIdentity.parse(response, requestedAt: 0)) { error in
                guard case PlatformError.needActivate = error else {
                    return XCTFail("Expected needActivate, got \(error)")
                }
            }
        }
    }

    func testUsesOnlyTheExplicitOutboundCodeAndExpiresInSeconds() throws {
        let code = try parseCainiao(#"{"model":\#(sampleModel)}"#)
        XCTAssertEqual("CS-SAMPLE-001", code.content)
        XCTAssertEqual(.taobao, code.platform)
        XCTAssertEqual(.barcode, code.type)
        XCTAssertEqual(600_100, code.expireAt)
        XCTAssertEqual(code, try parseCainiao(#"{"data":{"model":\#(jsonStringLiteral(sampleModel))}}"#))
        XCTAssertEqual(code, try parseCainiao(jsonStringLiteral(#"{"model":\#(sampleModel)}"#)))
    }

    func testNoFallbackToOtherFieldsAndNoGuessedExpiration() throws {
        let invalidPayloads = [
            #"{"code":"OTHER-123","mobile":"10000000000","expireTime":300}"#,
            #"{"identityCode":"CS-SAMPLE-001"}"#,
            #"{"identityCode":null,"expireTime":300}"#,
            #"{"identityCode":"CS-SAMPLE-001","expireTime":0}"#,
            #"{"identityCode":"CS******88","expireTime":300}"#,
            #"{"identityCode":"CS-SAMPLE-001","expireTime":9999999999999}"#,
            #"{"identityCode":"CS-SAMPLE-001","expireTime":-3}"#,
            #"{"identityCode":"CS-SAMPLE-001","expireTime":0.1}"#,
            #"{"identityCode":"CS-SAMPLE-001","success":false,"expireTime":20}"#,
            jsonStringLiteral("malformed"),
        ]
        for bad in invalidPayloads {
            XCTAssertThrowsError(try parseCainiao(#"{"model":\#(bad)}"#)) { error in
                guard case PlatformError.parseFailed = error else {
                    return XCTFail("Expected parseFailed for \(bad), got \(error)")
                }
                XCTAssertFalse(error.localizedDescription.contains("CS-SAMPLE"))
            }
        }
        XCTAssertThrowsError(try parseCainiao(#"{"model":\#(sampleModel)}"#, now: Int64.max))
    }

    func testRequiresUserActionEvenIfAnOldCodeIsPresent() throws {
        for flag in ["needBindPhone", "needVerify", "needAuth"] {
            XCTAssertThrowsError(try parseCainiao(#"{"\#(flag)":true,"model":\#(sampleModel)}"#)) { error in
                guard case PlatformError.needActivate = error else {
                    return XCTFail("Expected needActivate for \(flag), got \(error)")
                }
            }
        }
        XCTAssertThrowsError(try parseCainiao(#"{"needLogin":1}"#)) { error in
            guard case PlatformError.needRelogin = error else {
                return XCTFail("Expected needRelogin, got \(error)")
            }
        }
        XCTAssertThrowsError(try parseCainiao(#"{"model":{"certificated":0,"weakCertificated":0,"xnCertificated":0}}"#)) { error in
            guard case PlatformError.needActivate = error else {
                return XCTFail("Expected needActivate, got \(error)")
            }
        }
    }

    func testClassifyExplicitOfficialStepsEvenWhenThereIsAnOldCode() throws {
        let flags: [(String, StationRequirement)] = [
            (#""needBindPhone":"True""#, .mobile),
            (#""needAuth":1"#, .authorization),
            (#""needVerify":"1""#, .verification),
            (#""errorCode":"WayBill-5026""#, .profile),
            (#""errorMsg":"手淘用户不存在""#, .profile),
        ]
        for (flag, expected) in flags {
            let reply = try parseTestJSONObject(
                #"{"data":{"data":{"identityCode":"SAMPLE-001","model":{\#(flag),"identityCode":"OLD-001","expireTime":30}}}}"#
            )
            for parser in [CainiaoIdentity.parse, CainiaoIdentity.parseTaobao] {
                XCTAssertThrowsError(try parser(reply, 0)) { error in
                    guard case PlatformError.needActivate(_, _, let requirement) = error else {
                        return XCTFail("Expected needActivate, got \(error)")
                    }
                    XCTAssertEqual(expected, requirement)
                    XCTAssertFalse(error.localizedDescription.contains("OLD-001"))
                }
            }
        }
    }

    func testAmbiguousFlagsDoNotExposeASuspectCodeOrAssertVerificationIsRequired() throws {
        XCTAssertThrowsError(
            try parseCainiao(#"{"model":{"certificated":false,"weakCertificated":"0","xnCertificated":0,"identityCode":"OLD-001","expireTime":30}}"#)
        ) { error in
            guard case PlatformError.needActivate(_, _, let requirement) = error else {
                return XCTFail("Expected needActivate, got \(error)")
            }
            XCTAssertEqual(.checkWeb, requirement)
            XCTAssertFalse(error.localizedDescription.contains("OLD-001"))
        }
    }

    func testIssuedBarcodeWithPositiveLifetimeIsNotHiddenByChannelFlagsAlone() throws {
        let flags = #""certificated":false,"weakCertificated":0,"xnCertificated":"0""#
        let payload = #"{"data":{"success":true,"model":{\#(flags),"identityCode":"CSDEMO0123456789TEST","expireTime":"1440"}}}"#
        let result = try parseCainiao(payload)
        XCTAssertEqual("CSDEMO0123456789TEST", result.content)
        XCTAssertEqual(1_440_100, result.expireAt)
        XCTAssertEqual(.barcode, result.type)

        let nonCs = try parseCainiao(#"{"data":{"success":true,"model":{\#(flags),"identityCode":"CNDEMO0123456789TEST","expireTime":"600"}}}"#)
        XCTAssertEqual("CNDEMO0123456789TEST", nonCs.content)
        XCTAssertEqual(600_100, nonCs.expireAt)
        XCTAssertEqual(.barcode, nonCs.type)

        for negative in ["needVerify", "needLogin", "needAuth", "needBindPhone"] {
            let blocked = payload.replacingOccurrences(of: #""success":true"#, with: #""success":true,"\#(negative)":true"#)
            XCTAssertThrowsError(try parseCainiao(blocked)) { error in
                switch error {
                case PlatformError.needActivate, PlatformError.needRelogin:
                    break
                default:
                    XCTFail("Unexpected error for \(negative): \(error)")
                }
            }
        }
        XCTAssertThrowsError(try parseCainiao(payload.replacingOccurrences(of: #""success":true"#, with: #""success":false"#))) { error in
            guard case PlatformError.parseFailed = error else {
                return XCTFail("Expected parseFailed, got \(error)")
            }
        }
    }

    func testWebOnlyStatusDoesNotSubstituteOrGuessACode() throws {
        let flags = #""certificated":false,"weakCertificated":0,"xnCertificated":false"#
        let cases = [
            #""identityCode":"CSDEMO0123456789TEST""#,
            #""identityCode":"CSDEMO0123456789TEST","expireTime":0"#,
            #""identityCode":"CSDEMO*******TEST","expireTime":120"#,
            #""identityCode":12345678901,"expireTime":120"#,
            #""mobile":"10000001234","expireTime":120"#,
        ]
        for rest in cases {
            XCTAssertThrowsError(try parseCainiao(#"{"model":{\#(flags),\#(rest)}}"#)) { error in
                guard case PlatformError.needActivate(_, _, let requirement) = error else {
                    return XCTFail("Expected needActivate, got \(error)")
                }
                XCTAssertEqual(.checkWeb, requirement)
            }
        }
    }

    func testExplicitChallengeHasPriorityOverAmbiguousFlags() throws {
        let flags = #""certificated":false,"weakCertificated":false,"xnCertificated":false"#
        XCTAssertThrowsError(
            try parseCainiao(#"{"needVerify":true,"model":{\#(flags),"identityCode":"OLD-001","expireTime":30}}"#)
        ) { error in
            guard case PlatformError.needActivate(_, _, let requirement) = error else {
                return XCTFail("Expected needActivate, got \(error)")
            }
            XCTAssertEqual(.verification, requirement)
        }
    }

    func testProbeRejectsExpiredSessionFirstAndDoesNotTreatMissingCodesAsMissingRegistration() throws {
        XCTAssertNoThrow(try CainiaoIdentity.checkAccess(try parseTestJSONObject(#"{"data":{"time":100}}"#)))
        XCTAssertThrowsError(try CainiaoIdentity.checkAccess(try parseTestJSONObject(#"{"data":{"success":false}}"#))) { error in
            guard case PlatformError.parseFailed = error else { return XCTFail("\(error)") }
        }
        XCTAssertThrowsError(try CainiaoIdentity.checkAccess(try parseTestJSONObject(#"{"needBindPhone":true,"data":{"data":{"needLogin":true}}}"#))) { error in
            guard case PlatformError.needRelogin = error else { return XCTFail("\(error)") }
        }
        XCTAssertThrowsError(try CainiaoIdentity.checkAccess(try parseTestJSONObject(#"{"data":{"code":"waybill-5026"}}"#))) { error in
            guard case PlatformError.needActivate = error else { return XCTFail("\(error)") }
        }
        for payload in ["{}", #"{"success":true}"#, #"{"errorMsg":"temporary error"}"#] {
            XCTAssertThrowsError(try parseCainiao(payload)) { error in
                guard case PlatformError.parseFailed = error else { return XCTFail("\(error)") }
            }
        }
    }

    func testTopLevelFailureWinsOverNestedData() throws {
        let response = try parseTestJSONObject(#"{"success":"False","data":{"model":\#(sampleModel)}}"#)
        XCTAssertThrowsError(try CainiaoIdentity.parse(response, requestedAt: 0)) { error in
            guard case PlatformError.parseFailed = error else { return XCTFail("\(error)") }
        }
    }

    // MARK: - TaobaoLoginClientTest (1:1 port)

    private struct LoginFixture {
        let transport: MockPickupHTTPTransport
        let client: TaobaoLoginClient
        let adapter: TaobaoAdapter

        init(_ replies: [PickupHTTPResponse], sms: Bool = true) {
            var all: [PickupHTTPResponse] = []
            if sms {
                all.append(PickupHTTPResponse(
                    statusCode: 200,
                    bodyString: #"{"csrfId":"1234abcd"}"#,
                    setCookies: ["step=one; Secure"]
                ))
                all.append(PickupHTTPResponse(
                    statusCode: 200,
                    bodyString: #"{"hasError":false,"content":{"data":{"smsToken":"fake"}}}"#
                ))
            }
            all.append(contentsOf: replies)
            self.transport = MockPickupHTTPTransport(replies: all)
            self.client = TaobaoLoginClient(http: transport)
            self.adapter = TaobaoAdapter(http: transport)
        }

        func signIn(code: String = "0123") async throws -> SmsLoginOutcome {
            try await client.sendSms(phone: "test-phone")
            return try await client.login(phone: "test-phone", smsCode: code)
        }
    }

    func testWebLoginAndVerificationAcceptCompactOrSpacedCookieHeaders() {
        let header = "cookie2=test==;unb=first;  unb=updated; invalid; =ignored; "
        let fromPage = TaobaoCookieStore.parse(header)
        XCTAssertEqual("cookie2=test==; unb=updated", fromPage.header())

        let client = LoginFixture([]).client
        client.cookies["step"] = "one"
        client.cookies["unb"] = "old"
        let merged = client.mergeWebviewCookies(header)
        XCTAssertEqual("one", merged["step"])
        XCTAssertEqual(fromPage["unb"], merged["unb"])
        XCTAssertEqual(fromPage["cookie2"], merged["cookie2"])
        XCTAssertEqual(merged.header(), TaobaoCookieStore.parse(merged.header()).header())
    }

    func testBothMarkersAreRequiredAndBusinessErrorsAreNotLeaked() async throws {
        let ok = LoginFixture([PickupHTTPResponse(statusCode: 200, bodyString: #"{"loginResult":"success"}"#, setCookies: verifiedCookies)])
        let outcome = try await ok.signIn()
        guard case .done = outcome else { return XCTFail("Expected .done") }
        XCTAssertEqual(3, ok.transport.requests.count)
        XCTAssertEqual("step=one", ok.transport.requests.last?.value(forHTTPHeaderField: "Cookie"))

        let missing = LoginFixture([PickupHTTPResponse(statusCode: 200, bodyString: #"{"hasError":false}"#, setCookies: Array(verifiedCookies.prefix(1)))])
        do {
            _ = try await missing.signIn()
            XCTFail("Expected incomplete")
        } catch let error as TaobaoLoginException {
            XCTAssertEqual(.incomplete, error.issue)
        }

        let cases: [(String, TaobaoLoginIssue)] = [
            ("验证码已过期", .codeExpired),
            ("验证码不正确", .codeInvalid),
            ("获取次数已达上限", .rateLimit),
            ("需要安全验证", .verifyOnWeb),
        ]
        for (hint, expected) in cases {
            let f = LoginFixture([PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"hasError":false,"content":{"data":{"titleMsg":"\#(hint) private-value"}}}"#
            )])
            do {
                _ = try await f.signIn()
                XCTFail("Expected \(expected)")
            } catch let ex as TaobaoLoginException {
                XCTAssertEqual(expected, ex.issue)
                XCTAssertFalse(ex.issue.prompt.contains("private-value"))
                XCTAssertFalse(ex.localizedDescription.contains("private-value"))
            }
        }
    }

    func testNestedFailureIsNotHiddenByTopLevelSuccessOrTreatedAsBadSms() async throws {
        let failed = LoginFixture([PickupHTTPResponse(
            statusCode: 200,
            bodyString: #"{"success":true,"content":{"data":{"success":false,"errorMsg":"请完成安全校验"}}}"#,
            setCookies: verifiedCookies
        )])
        do {
            _ = try await failed.signIn()
            XCTFail("Expected verifyOnWeb")
        } catch let ex as TaobaoLoginException {
            XCTAssertEqual(.verifyOnWeb, ex.issue)
        }

        let success = LoginFixture([PickupHTTPResponse(
            statusCode: 200,
            bodyString: #"{"content":{"data":{"titleMsg":"成功","loginResult":"success"}}}"#,
            setCookies: verifiedCookies
        )])
        guard case .done = try await success.signIn() else {
            return XCTFail("Expected .done")
        }
    }

    func testMalformedCodeNeverSubmitsLogin() async throws {
        let f = LoginFixture([])
        do {
            _ = try await f.signIn(code: "123456")
            XCTFail("Expected codeFormat")
        } catch let ex as TaobaoLoginException {
            XCTAssertEqual(.codeFormat, ex.issue)
        }
        XCTAssertEqual(2, f.transport.requests.count)
    }

    func testEscapedRedirectAndRelativeLocationAreConsumedOnlyOnce() async throws {
        let f = LoginFixture([
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"hasError":false,"content":{"data":{"redirectUrl":"https:\/\/passport.taobao.com\/first?a=1\u0026b=2"}}}"#),
            PickupHTTPResponse(statusCode: 302, bodyString: "", setCookies: Array(verifiedCookies.prefix(1)), location: "/finish"),
            PickupHTTPResponse(statusCode: 200, bodyString: "done", setCookies: Array(verifiedCookies.dropFirst())),
        ])
        guard case .done = try await f.signIn() else { return XCTFail("Expected .done") }
        XCTAssertEqual(5, f.transport.requests.count)
        let fourthUrl = try XCTUnwrap(f.transport.requests[3].url)
        let queryB = URLComponents(url: fourthUrl, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "b" })?.value
        XCTAssertEqual("2", queryB)
        XCTAssertEqual("/finish", f.transport.requests.last?.url?.path)
        XCTAssertTrue(f.transport.requests.last?.value(forHTTPHeaderField: "Cookie")?.contains("cookie2=test-only") == true)
    }

    func testVerificationPageMustBeCompletedByUser() async throws {
        let f = LoginFixture([PickupHTTPResponse(statusCode: 302, bodyString: "", location: "https://passport.taobao.com/iv/verify_modes.htm")])
        guard case .riskCheck = try await f.signIn() else { return XCTFail("Expected riskCheck") }
        XCTAssertEqual(3, f.transport.requests.count)

        let second = LoginFixture([
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"redirectUrl":"/verify"}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: "window.ivModel = {}"),
        ])
        guard case .riskCheck = try await second.signIn() else { return XCTFail("Expected riskCheck") }
        XCTAssertEqual(4, second.transport.requests.count)
    }

    func testRejectsForeignOrLoopingRedirectsAndUnexpectedResponses() async throws {
        for location in ["https://example.org/form", "http://login.m.taobao.com/form", "//fake.taobao.com.example.org/"] {
            let f = LoginFixture([PickupHTTPResponse(statusCode: 302, bodyString: "", location: location)])
            do {
                _ = try await f.signIn()
                XCTFail("Expected verifyOnWeb for \(location)")
            } catch let ex as TaobaoLoginException {
                XCTAssertEqual(.verifyOnWeb, ex.issue)
            }
            XCTAssertEqual(3, f.transport.requests.count)
        }

        let loop = LoginFixture([
            PickupHTTPResponse(statusCode: 302, bodyString: "", location: "/a"),
            PickupHTTPResponse(statusCode: 302, bodyString: "", location: "/a"),
        ])
        do {
            _ = try await loop.signIn()
            XCTFail("Expected loop rejection")
        } catch is TaobaoLoginException {
            // expected
        }
        XCTAssertEqual(4, loop.transport.requests.count)

        let malformed = LoginFixture([PickupHTTPResponse(statusCode: 200, bodyString: "<html>not a login response</html>")])
        do {
            _ = try await malformed.signIn()
            XCTFail("Expected unsupportedResponse")
        } catch let ex as TaobaoLoginException {
            XCTAssertEqual(.unsupportedResponse, ex.issue)
        }
    }

    func testAccountSelectionCarriesOnlyTheChosenOptionAndDoesNotRepeatTheFinalPage() async throws {
        let f = LoginFixture([
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"hasError":false,"content":{"redirectUrl":"/multiAccountSelect.htm"}}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: #"window.viewData = {"mutiAccountDOS":[{"uniqId":"one&two","taobaoNick":"sample"}],"returnUrl":"https://passport.taobao.com/continue.htm?test=1"}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: "done", setCookies: verifiedCookies),
        ])
        guard case .needSelectAccount(let accounts) = try await f.signIn() else {
            return XCTFail("Expected needSelectAccount")
        }
        XCTAssertEqual(1, accounts.count)
        XCTAssertEqual("sample", accounts[0].nick)

        do {
            _ = try await f.client.selectAccount(uniqId: "unknown")
            XCTFail("Expected failure for unknown uniqId")
        } catch is TaobaoLoginException {
            // expected
        }

        guard case .done = try await f.client.selectAccount(uniqId: accounts[0].uniqId) else {
            return XCTFail("Expected .done")
        }
        let lastUrl = try XCTUnwrap(f.transport.requests.last?.url)
        let uniqParam = URLComponents(url: lastUrl, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "uniqId" })?.value
        XCTAssertEqual("one&two", uniqParam)
        XCTAssertEqual(5, f.transport.requests.count)
        XCTAssertTrue(f.client.pendingAccounts.isEmpty)
    }

    func testWebLoginThenExplicitStationSelectionAndReturnShareOneVerifiedSession() async throws {
        let fixture = LoginFixture([
            aliveReply,
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["FAIL_BIZ::waybill-5026 手淘用户不存在"]}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS::ok"],"data":{"data":{"needBindPhone":true}}}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS::ok"],"data":{"model":{"identityCode":"DEMO-001","expireTime":30}}}"#),
        ], sms: false)

        let session = PickupSessionRepository(store: PickupCredentialStore(keychain: InMemoryKeychainStore()))
        try session.upsert(try await fixture.adapter.completeWebViewLogin(webviewCookieHeader: syntheticHeader))
        let cred = try XCTUnwrap(session.credential(for: .taobao))
        XCTAssertEqual(1, fixture.transport.requests.count)

        do {
            _ = try await fixture.adapter.fetchIdentityCode(cred: cred)
            XCTFail("Expected profile requirement")
        } catch PlatformError.needActivate(_, _, let req) {
            XCTAssertEqual(.profile, req)
        }

        do {
            _ = try await fixture.adapter.fetchCainiaoOutbound(cred: cred)
            XCTFail("Expected mobile requirement")
        } catch PlatformError.needActivate(_, _, let req) {
            XCTAssertEqual(.mobile, req)
        }

        XCTAssertTrue(session.loginState(for: .taobao).loggedIn)
        let code = try await fixture.adapter.fetchCainiaoOutbound(cred: cred)
        XCTAssertEqual("DEMO-001", code.content)
        XCTAssertEqual(4, fixture.transport.requests.count)
        XCTAssertTrue(fixture.transport.requests.allSatisfy { ($0.value(forHTTPHeaderField: "Cookie") ?? "").contains("unb=demo") })
    }

    func testFailedWebAccountSwitchNeverReplacesTheExistingLogin() async throws {
        let failedProbes = [
            expiredReply,
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS"],"data":{"needLogin":true}}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS"],"data":{"success":false}}"#),
            PickupHTTPResponse(statusCode: 429, bodyString: "busy"),
        ]
        for probe in failedProbes {
            let fixture = LoginFixture([aliveReply, probe], sms: false)
            let store = PickupCredentialStore(keychain: InMemoryKeychainStore())
            let session = PickupSessionRepository(store: store)
            try session.upsert(try await fixture.adapter.completeWebViewLogin(webviewCookieHeader: syntheticHeader))
            let previous = store.load(platform: PickupPlatform.taobao.rawValue)

            do {
                try session.upsert(try await fixture.adapter.completeWebViewLogin(webviewCookieHeader: "cookie2=other;unb=other"))
                XCTFail("Expected failure")
            } catch {
                XCTAssertFalse(error.localizedDescription.contains("other"))
            }
            XCTAssertEqual(previous, store.load(platform: PickupPlatform.taobao.rawValue))
            XCTAssertTrue(session.loginState(for: .taobao).loggedIn)
        }
    }

    func testSingleAccountSmsVerifiesBeforeReturningAndDoesNotReuseTheCode() async throws {
        for isAlive in [false, true] {
            let probe = isAlive ? aliveReply : expiredReply
            let fixture = LoginFixture([
                PickupHTTPResponse(statusCode: 200, bodyString: #"{"success":true}"#, setCookies: verifiedCookies),
                probe,
            ])
            try await fixture.adapter.sendSmsCode(phone: "test-phone")
            XCTAssertTrue(fixture.adapter.hasPendingSms)

            if isAlive {
                guard case .done = try await fixture.adapter.smsLogin(phone: "test-phone", smsCode: "0123") else {
                    return XCTFail("Expected .done")
                }
            } else {
                do {
                    _ = try await fixture.adapter.smsLogin(phone: "test-phone", smsCode: "0123")
                    XCTFail("Expected expired failure")
                } catch is TaobaoLoginException {
                    // expected
                }
            }
            XCTAssertFalse(fixture.adapter.hasPendingSms)
            do {
                _ = try await fixture.adapter.smsLogin(phone: "test-phone", smsCode: "0123")
                XCTFail("Code must not be reused")
            } catch is TaobaoLoginException {
                // expected
            }
            XCTAssertEqual(4, fixture.transport.requests.count)
        }
    }

    func testMultiAccountChoiceStillRequiresPlatformVerification() async throws {
        let f = LoginFixture([
            PickupHTTPResponse(statusCode: 200, bodyString: #"{"hasError":false,"content":{"redirectUrl":"/multiAccountSelect.htm"}}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: #"window.viewData = {"mutiAccountDOS":[{"uniqId":"one","taobaoNick":"sample"}],"returnUrl":"https://passport.taobao.com/continue.htm?test=1"}"#),
            PickupHTTPResponse(statusCode: 200, bodyString: "done", setCookies: verifiedCookies),
            expiredReply,
        ])
        try await f.adapter.sendSmsCode(phone: "test-phone")
        guard case .needSelect(let accounts) = try await f.adapter.smsLogin(phone: "test-phone", smsCode: "0123") else {
            return XCTFail("Expected needSelect")
        }
        XCTAssertEqual(4, f.transport.requests.count)
        do {
            _ = try await f.adapter.selectAccount(uniqId: accounts[0].uniqId)
            XCTFail("Expected sessionExpired")
        } catch let ex as TaobaoLoginException {
            XCTAssertEqual(.sessionExpired, ex.issue)
        }
        XCTAssertEqual(6, f.transport.requests.count)
        XCTAssertFalse(f.adapter.hasPendingSms)
    }

    func testDismissingVerificationDiscardsOnlyThePendingAttempt() async throws {
        let f = LoginFixture([PickupHTTPResponse(statusCode: 302, bodyString: "", location: "https://passport.taobao.com/iv/verify_modes.htm")])
        try await f.adapter.sendSmsCode(phone: "test-phone")
        guard case .riskCheck = try await f.adapter.smsLogin(phone: "test-phone", smsCode: "0123") else {
            return XCTFail("Expected riskCheck")
        }
        f.adapter.discardPendingLogin()
        do {
            _ = try await f.adapter.completeRiskCheck(webviewCookieHeader: syntheticHeader)
            XCTFail("Expected failure after discard")
        } catch PlatformError.parseFailed {
            // expected
        }
        XCTAssertTrue(f.adapter.pendingAccounts.isEmpty)
        XCTAssertFalse(f.adapter.hasPendingSms)
        XCTAssertEqual(3, f.transport.requests.count)
    }

    func testExplicitStationConsentBlocksStaleParcelListsAndStopsFurtherLookups() async throws {
        let denied = PickupHTTPResponse(statusCode: 200, bodyString: #"{"ret":["SUCCESS"],"data":{"data":{"needAuth":true,"stationPackageAssembleList":[]}}}"#)
        let fixture = LoginFixture([aliveReply, denied, denied], sms: false)
        let credential = try await fixture.adapter.completeWebViewLogin(webviewCookieHeader: syntheticHeader)

        do {
            _ = try await fixture.adapter.fetchExpressList(cred: credential, page: 1)
            XCTFail("Expected authorization error")
        } catch PlatformError.needActivate(_, _, let req) {
            XCTAssertEqual(.authorization, req)
        }
        XCTAssertEqual(2, fixture.transport.requests.count)

        do {
            _ = try await fixture.adapter.lookupWaybill(cred: credential, expressId: "SF123456789012", listChecked: true)
            XCTFail("Expected authorization error")
        } catch PlatformError.needActivate(_, _, let req) {
            XCTAssertEqual(.authorization, req)
        }
        XCTAssertEqual(3, fixture.transport.requests.count)
    }

    // MARK: - MtH5Signer & TaobaoMtopClient & TaobaoAdapter extra coverage

    func testMtH5SignerTokenExtractionAndSignature() {
        XCTAssertEqual("abcdef123456", MtH5Signer.extractToken("abcdef123456_1700000000000"))
        XCTAssertEqual("", MtH5Signer.extractToken(nil))
        XCTAssertEqual("", MtH5Signer.extractToken(""))
        let sign = MtH5Signer.sign(token: "tok", t: "1700000000000", appKey: MtH5Signer.appKey, data: "{}")
        XCTAssertEqual(sign, MtH5Signer.md5Hex("tok&1700000000000&12574478&{}"))
        XCTAssertEqual(sign.count, 32)
    }

    func testMtopClientRefreshesTokenOnceOnTokenEmptyAndRetriesWithNewSignature() async throws {
        let transport = MockPickupHTTPTransport(replies: [
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"ret":["FAIL_SYS_TOKEN_EMPTY::令牌为空"]}"#,
                setCookies: ["_m_h5_tk=newtok123_1700000000000; Path=/", "_m_h5_tk_enc=enc999; Path=/"]
            ),
            PickupHTTPResponse(
                statusCode: 200,
                bodyString: #"{"ret":["SUCCESS::调用成功"],"data":{"ok":true}}"#
            ),
        ])
        let mtop = TaobaoMtopClient(http: transport, nowMs: { 1_700_000_000_000 })
        let cred = PickupCredential(platform: .taobao, token: "cookie2=abc; unb=123", capturedAt: 42)

        let res = try await mtop.request(cred: cred, api: "mtop.test.api", version: "1.0", data: "{}")
        XCTAssertEqual(res.optObject("data")?.optBool("ok"), true)
        XCTAssertEqual(transport.requests.count, 2)
        XCTAssertEqual(transport.followRedirectsFlags, [false, false])

        let secondReq = transport.requests[1]
        XCTAssertTrue((secondReq.value(forHTTPHeaderField: "Cookie") ?? "").contains("_m_h5_tk=newtok123_1700000000000"))
        XCTAssertTrue((secondReq.value(forHTTPHeaderField: "Cookie") ?? "").contains("_m_h5_tk_enc=enc999"))
        let expectedSign = MtH5Signer.sign(token: "newtok123", t: "1700000000000", data: "{}")
        let actualSign = URLComponents(url: try XCTUnwrap(secondReq.url), resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "sign" })?.value
        XCTAssertEqual(actualSign, expectedSign)
    }

    func testTaobaoAdapterFetchExpressListAndDetail() async throws {
        let stationResponse = #"""
        {
          "ret": ["SUCCESS::调用成功"],
          "data": {
            "data": {
              "stationPackageAssembleList": [
                {
                  "stationMessageDTO": { "stationName": "东区菜鸟驿站", "stationAddress": "1号楼" },
                  "groupList": [
                    {
                      "certainPickupWaybillList": [
                        {
                          "waybillNo": "YT123456789012",
                          "pickupCode": "8-2-1044",
                          "stationId": "ST001",
                          "stationType": "XY",
                          "upCpCode": "YTO",
                          "status": "3",
                          "collectionTime": "2026-10-24 10:00:00"
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          }
        }
        """#
        let emptyStation = #"{"ret":["SUCCESS::调用成功"],"data":{"data":{"stationPackageAssembleList":[]}}}"#
        let detailResponse = #"""
        {
          "ret": ["SUCCESS::调用成功"],
          "data": {
            "data": {
              "pkgBasicInfo": { "pkgStatus": "待取件", "name": "张*" },
              "pkgLogicDetailList": [
                { "currentStatus": "已入库", "timeNode": "2026-10-24 10:00", "traceDesc": "包裹已到达东区菜鸟驿站" }
              ]
            }
          }
        }
        """#
        let transport = MockPickupHTTPTransport(replies: [
            PickupHTTPResponse(statusCode: 200, bodyString: stationResponse), // XY p1
            PickupHTTPResponse(statusCode: 200, bodyString: emptyStation),    // XY p2
            PickupHTTPResponse(statusCode: 200, bodyString: emptyStation),    // YZ p1
            PickupHTTPResponse(statusCode: 200, bodyString: emptyStation),    // XN p1
            PickupHTTPResponse(statusCode: 200, bodyString: detailResponse),  // logicdetail
        ])
        let adapter = TaobaoAdapter(http: transport)
        let cred = PickupCredential(platform: .taobao, token: "cookie2=a; unb=1", capturedAt: 1)

        let items = try await adapter.fetchExpressList(cred: cred, page: 1)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items[0].trackingNo, "YT123456789012")
        XCTAssertEqual(items[0].pickupCode, "8-2-1044")
        XCTAssertEqual(items[0].station, "东区菜鸟驿站")
        XCTAssertEqual(items[0].stationAddress, "1号楼")

        let fetchedDetail = try await adapter.fetchDetail(cred: cred, item: items[0])
        let detail = try XCTUnwrap(fetchedDetail)
        XCTAssertEqual(detail.statusDesc, "待取件")
        XCTAssertEqual(detail.courier, "YTO")
        XCTAssertEqual(detail.receiver, "张*")
        XCTAssertEqual(detail.tracks.count, 1)
        XCTAssertEqual(detail.tracks[0].opName, "已入库")
    }
}
