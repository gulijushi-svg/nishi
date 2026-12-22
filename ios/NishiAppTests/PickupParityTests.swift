import Foundation
import NishiCore
import XCTest
@testable import NishiApp

@MainActor
final class PickupParityTests: XCTestCase {
    // MARK: - Bundled Resources & PddWebAntiContent HTML Assembly

    func testBundledPickupResourcesArePresentAndReadable() throws {
        let shim = try PickupBundleResources.readText(named: "module_8oxB", withExtension: "js")
        let fbeZ = try PickupBundleResources.readText(named: "module_fbeZ", withExtension: "js")
        let geetest = try PickupBundleResources.readText(named: "sf_geetest", withExtension: "html")

        XCTAssertFalse(shim.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        XCTAssertFalse(fbeZ.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        XCTAssertTrue(geetest.contains("initGeetest4"))
        XCTAssertTrue(geetest.contains("d6ee898c223af2b2374447d5af25d51b"))
        XCTAssertTrue(geetest.contains("AndroidCaptcha"))
    }

    func testPddWebAntiContentHTMLAssemblyStripsPrefixAndQuotesCleanly() throws {
        let html = try PddWebAntiContent.buildHTML(
            shimJS: "e.ok = '8oxB';",
            fbeZJS: "  fbeZ:function(m,e,r){ m.exports = function(){ return { messagePackSync: function(){ return Promise.resolve('x'.repeat(60)); } }; }; }"
        )
        XCTAssertTrue(html.contains("var registry={};"))
        XCTAssertTrue(html.contains("window.startAnti = function(serverTime)"))
        XCTAssertTrue(html.contains("messagePackSync()"))
        XCTAssertFalse(html.contains("fbeZ:function"))
        XCTAssertEqual(PddWebAntiContent.trimFbeZPrefix("   fbeZ:function(){}"), "function(){}")
        XCTAssertEqual(PddWebAntiContent.trimFbeZPrefix("function(){}"), "function(){}")

        let validAC = String(repeating: "a", count: 80)
        let parsedOk = PddWebAntiContent.parsePollResult("\(validAC)|")
        XCTAssertEqual(parsedOk.value, validAC)
        XCTAssertNil(parsedOk.error)

        let parsedErr = PddWebAntiContent.parsePollResult("null|boom")
        XCTAssertNil(parsedErr.value)
        XCTAssertEqual(parsedErr.error, "boom")

        let parsedPending = PddWebAntiContent.parsePollResult("null|")
        XCTAssertNil(parsedPending.value)
        XCTAssertNil(parsedPending.error)
    }

    // MARK: - Harmony Identity Code Helpers (Port of IdCodeHarmonyBehaviorTest.kt)

    func testHarmonyQrEncodableAsCode128DefaultsToBarcodeAndNonBarcodeStaysQr() {
        for payload in ["XNST0123456789012345", "DEMO SF 01", String(repeating: "A", count: 80)] {
            let code = IdentityCode(platform: .taobao, type: .qr, content: payload, expireAt: 60_000)
            XCTAssertTrue(canRenderIdentityCode(payload, type: .barcode))
            XCTAssertTrue(canToggleBarcodeFormat(code))
            XCTAssertEqual(resolveDisplayCodeType(code), .barcode)
            XCTAssertEqual(resolveDisplayCodeType(code, preferredBarcode: false), .qr)
            XCTAssertEqual(resolveDisplayCodeType(code, preferredBarcode: true), .barcode)
        }

        for qrOnly in ["示例身份码", String(repeating: "x", count: 81), String(repeating: "x", count: 512), "line1\nline2", "bad\u{7F}char"] {
            let code = IdentityCode(platform: .taobao, type: .qr, content: qrOnly, expireAt: 60_000)
            XCTAssertTrue(canRenderIdentityCode(qrOnly, type: .qr), qrOnly)
            XCTAssertFalse(canRenderIdentityCode(qrOnly, type: .barcode), qrOnly)
            XCTAssertFalse(canToggleBarcodeFormat(code), qrOnly)
            XCTAssertEqual(resolveDisplayCodeType(code), .qr)
            XCTAssertEqual(resolveDisplayCodeType(code, preferredBarcode: true), .qr)
        }

        for bad in ["", "   ", "Null", " null ", String(repeating: "x", count: 513)] {
            XCTAssertFalse(canRenderIdentityCode(bad, type: .qr), bad)
            XCTAssertFalse(canRenderIdentityCode(bad, type: .barcode), bad)
        }
        XCTAssertFalse(canRenderIdentityCode("https://example.com/code.png", type: .imageUrl))

        let nativeBarcode = IdentityCode(platform: .sf, type: .barcode, content: "DEMO-SF-NOT-VALID-1", expireAt: 60_000)
        XCTAssertFalse(canToggleBarcodeFormat(nativeBarcode))
        XCTAssertEqual(resolveDisplayCodeType(nativeBarcode, preferredBarcode: false), .barcode)
    }

    func testCountdownFormattingAndFullscreenLayoutMatchAndroid() {
        XCTAssertEqual(formatIdentityCountdown(nil), "")
        XCTAssertEqual(formatIdentityCountdown(0), "")
        XCTAssertEqual(formatIdentityCountdown(-5), "")
        XCTAssertEqual(formatIdentityCountdown(5), "0:05 后失效")
        XCTAssertEqual(formatIdentityCountdown(65), "1:05 后失效")
        XCTAssertEqual(formatIdentityCountdown(3600), "60:00 后失效")

        let portraitBar = computeFullscreenCodeLayout(width: 360, height: 790, type: .barcode, demo: false)
        XCTAssertEqual(portraitBar.rotationDegrees, 90)
        XCTAssertGreaterThan(portraitBar.barcodeLength, 360)
        XCTAssertLessThanOrEqual(portraitBar.barcodeLength, 790 - 150)

        let landscapeBar = computeFullscreenCodeLayout(width: 790, height: 360, type: .barcode, demo: false)
        XCTAssertEqual(landscapeBar.rotationDegrees, 0)
        XCTAssertGreaterThan(landscapeBar.barcodeLength, 360)

        let portraitQr = computeFullscreenCodeLayout(width: 360, height: 790, type: .qr, demo: false)
        XCTAssertEqual(portraitQr.rotationDegrees, 0)
        XCTAssertLessThanOrEqual(portraitQr.qrSize + 64, 360)

        let demoBar = computeFullscreenCodeLayout(width: 360, height: 790, type: .barcode, demo: true)
        XCTAssertEqual(demoBar.rotationDegrees, 90)
        XCTAssertLessThan(demoBar.barcodeLength, portraitBar.barcodeLength)
    }

    // MARK: - PickupIdentityViewModel (Native Caching, Separation, Cainiao Fallback, Logout Wipe)

    func testIdentityViewModelCachesPerEntrySeparatingTaobaoAndCainiao() async throws {
        let clock = ParityClock(now: 10_000)
        let session = PickupSessionRepository(store: InMemoryPickupCredentialStore(), now: { clock.now })
        try session.upsert(PickupCredential(platform: .sf, token: "sf-1", capturedAt: 100))
        try session.upsert(PickupCredential(platform: .taobao, token: "tb-1", capturedAt: 101))
        try session.upsert(PickupCredential(platform: .pdd, token: "pdd-1", capturedAt: 102))

        let sf = StubAdapter(platform: .sf)
        sf.onIdentity = { _ in IdentityCode(platform: .sf, type: .barcode, content: "SF-CODE-1", expireAt: clock.now + 60_000) }
        let tb = StubAdapter(platform: .taobao)
        tb.onIdentity = { _ in IdentityCode(platform: .taobao, type: .qr, content: "TB-QR-1", expireAt: clock.now + 60_000) }
        tb.onOutbound = { _ in IdentityCode(platform: .taobao, type: .barcode, content: "CN-OUT-1", expireAt: clock.now + 60_000) }
        let pdd = StubAdapter(platform: .pdd)
        pdd.onIdentity = { _ in IdentityCode(platform: .pdd, type: .barcode, content: "PDD-CODE-1", expireAt: clock.now + 60_000) }

        let vm = PickupIdentityViewModel(
            registry: PickupPlatformRegistry(adapters: [.sf: sf, .taobao: tb, .pdd: pdd]),
            session: session,
            choiceModel: PickupIdentityModel(store: MemoryIdentityPreferenceStore()),
            nowMs: { clock.now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) }
        )

        vm.activate(useInlineCainiao: true)
        try await waitUntil { vm.state.code?.content == "SF-CODE-1" }
        XCTAssertEqual(sf.identityCalls, 1)

        vm.select(.taobao)
        try await waitUntil { vm.state.code?.content == "TB-QR-1" }
        XCTAssertEqual(tb.identityCalls, 1)

        vm.select(.cainiao)
        try await waitUntil { vm.state.code?.content == "CN-OUT-1" }
        XCTAssertEqual(tb.outboundCalls, 1)

        vm.select(.pdd)
        try await waitUntil { vm.state.code?.content == "PDD-CODE-1" }
        XCTAssertEqual(pdd.identityCalls, 1)

        // Switching back within expiry reuses cached code synchronously with zero refetches.
        clock.now += 10_000
        vm.select(.taobao)
        XCTAssertEqual(vm.state.code?.content, "TB-QR-1")
        XCTAssertFalse(vm.state.loading)

        vm.select(.cainiao)
        XCTAssertEqual(vm.state.code?.content, "CN-OUT-1")
        XCTAssertFalse(vm.state.loading)

        vm.select(.sf)
        XCTAssertEqual(vm.state.code?.content, "SF-CODE-1")
        XCTAssertEqual(sf.identityCalls, 1)
        XCTAssertEqual(tb.identityCalls, 1)
        XCTAssertEqual(tb.outboundCalls, 1)
        XCTAssertEqual(pdd.identityCalls, 1)

        // Replacing Taobao account evicts both Taobao and Cainiao caches while preserving SF.
        try session.upsert(PickupCredential(platform: .taobao, token: "tb-2", capturedAt: 200))
        try await waitUntil { vm.cachedCode(for: .taobao) == nil && vm.cachedCode(for: .cainiao) == nil }
        XCTAssertEqual(vm.cachedCode(for: .sf)?.content, "SF-CODE-1")

        vm.deactivate()
        XCTAssertNil(vm.state.code)
    }

    func testCainiaoNeedActivateFallsBackToInlineOwnerAndRecoversOnNativeCode() async throws {
        let clock = ParityClock(now: 10_000)
        let session = PickupSessionRepository(store: InMemoryPickupCredentialStore(), now: { clock.now })
        try session.upsert(PickupCredential(platform: .taobao, token: "tb-1", capturedAt: 101))
        try session.upsert(PickupCredential(platform: .pdd, token: "pdd-1", capturedAt: 102))

        let tb = StubAdapter(platform: .taobao)
        tb.onOutbound = { _ in
            throw PlatformError.needActivate(platform: .taobao, detail: "private", requirement: .checkWeb)
        }
        let pdd = StubAdapter(platform: .pdd)
        pdd.onIdentity = { _ in
            IdentityCode(platform: .pdd, type: .barcode, content: "TEST-PDD", expireAt: clock.now + 600_000)
        }

        let vm = PickupIdentityViewModel(
            registry: PickupPlatformRegistry(adapters: [.taobao: tb, .pdd: pdd]),
            session: session,
            choiceModel: PickupIdentityModel(store: MemoryIdentityPreferenceStore()),
            nowMs: { clock.now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) }
        )

        vm.openCainiao()
        vm.activate(useInlineCainiao: true)
        try await waitUntil { vm.state.inlineCainiaoOwner == 101 }
        XCTAssertEqual(vm.state.requirement, .checkWeb)
        XCTAssertFalse(vm.state.error?.contains("private") == true)
        XCTAssertTrue(vm.state.loggedIn)
        XCTAssertFalse(vm.consumeStationWeb())

        // Switching to PDD and back to Cainiao is synchronous with zero refetch.
        vm.select(.pdd)
        try await waitUntil { vm.state.code?.content == "TEST-PDD" }
        XCTAssertEqual(vm.state.inlineCainiaoOwner, 101)

        vm.select(.cainiao)
        XCTAssertEqual(vm.state.requirement, .checkWeb)
        XCTAssertFalse(vm.state.loading)
        XCTAssertNil(vm.state.code)
        XCTAssertEqual(tb.outboundCalls, 1)

        // Returning from station web retries natively and replaces inline web with native barcode.
        tb.onOutbound = { _ in
            IdentityCode(platform: .taobao, type: .barcode, content: "CN-NATIVE-2", expireAt: clock.now + 60_000)
        }
        vm.returnFromStationWeb()
        try await waitUntil { vm.state.code?.content == "CN-NATIVE-2" }
        XCTAssertNil(vm.state.inlineCainiaoOwner)
        XCTAssertEqual(tb.outboundCalls, 2)

        // Logout immediately clears native code and loggedIn state.
        session.clear(.taobao)
        try await waitUntil { !vm.state.loggedIn && vm.state.code == nil }
        XCTAssertNil(vm.cachedCode(for: .cainiao))
        vm.deactivate()
    }

