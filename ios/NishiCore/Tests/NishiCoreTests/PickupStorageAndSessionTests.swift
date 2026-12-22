import XCTest
@testable import NishiCore

final class PickupStorageAndSessionTests: XCTestCase {

    // MARK: - PickupCredentialStore

    func testCredentialStoreIsolatesPlatformsAndRecoversCorruptDataWithWarning() throws {
        let keychain = InMemoryKeychainStore()
        let store = PickupCredentialStore(keychain: keychain)

        let sf = SavedPickupCredential(platform: "SF", token: "sf-tok", extra: ["mimp": "1"], capturedAt: 10)
        let pdd = SavedPickupCredential(platform: "PDD", token: "pdd-tok", extra: [:], capturedAt: 20)
        try store.save(sf)
        try store.save(pdd)

        XCTAssertEqual(store.load(platform: "SF"), sf)
        XCTAssertEqual(store.load(platform: "PDD"), pdd)
        XCTAssertNil(store.consumeStorageWarning())

        // Corrupt SF entry only; PDD must remain intact
        try keychain.saveString("not-json{{{", forKey: store.keychainKey(for: "SF"))
        XCTAssertNil(store.load(platform: "SF"))
        XCTAssertEqual(store.consumeStorageWarning(), PickupCredentialStore.storageInvalidatedMessage)
        // Warning is consumed once
        XCTAssertNil(store.consumeStorageWarning())
        // Corrupt entry was cleaned up
        XCTAssertNil(keychain.loadString(forKey: store.keychainKey(for: "SF")))
        // PDD is untouched
        XCTAssertEqual(store.load(platform: "PDD"), pdd)
    }

    func testCredentialStoreRetriesSaveAfterDeletingBrokenKeychainItem() throws {
        final class FlakyKeychain: KeychainStoring, @unchecked Sendable {
            private let lock = NSLock()
            var failFirstSave = true
            var deleteCount = 0
            var stored: [String: String] = [:]

            func saveString(_ value: String, forKey key: String) throws {
                lock.lock()
                defer { lock.unlock() }
                if failFirstSave {
                    failFirstSave = false
                    throw PickupTransportError("simulated keychain failure")
                }
                stored[key] = value
            }

            func loadString(forKey key: String) -> String? {
                lock.lock()
                defer { lock.unlock() }
                return stored[key]
            }

            func delete(forKey key: String) {
                lock.lock()
                defer { lock.unlock() }
                deleteCount += 1
                stored.removeValue(forKey: key)
            }
        }

        let flaky = FlakyKeychain()
        let store = PickupCredentialStore(keychain: flaky)
        let cred = SavedPickupCredential(platform: "TAOBAO", token: "tb-tok", extra: ["unb": "1"], capturedAt: 1)
        try store.save(cred)
        XCTAssertEqual(flaky.deleteCount, 1)
        XCTAssertEqual(store.load(platform: "TAOBAO"), cred)
    }

    // MARK: - ExpressLocalStore

    func testFileExpressLocalStorePersistsSetsPickupsDeletesAndPackageCache() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nishi-pickup-test-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let now: Int64 = 1_800_000_000_000
        let store = ExpressLocalStore(baseDirectory: tempDir, now: { now })

        store.write(key: "tracked_nos", values: ["SF123456789012|SF|1"])
        XCTAssertEqual(store.read(key: "tracked_nos"), ["SF123456789012|SF|1"])

        let sms = try XCTUnwrap(SmsCodeExtractor.extract(body: "【菜鸟驿站】取件码 5-2-1088", date: now - 1_000))
        XCTAssertTrue(store.add(sms))
        XCTAssertEqual(store.messages(), [sms])

        store.markPicked(id: sms.id)
        XCTAssertTrue(store.pickedIds().contains(sms.id))

        store.delete(id: sms.id)
        XCTAssertTrue(store.messages().isEmpty)
        // Automatic mergeSingle must respect deletion marker
        XCTAssertFalse(store.mergeSingle(sms))
        XCTAssertTrue(store.messages().isEmpty)
        // Explicit user paste via add() restores it
        XCTAssertTrue(store.add(sms))
        XCTAssertEqual(store.messages(), [sms])

        // Package cache round-trip across reloads
        let cachedItem = ExpressItem(id: "YT123456789012", platform: .taobao, station: "东区驿站", trackingNo: "YT123456789012", pickupCode: "1-2-3456")
        store.saveCachedPackages([cachedItem])

        let reloaded = ExpressLocalStore(baseDirectory: tempDir, now: { now })
        XCTAssertEqual(reloaded.read(key: "tracked_nos"), ["SF123456789012|SF|1"])
        XCTAssertEqual(reloaded.messages(), [sms])
        XCTAssertEqual(reloaded.loadCachedPackages(), [cachedItem])

