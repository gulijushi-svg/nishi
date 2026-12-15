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

    func testAcademicFetchScheduleDiscoversSelectedTermAndParsesStudentAndCourses() async throws {
        let client = academicClient { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html"):
                return .ok("""
                <select id="xnm"><option value="2024">2024-2025</option><option value="2025" selected="selected">2025-2026</option></select>
                <select id="xqm"><option value="3">1</option><option value="12" selected>2</option></select>
                """)
            case ("POST", "/jwglxt/kbcx/xskbcx_cxXsgrkb.html"):
                return .ok(#"""
                {
                  "xsxx": {"XM":"张三","XH_ID":"20231001","BJMC":"计科2301","JGMC":"信息科学与技术学院","ZYMC":"计算机科学与技术","NJDM_ID":"2023"},
                  "kbList": [
                    {"kcmc":"数据结构","xqj":"1","jcs":"1-2","zcd":"1-16周","cdmc":"明理楼A101","xm":"李老师","xqmc":"东校区"}
                  ]
                }
                """#)
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let schedule = try await client.fetchSchedule(term: nil)
        XCTAssertEqual(schedule.xnm, 2025)
        XCTAssertEqual(schedule.term, 2)
        XCTAssertEqual(schedule.student.name, "张三")
        XCTAssertEqual(schedule.student.studentId, "20231001")
        XCTAssertEqual(schedule.student.className, "计科2301")
        XCTAssertEqual(schedule.student.department, "信息科学与技术学院")
        XCTAssertEqual(schedule.student.major, "计算机科学与技术")
        XCTAssertEqual(schedule.student.grade, "2023")
        XCTAssertEqual(schedule.courses.count, 1)
        XCTAssertEqual(schedule.courses.first?.name, "数据结构")
    }

    func testAcademicFetchStudentInfoAndMultiTermGrades() async throws {
        let client = academicClient { request in
            switch (request.httpMethod, request.url?.path) {
            case ("GET", "/jwglxt/xsxxxggl/xsxxwh_cxCkDgxsxx.html"):
                return .ok(#"{"xm":"王五","xh":"20231009","bjmc":"软工2302","jgmc":"信息学院","zymc":"软件工程","njdm_id":"2023"}"#)
            case ("GET", "/jwglxt/xtgl/index_initMenu.html"):
                return .ok("<html></html>")
            case ("POST", "/jwglxt/cjcx/cjcx_cxXsgrcj.html"):
                return .ok(#"""
                {"items":[
                  {"xnm":"2025","xqm":"3","kcmc":"操作系统","cj":"92","xf":"3.5","jd":"4.2","xm":"王五"},
                  {"xnm":"2024","xqm":"12","kcmc":"高等数学","cj":"85","xf":"4.0","jd":"3.5","xm":"王五"}
                ]}
                """#)
            default:
                throw URLError(.unsupportedURL)
            }
        }
        let student = try await client.fetchStudentInfo()
        XCTAssertEqual(student?.name, "王五")
        XCTAssertEqual(student?.studentId, "20231009")
        XCTAssertEqual(student?.major, "软件工程")

        let allGrades = try await client.fetchAllGrades(preferredTerm: TermSpec(xnm: 2025, term: 2))
        XCTAssertEqual(allGrades.count, 2)
        XCTAssertEqual(allGrades[0].xnm, 2025)
        XCTAssertEqual(allGrades[0].term, 1)
        XCTAssertEqual(allGrades[0].records.first?.title, "操作系统")
        XCTAssertEqual(allGrades[1].xnm, 2024)
        XCTAssertEqual(allGrades[1].term, 2)
        XCTAssertEqual(allGrades[1].records.first?.title, "高等数学")
    }

    func testWashDeviceIDsAreDistinctFromScannedTokens() {
        XCTAssertEqual(WashDeviceInput.parse(" 127 ", manual: true), .device(127))
        XCTAssertEqual(WashDeviceInput.parse("127", manual: false), .scan("127"))
        XCTAssertEqual(WashDeviceInput.parse("NQT=127", manual: true), .scan("127"))
        XCTAssertEqual(WashDeviceInput.parse("https://example.test/?id=7&nqt=foo+bar%2B%2F%3D#data", manual: true), .scan("foo+bar+/="))
        XCTAssertEqual(WashDeviceInput.parse("abc/xy=", manual: false), .scan("abc/xy="))
        for input in ["", "0", "99999999999999999", "x y", "https://example.test/",
                      "https://example.test/?nqt=", "?nqt=a&NQT=b", "NQT=a%0Ab", "NQT=x%ZZ"] {
            XCTAssertNil(WashDeviceInput.parse(input, manual: true))
        }
    }

    func testUnsupportedModesDoNotAddPaidExtras() {
        XCTAssertFalse(WashSku(name: "桶自洁").supportsWashAddons)
        XCTAssertFalse(WashSku(name: "单脱水").supportsWashAddons)
        XCTAssertTrue(WashSku(name: "标准洗").supportsWashAddons)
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
