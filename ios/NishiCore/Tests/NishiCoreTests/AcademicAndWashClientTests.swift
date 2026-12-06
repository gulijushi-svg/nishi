import XCTest
@testable import NishiCore

final class AcademicAndWashClientTests: XCTestCase {
    private let baseURL = "https://academic.example.test/jwglxt/"
    private let term = TermSpec(xnm: 2025, term: 3)

    override func tearDown() {
        StubHTTPProtocol.handler = nil
        super.tearDown()
    }

    func testGradesDiscoverMenuAndFallBackToHTMLAfterPostFailure() async throws {
        let client = academicClient { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/jwglxt/xtgl/index_initMenu.html"):
                return .ok("""
                <a href="#" onclick="clickMenu('N123', '/cjcx/custom.html?view=full&amp;doType=old', '成绩查询')">
                    <span>学生成绩查询</span>
                </a>
                """)
            case ("POST", "/jwglxt/cjcx/custom.html"):
                let query = URLComponents(url: try XCTUnwrap(request.url), resolvingAgainstBaseURL: false)?.queryItems
                XCTAssertEqual(query, [
                    URLQueryItem(name: "view", value: "full"),
                    URLQueryItem(name: "gnmkdm", value: "N123"),
                    URLQueryItem(name: "doType", value: "query"),
                ])
                XCTAssertEqual(request.value(forHTTPHeaderField: "Referer"),
                               "https://academic.example.test/jwglxt/cjcx/custom.html?view=full&gnmkdm=N123")
                return .init(status: 503, body: "Unavailable")
            case ("GET", "/jwglxt/cjcx/custom.html"):
                XCTAssertEqual(request.url?.query, "view=full&gnmkdm=N123")
                return .ok("<table><tr><th>课程名称</th><th>成绩</th></tr><tr><td>数学</td><td>97</td></tr></table>")
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let grades = try await client.fetchGrades(term: term)
        XCTAssertEqual(grades.xnm, 2025)
        XCTAssertEqual(grades.term, 3)
        XCTAssertEqual(grades.records.map(\.title), ["数学"])
        XCTAssertEqual(grades.records.first?.score, 97)
    }

    func testGradesTryDefaultEndpointsWhenMenuIsUnavailable() async throws {
        let client = academicClient { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/jwglxt/xtgl/index_initMenu.html"):
                return .init(status: 503, body: "Unavailable")
            case (_, "/jwglxt/cjcx/cjcx_cxXsgrcj.html"):
                return .ok(#"{"unrelated":1}"#)
            case ("POST", "/jwglxt/cjcx/cjcx_cxDgXscj.html"):
                return .ok(#"{"xnm":2024,"xqm":3,"data":{"items":[{"kcmc":"英语","cj":"88"}]}}"#)
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let grades = try await client.fetchGrades(term: term)
        XCTAssertEqual(grades.xnm, 2025)
        XCTAssertEqual(grades.term, 3)
        XCTAssertEqual(grades.records.map(\.title), ["英语"])
    }

    func testGradesRecognizeEmptyHTMLAndDiscoverHref() async throws {
        let path = "/jwglxt/cjcx/term.html"
        let client = academicClient { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/jwglxt/xtgl/index_initMenu.html"):
                return .ok(#"<a href="/jwglxt/cjcx/term.html">学生成绩查询</a>"#)
            case ("POST", path):
                return .ok("<div>系统提示</div>")
            case ("GET", path):
                return .ok("<select id='xqm'></select><p>暂无成绩</p>")
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let grades = try await client.fetchGrades(term: term)
        XCTAssertEqual(grades.term, 3)
        XCTAssertTrue(grades.records.isEmpty)
    }

    func testGradesPropagateSessionExpiry() async throws {
        let client = academicClient { request in
            XCTAssertEqual(request.url?.path, "/jwglxt/xtgl/index_initMenu.html")
            return .init(status: 901, body: "")
        }
        do {
            _ = try await client.fetchGrades(term: term)
            XCTFail("Expected an expired session")
        } catch {
            XCTAssertEqual(error as? NishiError, .sessionExpired("教务会话已失效，请重新登录"))
        }
    }

    func testAcademicListsMapNumericFieldsAndNoticeFallback() async throws {
        let client = academicClient { request in
            switch request.url?.lastPathComponent {
            case "kscx_cxXsksxxIndex.html":
                return .ok(#"{"items":[{"kcmc":"数学","zwh":8,"xf":2.5}]}"#)
            case "index_cxDbsy.html":
                return .ok(#"{"items":[{"xxbt":" ","bt":"公告","xxnr":"调课:周五:下午","cjsj":20260509}]}"#)
            case "zzxkyzb_cxZzxkYzbChoosedDisplay.html":
                return .ok(#"[{"kch":101,"jxb_id":202,"do_jxb_id":"A3","kcmc":"英语","xf":3}]"#)
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let exams = try await client.fetchExams(term: term)
        XCTAssertEqual(exams.first?.seat, "8")
        XCTAssertEqual(exams.first?.credit, "2.5")
        let notices = try await client.fetchNotifications()
        XCTAssertEqual(notices.first?.title, "公告")
        XCTAssertEqual(notices.first?.type, "调课")
        XCTAssertEqual(notices.first?.content, "周五:下午")
        XCTAssertEqual(notices.first?.time, "20260509")
        let courses = try await client.fetchSelectedCourses(term: term)
        XCTAssertEqual(courses.first?.courseId, "101")
        XCTAssertEqual(courses.first?.classId, "202")
        XCTAssertEqual(courses.first?.credit, "3")
    }

    func testAcademicListsDistinguishHTTPAndParsingErrorsFromEmptyResults() async throws {
        let client = academicClient { request in
            switch request.url?.lastPathComponent {
            case "kscx_cxXsksxxIndex.html":
                return .init(status: 502, body: #"{"items":[]}"#)
            case "index_cxDbsy.html":
                return .ok(#"{"items":"invalid"}"#)
            case "zzxkyzb_cxZzxkYzbChoosedDisplay.html":
                return .ok("[]")
            default:
                throw URLError(.unsupportedURL)
            }
        }
        do {
            _ = try await client.fetchExams(term: term)
            XCTFail("Expected an HTTP error")
        } catch {
            XCTAssertEqual(error as? NishiError, .server("教务服务暂时不可用（HTTP 502）"))
        }
        do {
            _ = try await client.fetchNotifications()
            XCTFail("Expected a parsing error")
        } catch {
            XCTAssertEqual(error as? NishiError, .server("公告响应格式异常"))
        }
        let courses = try await client.fetchSelectedCourses(term: term)
        XCTAssertTrue(courses.isEmpty)
    }

    func testWashSMSAcceptsAbsentNullAndUntypedData() async throws {
        for json in [#"{"code":0}"#, #"{"code":0,"data":null}"#, #"{"code":0,"data":true}"#] {
            StubHTTPProtocol.handler = { request in
                XCTAssertEqual(request.url?.path, "/common/sms/sendCode")
                XCTAssertEqual(request.httpMethod, "POST")
                return .ok(json)
            }
            try await WashClient(configuration: StubHTTPProtocol.configuration()).sendSmsCode(phone: "13800001234")
        }
    }

    func testWashReadsBusinessStatusBeforeDecodingPayload() async throws {
        StubHTTPProtocol.handler = { _ in .ok(#"{"code":2,"data":[]}"#) }
        let client = WashClient(configuration: StubHTTPProtocol.configuration())
        do {
            _ = try await client.validateSession(token: "test-token")
            XCTFail("Expected an expired session")
        } catch {
            XCTAssertEqual(error as? NishiError, .sessionExpired("洗衣账户登录已失效，请重新登录"))
        }

        StubHTTPProtocol.handler = { _ in .ok(#"{"code":0,"data":{"token":"test-token"}}"#) }
        let token = try await client.login(phone: "13800001234", code: "123456")
        XCTAssertEqual(token, "test-token")
    }

    private func academicClient(
        handler: @escaping (URLRequest) throws -> StubHTTPProtocol.Response
    ) -> AcademicClient {
        StubHTTPProtocol.handler = handler
        return AcademicClient(baseUrl: baseURL, configuration: StubHTTPProtocol.configuration())
    }
}

private final class StubHTTPProtocol: URLProtocol, @unchecked Sendable {
    struct Response {
        let status: Int
        let body: String

        static func ok(_ body: String) -> Self { .init(status: 200, body: body) }
    }

    private static let lock = NSLock()
    private static var currentHandler: ((URLRequest) throws -> Response)?
    static var handler: ((URLRequest) throws -> Response)? {
        get {
            lock.lock()
            defer { lock.unlock() }
            return currentHandler
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            currentHandler = newValue
        }
    }

    static func configuration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [self]
        return configuration
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        do {
            let handler = try XCTUnwrap(Self.handler)
            let result = try handler(request)
            let url = try XCTUnwrap(request.url)
            let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: result.status, httpVersion: nil, headerFields: nil))
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(result.body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}
