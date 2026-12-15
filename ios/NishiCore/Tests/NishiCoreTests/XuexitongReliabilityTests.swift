import Foundation
import XCTest
@testable import NishiCore

final class XuexitongReliabilityTests: XCTestCase {
    private func response(_ code: Int) throws -> HTTPURLResponse {
        let url = try XCTUnwrap(URL(string: "https://example.invalid/notices"))
        return try XCTUnwrap(HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: nil))
    }

    func testGatewayAndMaintenancePagesDoNotExpireSession() throws {
        for (code, html) in [(429, "<html>登录</html>"), (502, "<html>登录</html>"), (200, "<html>维护</html>")] {
            let response = try response(code)
            XCTAssertThrowsError(try XuexitongClient.readPayload(Data(html.utf8), response: response, service: "学习通通知")) { error in
                guard let failure = error as? NishiError, case .server = failure else {
                    return XCTFail("Not a temporary service failure: \(error)")
                }
            }
        }
    }

    func testLoginRedirectAndUnauthorizedResponseStillExpireSession() throws {
        for (code, body) in [(401, "{}"), (200, "<html><title>用户登录</title></html>")] {
            let response = try response(code)
            XCTAssertThrowsError(try XuexitongClient.readPayload(Data(body.utf8), response: response, service: "学习通课表")) { error in
                guard let failure = error as? NishiError, case .sessionExpired = failure else {
                    return XCTFail("Not an expired session: \(error)")
                }
            }
        }
    }

    func testValidJsonIsPreserved() throws {
        let data = Data(#"{"status":true,"notices":{"list":[]}}"#.utf8)
        let json = try XuexitongClient.readPayload(data, response: response(200), service: "学习通通知")
        XCTAssertEqual(json["status"] as? Bool, true)
    }
}