    // MARK: - PickupAccountViewModel (SMS Hints, Validation, Storage Warning, Logout Wipe)

    func testAccountSmsValidationHintAndLogoutCleanup() async throws {
        let phone = "13800001234"
        var state = PickupAccountState(smsSentTo: phone, sfSmsSentTo: "13900005678")

        XCTAssertNil(PickupAccountState().taobaoSmsHint(for: phone))
        let hint = try XCTUnwrap(state.taobaoSmsHint(for: phone))
        XCTAssertFalse(hint.contains(phone))
        XCTAssertTrue(hint.contains("1234"))
        XCTAssertEqual(state.taobaoSmsHint(for: "13800009999"), "手机号已更改，请重新获取验证码")

        XCTAssertTrue(state.canSubmitSms(platform: .taobao, phone: phone, code: "0123"))
        XCTAssertFalse(state.canSubmitSms(platform: .taobao, phone: phone, code: "123456"))
        XCTAssertFalse(state.canSubmitSms(platform: .taobao, phone: phone, code: "123x"))
        XCTAssertTrue(state.canSubmitSms(platform: .sf, phone: "13900005678", code: "123456"))
        XCTAssertFalse(state.canSubmitSms(platform: .sf, phone: phone, code: "123456"))
        XCTAssertFalse(state.canSubmitSms(platform: .pdd, phone: phone, code: "123456"))
        state.busy = true
        XCTAssertFalse(state.canSubmitSms(platform: .taobao, phone: phone, code: "0123"))

        XCTAssertEqual(taobaoMobileSuffix(from: " 13800001234 "), "1234")
        for bad in [nil, "", "138****1234", "1380000123", "+8613800001234"] {
            XCTAssertNil(taobaoMobileSuffix(from: bad))
        }

        // Storage recovery warning surfaces once and logout clears credentials, web session, and barcode cache.
        let credStore = InMemoryPickupCredentialStore(
            initial: [SavedPickupCredential(platform: "TAOBAO", token: "tb", extra: ["mobile": phone], capturedAt: 100)],
            warning: PickupCredentialStore.storageInvalidatedMessage
        )
        let session = PickupSessionRepository(store: credStore)
        var cleanedPlatforms: [PickupPlatform] = []
        var clearedBarcodeCount = 0

        let vm = PickupAccountViewModel(
            registry: PickupPlatformRegistry(adapters: [
                .sf: StubAdapter(platform: .sf),
                .taobao: StubAdapter(platform: .taobao),
                .pdd: StubAdapter(platform: .pdd),
            ]),
            session: session,
            pddQrClient: PddQrClient(antiContent: StubAntiContent()),
            clearWebSession: { plat in cleanedPlatforms.append(plat) },
            clearBarcodeCache: { clearedBarcodeCount += 1 },
            autoVerify: false
        )
        XCTAssertEqual(vm.state.storageWarning, PickupCredentialStore.storageInvalidatedMessage)
        XCTAssertEqual(vm.state.tbMobileSuffix, "1234")

        vm.logout(platform: .taobao)
        try await waitUntil { cleanedPlatforms == [.taobao] }
        XCTAssertNil(session.credential(for: .taobao))
        XCTAssertEqual(clearedBarcodeCount, 1)
        XCTAssertNil(vm.state.tbMobileSuffix)
    }

