import CoreGraphics
import CoreImage
import XCTest
@testable import NishiApp

@MainActor
final class PickupIdentitySwitchOptimizationTests: XCTestCase {
    private enum StubError: LocalizedError {
        case offline
        var errorDescription: String? { "网络不可用" }
    }

    func testSwitchingBackToCachedPlatformIsSynchronousWithZeroRefetch() async throws {
        let state = SwitchTestState(now: 10_000)
        let controller = PickupIdentityCodeController(
            initialEntry: .sf,
            nowMs: { state.now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) },
            fetcher: { entry in
                state.fetchCounts[entry, default: 0] += 1
                return PickupIdentityCode(
                    entry: entry,
                    content: "CODE-\(entry.rawValue.uppercased())",
                    defaultFormat: .barcode,
                    expiresAtMs: state.now + 180_000
                )
            }
        )

        controller.activate(entry: .sf, accountEpoch: 1)
        try await waitUntil { controller.code?.content == "CODE-SF" }
        controller.select(.pdd)
        try await waitUntil { controller.code?.content == "CODE-PDD" }

        for _ in 0..<50 {
            controller.select(.sf)
            // Must be available synchronously before any Task runs: no intermediate spinner.
            XCTAssertEqual(controller.entry, .sf)
            XCTAssertEqual(controller.code?.content, "CODE-SF")
            XCTAssertFalse(controller.isLoading)

            controller.select(.pdd)
            XCTAssertEqual(controller.entry, .pdd)
            XCTAssertEqual(controller.code?.content, "CODE-PDD")
            XCTAssertFalse(controller.isLoading)
        }