        reloaded.clearCachedPackages()
        XCTAssertTrue(reloaded.loadCachedPackages().isEmpty)
    }

    // MARK: - PickupSessionRepository

    func testSessionRepositoryLifecycleQuietRefreshSegmentAndAuthExpiryWipe() async throws {
        let keychain = InMemoryKeychainStore()
        let credStore = PickupCredentialStore(keychain: keychain)

        // Seed a legacy Taobao credential without StationLease to verify migration on init
        try credStore.save(SavedPickupCredential(platform: "TAOBAO", token: "cookie2=a; unb=100", extra: ["unb": "100"], capturedAt: 50))

        let repo = PickupSessionRepository(store: credStore, verifyIntervalMs: 600_000, verifyStepDelayMs: 0)
        let migratedTb = try XCTUnwrap(repo.credential(for: .taobao))
        XCTAssertNotNil(StationLease.current(migratedTb))
        XCTAssertTrue(repo.loginState(for: .taobao).loggedIn)

        // Upsert SF credential gets strictly monotonic capturedAt > 50
        let sfCred = PickupCredential(platform: .sf, token: "JSESSIONID=old", extra: ["mimp": "1"], capturedAt: 10)
        try repo.upsert(sfCred)
        let savedSf = try XCTUnwrap(repo.credential(for: .sf))
        XCTAssertGreaterThan(savedSf.capturedAt, 50)
        XCTAssertTrue(repo.isCurrent(savedSf))

        // Quiet token refresh ignores wrong expectedToken and updates on exact match
        let revBefore = repo.revision
        repo.updateTokenQuietly(platform: .sf, expectedToken: "JSESSIONID=wrong", newToken: "JSESSIONID=new")
        XCTAssertEqual(repo.credential(for: .sf)?.token, "JSESSIONID=old")
        XCTAssertEqual(repo.revision, revBefore)

        repo.updateTokenQuietly(platform: .sf, expectedToken: "JSESSIONID=old", newToken: "JSESSIONID=new")
        XCTAssertEqual(repo.credential(for: .sf)?.token, "JSESSIONID=new")
        XCTAssertGreaterThan(repo.revision, revBefore)

        // Remember SF 10-char static segment (rejects invalid length)
        repo.rememberSfSegment(savedSf, segment: "short")
        XCTAssertNil(repo.credential(for: .sf)?.extra["staticSeg"])
        repo.rememberSfSegment(savedSf, segment: "2853414300")
        XCTAssertEqual(repo.credential(for: .sf)?.extra["staticSeg"], "2853414300")

        // verifyAll marks expired platform as needRelogin while keeping network-error platform untouched
        final class StubAdapter: PlatformAdapter {
            let platform: PickupPlatform
            let result: Result<Bool, any Error>
            init(platform: PickupPlatform, result: Result<Bool, any Error>) {
                self.platform = platform
                self.result = result
            }
            func sendSmsCode(phone: String) async throws {}
            func loginWithSmsCode(phone: String, smsCode: String) async throws -> PickupCredential {
                PickupCredential(platform: platform, token: "", capturedAt: 0)
            }
            func loginUrl() -> String { "" }
            func detectLoginSuccess(req: CapturedRequest, cookies: [String: String]) -> PickupCredential? { nil }
            func checkAlive(cred: PickupCredential) async throws -> Bool { try result.get() }
            func fetchExpressList(cred: PickupCredential, page: Int) async throws -> [ExpressItem] { [] }
            func fetchPickupCode(cred: PickupCredential, expressId: String) async throws -> PickupCode? { nil }
        }

        let registry = PickupPlatformRegistry(adapters: [
            .taobao: StubAdapter(platform: .taobao, result: .failure(PlatformError.needRelogin(platform: .taobao))),
            .sf: StubAdapter(platform: .sf, result: .failure(PlatformError.networkError(platform: .sf, cause: PickupTransportError("offline")))),
        ])
        let verifyTask = repo.verifyAll(adapters: registry.adapters, force: true)
        await verifyTask?.value

        XCTAssertFalse(repo.loginState(for: .taobao).loggedIn)
        XCTAssertTrue(repo.loginState(for: .taobao).needRelogin)
        // Network error must NOT revoke SF login state
        XCTAssertTrue(repo.loginState(for: .sf).loggedIn)
        XCTAssertFalse(repo.loginState(for: .sf).needRelogin)

        // Immediate wipe on auth expiry clears credential from Keychain and memory
        repo.expireAndClear(migratedTb)
        XCTAssertNil(repo.credential(for: .taobao))
        XCTAssertNil(credStore.load(platform: "TAOBAO"))
        XCTAssertTrue(repo.loginState(for: .taobao).needRelogin)

        // Logout clears SF cleanly
        repo.clear(.sf)
        XCTAssertNil(repo.credential(for: .sf))
        XCTAssertFalse(repo.loginState(for: .sf).loggedIn)
        XCTAssertFalse(repo.loginState(for: .sf).needRelogin)
    }
}