    // MARK: - PickupExpressViewModel (Aggregation, Paste SMS, Mark Picked/Restore, Waybill Search)

    func testExpressViewModelPasteSmsLookupMarkPickedRestoreAndCrossLookup() async throws {
        let clock = ParityClock(now: 50_000)
        let credStore = InMemoryPickupCredentialStore()
        let localStore = InMemoryExpressLocalStore(now: { clock.now })
        let session = PickupSessionRepository(store: credStore, now: { clock.now })
        try session.upsert(PickupCredential(platform: .sf, token: "sf-tok", capturedAt: 100))
        try session.upsert(PickupCredential(platform: .pdd, token: "pdd-tok", capturedAt: 101))

        let sf = StubAdapter(platform: .sf)
        sf.onList = { _, page in
            guard page == 1 else { return [] }
            return [
                ExpressItem(id: "SF123456789012", platform: .sf, station: "顺丰校园站", trackingNo: "SF123456789012", status: .waitPickup),
                ExpressItem(id: "local-no-waybill", platform: .sf, station: "顺丰校园站", trackingNo: nil, status: .waitPickup),
            ]
        }
        let pdd = StubAdapter(platform: .pdd)
        pdd.onList = { _, _ in [] }
        pdd.onLookup = { _, no in
            PickupCode(expressId: no, platform: .pdd, code: "1009")
        }

        let vm = PickupExpressViewModel(
            registry: PickupPlatformRegistry(adapters: [.sf: sf, .pdd: pdd]),
            sessionRepo: session,
            store: localStore,
            nowMs: { clock.now },
            autoRefresh: true
        )
        try await waitUntil { !vm.ui.loading && vm.ui.stations.first?.items.count == 2 }
        // Cross-lookup is off by default: PDD lookup not called.
        XCTAssertEqual(pdd.lookupCalls, 0)

        // Enabling cross-lookup backfills missing pickup code from PDD.
        vm.setCrossLookup(true)
        try await waitUntil { !vm.ui.loading && vm.ui.stations.first?.items.first?.pickupCode == "1009" }
        XCTAssertEqual(pdd.lookupCalls, 1)

        // Paste SMS extraction flow (local-only, never uploads).
        let pasted = try XCTUnwrap(SmsCodeExtractor.extract(
            body: "【菜鸟驿站】运单号YT123456789012 取件码：A-12-0345",
            date: clock.now
        ))
        XCTAssertEqual(vm.addLocalPickup(pasted), "已加入本机待取件")
        XCTAssertEqual(vm.addLocalPickup(pasted), "待取件中已存在")
        XCTAssertEqual(vm.ui.smsPickups.count, 1)

        // Local waybill lookup hits pasted SMS instantly without hitting network.
        let beforeLookups = pdd.lookupCalls
        vm.lookupByTrackingNo("YT123456789012")
        XCTAssertEqual(vm.ui.searchResult?.code, "A-12-0345")
        XCTAssertEqual(pdd.lookupCalls, beforeLookups)

        // Verification SMS text must never extract a waybill number.
        vm.lookupByTrackingNo("运单号YT123456789012 验证码654321")
        XCTAssertNil(vm.ui.lastSearchedNo)
        XCTAssertNil(vm.ui.searchResult)

        // Mark picked moves online parcel to picked tab and strips code; restore brings it back.
        let onlineItem = try XCTUnwrap(vm.ui.stations.first?.items.first)
        vm.markPicked(onlineItem)
        XCTAssertTrue(vm.ui.picked.flatMap(\.items).contains { $0.trackingNo == "SF123456789012" && $0.pickupCode == nil })
        let pickedItem = try XCTUnwrap(vm.ui.picked.flatMap(\.items).first { $0.trackingNo == "SF123456789012" })
        vm.restorePicked(pickedItem)
        XCTAssertTrue(vm.ui.stations.flatMap(\.items).contains { $0.trackingNo == "SF123456789012" })

        // Deleting pasted SMS clears its entry and search result.
        vm.lookupByTrackingNo("YT123456789012")
        XCTAssertNotNil(vm.ui.searchResult)
        vm.deleteSmsPickup(id: pasted.id)
        XCTAssertTrue(vm.ui.smsPickups.isEmpty)
        XCTAssertNil(vm.ui.searchResult)
    }