        XCTAssertEqual(state.fetchCounts[.sf], 1)
        XCTAssertEqual(state.fetchCounts[.pdd], 1)
        controller.deactivate()
    }

    func testStaleAsyncFetchResponseCannotOverwriteNewlySelectedPlatform() async throws {
        let state = SwitchTestState(now: 10_000)
        defer { state.cancelPending() }
        let controller = PickupIdentityCodeController(
            initialEntry: .sf,
            nowMs: { state.now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) },
            fetcher: { entry in
                if entry == .sf {
                    return try await withCheckedThrowingContinuation { continuation in
                        MainActor.assumeIsolated {
                            state.pendingCode = continuation
                        }
                    }
                }
                return PickupIdentityCode(
                    entry: entry,
                    content: "FAST-PDD",
                    defaultFormat: .barcode,
                    expiresAtMs: state.now + 120_000
                )
            }
        )

        controller.activate(entry: .sf, accountEpoch: 1)
        try await waitUntil { state.pendingCode != nil }
        XCTAssertTrue(controller.isLoading)

        controller.select(.pdd)
        try await waitUntil { controller.code?.content == "FAST-PDD" }

        // Complete the stale SF fetch after switching to PDD.
        let pending = state.pendingCode
        state.pendingCode = nil
        pending?.resume(returning: PickupIdentityCode(
            entry: .sf,
            content: "STALE-SF",
            defaultFormat: .barcode,
            expiresAtMs: state.now + 120_000
        ))
        try await Task.sleep(for: .milliseconds(30))

        XCTAssertEqual(controller.entry, .pdd)
        XCTAssertEqual(controller.code?.content, "FAST-PDD")
        XCTAssertFalse(controller.isLoading)
        XCTAssertNil(controller.cachedCode(for: .sf))
        controller.deactivate()
    }

    func testPreviousPlatformCountdownTickAtSwitchInstantCannotOverwriteCurrentPlatform() async throws {
        let state = SwitchTestState(now: 10_000)
        defer { state.cancelPending() }
        let controller = PickupIdentityCodeController(
            initialEntry: .sf,
            nowMs: { state.now },
            sleepMs: { _ in
                try await withCheckedThrowingContinuation { continuation in
                    MainActor.assumeIsolated {
                        state.sleepContinuations.append(continuation)
                    }
                }
            },
            fetcher: { entry in
                PickupIdentityCode(
                    entry: entry,
                    content: "CODE-\(entry.rawValue.uppercased())",
                    defaultFormat: .barcode,
                    expiresAtMs: state.now + (entry == .sf ? 2_000 : 120_000)
                )
            }
        )

        controller.activate(entry: .sf, accountEpoch: 1)
        try await waitUntil { controller.code?.content == "CODE-SF" && state.sleepContinuations.count == 1 }

        // Advance time so the old SF code is expired right at the moment we switch to PDD.
        state.now += 2_500
        controller.select(.pdd)
        try await waitUntil { controller.code?.content == "CODE-PDD" }

        // Resume the stale SF countdown tick; it must not clear or mutate PDD.
        state.sleepContinuations.removeFirst().resume()
        try await Task.sleep(for: .milliseconds(30))

        XCTAssertEqual(controller.entry, .pdd)
        XCTAssertEqual(controller.code?.content, "CODE-PDD")
        XCTAssertFalse(controller.isLoading)
        XCTAssertGreaterThan(controller.remainingSeconds, 100)
        controller.deactivate()
    }

    func testStaleManualRefreshFailureCannotOverwriteNewlySelectedPlatform() async throws {
        let state = SwitchTestState(now: 10_000)
        defer { state.cancelPending() }
        let controller = PickupIdentityCodeController(
            initialEntry: .pdd,
            nowMs: { state.now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) },
            fetcher: { entry in
                if entry == .pdd {
                    state.pddCalls += 1
                    if state.pddCalls == 2 {
                        return try await withCheckedThrowingContinuation { continuation in
                            MainActor.assumeIsolated {
                                state.pendingCode = continuation
                            }
                        }
                    }
                }
                return PickupIdentityCode(
                    entry: entry,
                    content: "CODE-\(entry.rawValue.uppercased())",
                    defaultFormat: .barcode,
                    expiresAtMs: state.now + 180_000
                )
            }
        )

        controller.activate(entry: .pdd, accountEpoch: 1)
        try await waitUntil { controller.code?.content == "CODE-PDD" }

        controller.refresh()
        try await waitUntil { state.pendingCode != nil }
        XCTAssertTrue(controller.isLoading)

        controller.select(.sf)
        try await waitUntil { controller.code?.content == "CODE-SF" }

        let pending = state.pendingCode
        state.pendingCode = nil
        pending?.resume(throwing: StubError.offline)
        try await Task.sleep(for: .milliseconds(30))

        XCTAssertEqual(controller.entry, .sf)
        XCTAssertEqual(controller.code?.content, "CODE-SF")
        XCTAssertNil(controller.error)
        XCTAssertFalse(controller.isLoading)
        controller.deactivate()
    }

    func testAccountInvalidationAndEvictClearCachedCodesImmediately() async throws {
        let now: Int64 = 10_000
        let controller = PickupIdentityCodeController(
            initialEntry: .sf,
            nowMs: { now },
            sleepMs: { _ in try await Task.sleep(for: .seconds(60)) },
            fetcher: { entry in
                PickupIdentityCode(
                    entry: entry,
                    content: "CODE-\(entry.rawValue.uppercased())",
                    defaultFormat: .barcode,
                    expiresAtMs: now + 180_000
                )
            }
        )

        controller.activate(entry: .sf, accountEpoch: 1)
        try await waitUntil { controller.code?.content == "CODE-SF" }
        controller.select(.pdd)
        try await waitUntil { controller.code?.content == "CODE-PDD" }

        controller.evict(.sf)
        XCTAssertNil(controller.cachedCode(for: .sf))
        XCTAssertEqual(controller.cachedCode(for: .pdd)?.content, "CODE-PDD")

        controller.invalidateAccount(epoch: 2)
        XCTAssertNil(controller.code)
        XCTAssertNil(controller.cachedCode(for: .pdd))
        XCTAssertEqual(controller.accountEpoch, 2)
        controller.deactivate()
    }

    func testLayoutCardHeightColumnsAndCompactThresholdsAdaptCleanly() {
        for viewport in [CGFloat(480), 560, 640, 720, 844, 932] {
            let height = PickupIdentityLayout.cardHeight(viewportHeight: viewport, pickerRows: 1, fontScale: 1.0)
            XCTAssertGreaterThanOrEqual(height, PickupIdentityLayout.minimumCardHeight)
            XCTAssertLessThanOrEqual(height, PickupIdentityLayout.maximumCardHeight)
        }
        // Large Dynamic Type on a short screen grows card height to protect barcode vertical room.
        let accessibleHeight = PickupIdentityLayout.cardHeight(viewportHeight: 380, pickerRows: 2, fontScale: 1.6)
        XCTAssertGreaterThanOrEqual(accessibleHeight, 310)

        XCTAssertEqual(PickupIdentityLayout.pickerColumns(entryCount: 4, availableWidth: 358, fontScale: 1.0), 4)
        XCTAssertEqual(PickupIdentityLayout.pickerColumns(entryCount: 4, availableWidth: 288, fontScale: 1.0), 2)
        XCTAssertEqual(PickupIdentityLayout.pickerColumns(entryCount: 4, availableWidth: 358, fontScale: 1.5), 2)
        XCTAssertEqual(PickupIdentityLayout.pickerColumns(entryCount: 1, availableWidth: 358, fontScale: 1.0), 1)
        XCTAssertEqual(PickupIdentityLayout.pickerRows(entryCount: 1, columns: 1), 0)
        XCTAssertEqual(PickupIdentityLayout.pickerRows(entryCount: 4, columns: 2), 2)

        XCTAssertTrue(PickupIdentityLayout.usesCompactHeader(availableWidth: 240, fontScale: 1.0))
        XCTAssertFalse(PickupIdentityLayout.usesCompactHeader(availableWidth: 358, fontScale: 1.0))
        XCTAssertTrue(PickupIdentityLayout.usesCompactActions(availableWidth: 300, fontScale: 1.0))
        XCTAssertFalse(PickupIdentityLayout.usesCompactActions(availableWidth: 358, fontScale: 1.0))
    }

    func testPersistDefaultSkipsRedundantStoreWrites() {
        let store = CountingIdentityStore()
        let model = PickupIdentityModel(store: store)
        model.select(.cainiao)
        XCTAssertEqual(store.saveCount, 1)
        model.select(.cainiao)
        XCTAssertEqual(store.saveCount, 1)
    }

    func testCanRenderValidationNeverTruncatesInvalidBarcodes() {
        for qrOnly in ["示例身份码", String(repeating: "x", count: 81), "line1\nline2", "bad\u{7F}char"] {
            XCTAssertFalse(PickupBarcodeRenderer.canRender(qrOnly, format: .barcode))
            XCTAssertTrue(PickupBarcodeRenderer.canRender(qrOnly, format: .qr))
            let code = PickupIdentityCode(entry: .taobao, content: qrOnly, defaultFormat: .barcode, expiresAtMs: 999_999)
            XCTAssertFalse(code.supportsBarcode)
            XCTAssertEqual(code.resolvedFormat(preferredBarcode: true), .qr)
        }
        XCTAssertFalse(PickupBarcodeRenderer.canRender("", format: .barcode))
        XCTAssertFalse(PickupBarcodeRenderer.canRender("", format: .qr))
        XCTAssertTrue(PickupBarcodeRenderer.canRender("DEMO-PDD-NOT-VALID", format: .barcode))
    }

    func testSingleScanlineCode128HasHeightOnePureBinaryPixelsAndWhiteQuietZones() throws {
        for payload in ["DEMO-PDD-NOT-VALID", "SF-1234567890", "dd00000000000000000000000000"] {
            for width in [480, 741, 960, 1080] {
                let image = try XCTUnwrap(
                    PickupBarcodeRenderer.generateCGImage(content: payload, format: .barcode, targetWidthPx: width)
                )
                XCTAssertEqual(image.height, 1)
                XCTAssertGreaterThanOrEqual(image.width, 64)

                let pixels = try grayscalePixels(of: image)
                XCTAssertTrue(pixels.allSatisfy { $0 == 0 || $0 == 255 })
                XCTAssertEqual(pixels.first, 255, "Left quiet zone must be pure white")
                XCTAssertEqual(pixels.last, 255, "Right quiet zone must be pure white")
                XCTAssertTrue(pixels.contains(0), "Barcode must contain black bars")
            }
        }
    }

    func testGeneratedQRCodeRoundTripsViaCIDetectorWithQuietZone() throws {
        let detector = try XCTUnwrap(
            CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
        )
        for payload in ["DEMO-SF-NOT-VALID", "DEMO-PDD-NOT-VALID-00000000001", "示例身份码-12345"] {
            let image = try XCTUnwrap(
                PickupBarcodeRenderer.generateCGImage(content: payload, format: .qr, targetWidthPx: 420)
            )
            XCTAssertEqual(image.width, image.height)
            let pixels = try grayscalePixels(of: image)
            XCTAssertTrue(pixels.allSatisfy { $0 == 0 || $0 == 255 })
            // Top-left and bottom-right corners lie inside the 4-module quiet zone.
            XCTAssertEqual(pixels.first, 255)
            XCTAssertEqual(pixels.last, 255)

            let ciImage = CIImage(cgImage: image)
            let features = detector.features(in: ciImage).compactMap { $0 as? CIQRCodeFeature }
            XCTAssertEqual(features.first?.messageString, payload)
        }
    }

    func testBarcodeCacheReusesRenderedImagesAcrossSwitchesAndClearsOnExit() throws {
        let cache = PickupBarcodeCache(capacity: 4)
        let first = try XCTUnwrap(cache.image(for: "DEMO-SF-NOT-VALID", format: .barcode, targetWidthPx: 720))
        let second = try XCTUnwrap(cache.image(for: "DEMO-SF-NOT-VALID", format: .barcode, targetWidthPx: 720))
        XCTAssertTrue(first === second)
        XCTAssertEqual(cache.stats.misses, 1)
        XCTAssertEqual(cache.stats.hits, 1)

        _ = try XCTUnwrap(cache.image(for: "DEMO-PDD-NOT-VALID", format: .qr, targetWidthPx: 400))
        XCTAssertEqual(cache.stats.count, 2)

        cache.clear()
        XCTAssertEqual(cache.stats.count, 0)
    }

    private func grayscalePixels(of image: CGImage) throws -> [UInt8] {
        let data = try XCTUnwrap(image.dataProvider?.data as Data?)
        var pixels = [UInt8]()
        pixels.reserveCapacity(image.width * image.height)
        for y in 0..<image.height {
            let rowStart = y * image.bytesPerRow
            for x in 0..<image.width {
                pixels.append(data[rowStart + x])
            }
        }
        return pixels
    }

    private func waitUntil(condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while !condition() && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(condition())
    }
}

private final class CountingIdentityStore: IdentityPreferenceStoring {
    var value = IdentityChoice()
    var saveCount = 0

    func load() -> IdentityChoice { value }

    func save(_ choice: IdentityChoice) {
        saveCount += 1
        value = choice.normalized()
    }
}

@MainActor
private final class SwitchTestState {
    var now: Int64
    var fetchCounts: [IdentityEntry: Int] = [:]
    var pddCalls = 0
    var pendingCode: CheckedContinuation<PickupIdentityCode, Error>?
    var sleepContinuations: [CheckedContinuation<Void, Error>] = []

    init(now: Int64) {
        self.now = now
    }

    func cancelPending() {
        let code = pendingCode
        pendingCode = nil
        code?.resume(throwing: CancellationError())
        let sleeps = sleepContinuations
        sleepContinuations.removeAll()
        for continuation in sleeps {
            continuation.resume(throwing: CancellationError())
        }
    }
}
