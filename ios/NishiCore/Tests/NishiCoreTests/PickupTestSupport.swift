import Foundation
import XCTest
@testable import NishiCore

/// Thread-safe mock HTTP transport for pickup unit tests.
final class MockPickupHTTPTransport: PickupHTTPTransport, @unchecked Sendable {
    typealias Handler = @Sendable (URLRequest, Bool) throws -> PickupHTTPResponse

    private let lock = NSLock()
    private var queuedReplies: [PickupHTTPResponse]
    private var handler: Handler?
    private var _requests: [URLRequest] = []
    private var _followRedirectsFlags: [Bool] = []

    init(replies: [PickupHTTPResponse] = [], handler: Handler? = nil) {
        self.queuedReplies = replies
        self.handler = handler
    }

    var requests: [URLRequest] {
        lock.lock()
        defer { lock.unlock() }
        return _requests
    }

    var followRedirectsFlags: [Bool] {
        lock.lock()
        defer { lock.unlock() }
        return _followRedirectsFlags
    }

    func enqueue(_ reply: PickupHTTPResponse) {
        lock.lock()
        queuedReplies.append(reply)
        lock.unlock()
    }

    func send(_ request: URLRequest, followRedirects: Bool) async throws -> PickupHTTPResponse {
        let (nextReply, nextHandler): (PickupHTTPResponse?, Handler?) = lock.withLock {
            _requests.append(request)
            _followRedirectsFlags.append(followRedirects)
            if !queuedReplies.isEmpty {
                return (queuedReplies.removeFirst(), nil)
            }
            return (nil, handler)
        }

        if let nextReply {
            return nextReply
        }
        if let nextHandler {
            return try nextHandler(request, followRedirects)
        }
        throw PickupTransportError("No mock reply queued for \(request.url?.absoluteString ?? "<nil>")")
    }
}

struct StubPddAntiContent: PddAntiContentProviding {
    let token: String
    let error: (any Error)?

    init(token: String = "0ap_stub_anti_content_token_for_tests_1234567890", error: (any Error)? = nil) {
        self.token = token
        self.error = error
    }

    func generate() async throws -> String {
        if let error { throw error }
        return token
    }
}

func parseTestJSONObject(_ raw: String, file: StaticString = #filePath, line: UInt = #line) throws -> [String: PickupJSON] {
    do {
        return try PickupJSON.parseObject(raw)
    } catch {
        XCTFail("Invalid test JSON: \(error)", file: file, line: line)
        throw error
    }
}