    func testExpressViewModelDetailGuardsAndAccountLogoutWipesState() async throws {
        let clock = ParityClock(now: 100_000)
        let localStore = InMemoryExpressLocalStore(now: { clock.now })
        let session = PickupSessionRepository(store: InMemoryPickupCredentialStore(), now: { clock.now })
        try session.upsert(PickupCredential(platform: .sf, token: "sf-1", capturedAt: 100))

        let sf = StubAdapter(platform: .sf)
        sf.onList = { _, page in
            guard page == 1 else { return [] }
            return [ExpressItem(id: "SF999999999999", platform: .sf, station: "顺丰站", trackingNo: "SF999999999999", pickupCode: "88-99", status: .waitPickup)]
        }
        sf.onDetail = { _, item in
            ExpressDetail(trackingNo: item.trackingNo ?? item.id, statusDesc: "待取件", tracks: [
                TrackPoint(opName: "入库", opTime: "10:00", description: "已到站")
            ])
        }

        let vm = PickupExpressViewModel(
            registry: PickupPlatformRegistry(adapters: [.sf: sf]),
            sessionRepo: session,
            store: localStore,
            nowMs: { clock.now },
            autoRefresh: true
        )
        try await waitUntil { !vm.ui.loading && vm.ui.stations.first?.items.count == 1 }

        let parcel = try XCTUnwrap(vm.ui.stations.first?.items.first)
        vm.loadDetail(parcel)
        try await waitUntil { !vm.ui.detailLoading && vm.ui.detail?.trackingNo == "SF999999999999" }

        // Logout wipes lists, detail, and offline cache immediately.
        session.clear(.sf)
        try await waitUntil { vm.ui.stations.isEmpty && vm.ui.detailFor == nil }
        XCTAssertTrue(localStore.loadCachedPackages().isEmpty)
    }

