import XCTest
@testable import NishiApp

final class WashSessionIdentityTests: XCTestCase {
    func testOldResponseCannotWriteOrExpireTheReplacementSession() {
        let old = WashSessionIdentity(scope: .init(appEpoch: 1, washGeneration: 2), token: "first")
        XCTAssertTrue(old.matches(old.scope, token: "first"))
        XCTAssertFalse(old.matches(old.scope, token: "replacement"))
        XCTAssertFalse(old.matches(.init(appEpoch: 1, washGeneration: 3), token: ""))
        XCTAssertFalse(old.matches(.init(appEpoch: 1, washGeneration: 4), token: "replacement"))
        // A login may reissue the same token. A token-only guard must not suffice.
        XCTAssertFalse(old.matches(.init(appEpoch: 1, washGeneration: 4), token: "first"))
        XCTAssertFalse(old.matches(.init(appEpoch: 2, washGeneration: 2), token: "first"))
    }

    func testOverlappingPaginationCannotReplacePaymentRefreshOrClearItsSpinner() throws {
        var requests = WashOrderRequests()
        let pagination = try XCTUnwrap(requests.begin(reset: false))
        XCTAssertNil(requests.begin(reset: false))
        let payment = try XCTUnwrap(requests.begin(reset: true))
        XCTAssertNotEqual(requests.latest, pagination)
        requests.finish(pagination)
        XCTAssertTrue(requests.loading)
        XCTAssertEqual(requests.latest, payment)
        requests.finish(payment)
        XCTAssertFalse(requests.loading)
        XCTAssertNotNil(requests.begin(reset: false))
    }

    func testNewAccountDiscardsOldLoaderEvenWhenOrderNumbersMatch() throws {
        var requests = WashOrderRequests()
        let old = try XCTUnwrap(requests.begin(reset: true))
        requests = WashOrderRequests()
        let current = try XCTUnwrap(requests.begin(reset: true))
        requests.finish(old)
        XCTAssertTrue(requests.loading)
        XCTAssertEqual(requests.latest, current)
    }
}
