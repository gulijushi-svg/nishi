import Security
import XCTest
@testable import NishiCore

final class CookieAndKeychainTests: XCTestCase {
    func testCookiesPreserveHostDomainPathAndHTTPSAcrossReload() async throws {
        let store = MemoryCookieStore()
        let origin = try url("https://school.example.test/jwglxt/xtgl/login.html")
        let cookies = """
        session=abc; Secure; Path=/jwglxt, preference=compact; Domain=example.test; Path=/; Expires=Wed, 31 Dec 2098 23:59:59 GMT, defaultPath=present
        """
        await store.saveFromResponse(try response(origin, cookie: cookies), url: origin)
        let restored = MemoryCookieStore(initialSerialized: await store.dump())
        let primary = await restored.header(for: try url("https://school.example.test/jwglxt/xtgl/index.html"))
        XCTAssertEqual(primary, "defaultPath=present; session=abc; preference=compact")
        let samePath = await restored.header(for: try url("https://school.example.test/jwglxt"))
        XCTAssertEqual(samePath, "session=abc; preference=compact")
        let otherPath = await restored.header(for: try url("https://school.example.test/jwglxt-tools"))
        XCTAssertEqual(otherPath, "preference=compact")
        let subdomain = await restored.header(for: try url("https://portal.school.example.test/jwglxt"))
        XCTAssertEqual(subdomain, "preference=compact")
        let otherHost = await restored.header(for: try url("https://unrelated.test/jwglxt"))
        XCTAssertTrue(otherHost.isEmpty)
        let http = await restored.header(for: try url("http://school.example.test/jwglxt"))
        XCTAssertEqual(http, "preference=compact")
    }

    func testRedirectCapturesResponseCookieAndReplacesHeaderForDestination() async throws {
        let store = MemoryCookieStore()
        let delegate = RedirectCookieDelegate(cookieStore: store)
        let origin = try url("https://school.example.test/jwglxt/xtgl/login.html")
        let redirect = try response(origin, cookie: "JSESSIONID=current; Secure; Path=/jwglxt", status: 302)
        var next = URLRequest(url: try url("https://school.example.test/jwglxt/xtgl/index.html"))
        next.setValue("JSESSIONID=old", forHTTPHeaderField: "Cookie")
        let sameOrigin = await delegate.requestFollowingRedirect(next, response: redirect, originalURL: nil)
        XCTAssertEqual(sameOrigin.value(forHTTPHeaderField: "Cookie"), "JSESSIONID=current")

        next.url = try url("https://auth.example.test/home")
        let otherOrigin = await delegate.requestFollowingRedirect(next, response: redirect, originalURL: nil)
        XCTAssertNil(otherOrigin.value(forHTTPHeaderField: "Cookie"))
    }

    func testCookieExpiryAndLegacySnapshot() async throws {
        let legacy = #"[{"name":"old","value":"yes","domain":"school.example.test","path":"/"}]"#
        let store = MemoryCookieStore(initialSerialized: legacy)
        let origin = try url("https://school.example.test/home")
        let header = await store.header(for: origin)
        XCTAssertEqual(header, "old=yes")
        let otherHost = await store.header(for: try url("https://portal.school.example.test/home"))
        let otherScheme = await store.header(for: try url("http://school.example.test/home"))
        XCTAssertTrue(otherHost.isEmpty)
        XCTAssertTrue(otherScheme.isEmpty)

        await store.saveFromResponse(try response(origin, cookie: "old=deleted; Path=/; Max-Age=0"), url: origin)
        let expired = await store.header(for: origin)
        XCTAssertTrue(expired.isEmpty)
    }

    func testKeychainUpdatesWithoutDeletingExistingValueOnFailure() throws {
        var status = errSecSuccess
        var saved = Data("old".utf8)
        let store = KeychainStore(service: "test", operations: .init(
            update: { _, attributes in
                if status == errSecSuccess {
                    saved = (attributes as NSDictionary)[kSecValueData] as? Data ?? Data()
                }
                return status
            },
            add: { _ in XCTFail("Existing items should be updated"); return errSecParam },
            delete: { _ in XCTFail("Saving should preserve the existing item"); return errSecParam }
        ))
        try store.saveString("new", forKey: "session")
        XCTAssertEqual(saved, Data("new".utf8))
        status = errSecInteractionNotAllowed
        XCTAssertThrowsError(try store.saveString("discarded", forKey: "session")) { error in
            XCTAssertEqual((error as NSError).code, Int(errSecInteractionNotAllowed))
        }
        XCTAssertEqual(saved, Data("new".utf8))
    }

    func testKeychainAddsMissingItemAndRetriesConcurrentInsertion() throws {
        for addResult in [errSecSuccess, errSecDuplicateItem] {
            var operations: [String] = []
            let store = KeychainStore(service: "test", operations: .init(
                update: { _, _ in
                    operations.append("update")
                    return operations.count == 1 ? errSecItemNotFound : errSecSuccess
                },
                add: { item in
                    operations.append("add")
                    XCTAssertEqual((item as NSDictionary)[kSecValueData] as? Data, Data("value".utf8))
                    XCTAssertEqual((item as NSDictionary)[kSecAttrAccessible] as? String,
                                   kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
                    return addResult
                },
                delete: { _ in XCTFail("Saving should preserve the existing item"); return errSecParam }
            ))
            try store.saveString("value", forKey: "session")
            XCTAssertEqual(operations, addResult == errSecSuccess ? ["update", "add"] : ["update", "add", "update"])
        }
    }

    func testKeychainReportsFailedAddAndCheckedDelete() throws {
        var deleteStatus = errSecItemNotFound
        let store = KeychainStore(service: "test", operations: .init(
            update: { _, _ in errSecItemNotFound },
            add: { _ in errSecInteractionNotAllowed },
            delete: { _ in deleteStatus }
        ))
        XCTAssertThrowsError(try store.saveString("value", forKey: "session")) { error in
            XCTAssertEqual((error as NSError).code, Int(errSecInteractionNotAllowed))
        }
        XCTAssertNoThrow(try store.deleteString(forKey: "session"))
        deleteStatus = errSecInteractionNotAllowed
        XCTAssertThrowsError(try store.deleteString(forKey: "session")) { error in
            XCTAssertEqual((error as NSError).code, Int(errSecInteractionNotAllowed))
        }
    }

    private func url(_ raw: String) throws -> URL { try XCTUnwrap(URL(string: raw)) }

    private func response(_ url: URL, cookie: String, status: Int = 200) throws -> HTTPURLResponse {
        try XCTUnwrap(HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: ["Set-Cookie": cookie]))
    }
}