    // MARK: - Helpers

    private func waitUntil(condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while !condition() && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(condition())
    }
}

private final class ParityClock: @unchecked Sendable {
    var now: Int64
    init(now: Int64) { self.now = now }
}

private struct StubAntiContent: PddAntiContentProviding {
    func generate() async throws -> String { String(repeating: "a", count: 80) }
}

private final class StubAdapter: PlatformAdapter, CainiaoOutboundProvider, @unchecked Sendable {
    let platform: PickupPlatform
    private let lock = NSLock()
    private var _identityCalls = 0
    private var _outboundCalls = 0
    private var _lookupCalls = 0

    var onIdentity: (@Sendable (PickupCredential) async throws -> IdentityCode)?
    var onOutbound: (@Sendable (PickupCredential) async throws -> IdentityCode)?
    var onList: (@Sendable (PickupCredential, Int) async throws -> [ExpressItem])?
    var onLookup: (@Sendable (PickupCredential, String) async throws -> PickupCode?)?
    var onDetail: (@Sendable (PickupCredential, ExpressItem) async throws -> ExpressDetail?)?

    var identityCalls: Int { lock.withLock { _identityCalls } }
    var outboundCalls: Int { lock.withLock { _outboundCalls } }
    var lookupCalls: Int { lock.withLock { _lookupCalls } }

    init(platform: PickupPlatform) {
        self.platform = platform
    }

    func sendSmsCode(phone: String) async throws {}
    func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
        PickupCredential(platform: platform, token: "tok", capturedAt: 1)
    }
    func loginUrl() -> String { "" }
    func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? { nil }
    func checkAlive(cred: PickupCredential) async throws -> Bool { true }

    func fetchIdentityCode(cred: PickupCredential) async throws -> IdentityCode {
        lock.withLock { _identityCalls += 1 }
        if let onIdentity { return try await onIdentity(cred) }
        throw PlatformError.parseFailed(platform: platform, detail: "stub")
    }

    func fetchCainiaoOutbound(cred: PickupCredential) async throws -> IdentityCode {
        lock.withLock { _outboundCalls += 1 }
        if let onOutbound { return try await onOutbound(cred) }
        throw PlatformError.parseFailed(platform: platform, detail: "stub")
    }

    func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] {
        if let onList { return try await onList(cred, page) }
        return []
    }

    func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? {
        lock.withLock { _lookupCalls += 1 }
        if let onLookup { return try await onLookup(cred, expressId) }
        return nil
    }

    func fetchDetail(cred: PickupCredential, item: ExpressItem) async throws -> ExpressDetail? {
        if let onDetail { return try await onDetail(cred, item) }
        return nil
    }
}
