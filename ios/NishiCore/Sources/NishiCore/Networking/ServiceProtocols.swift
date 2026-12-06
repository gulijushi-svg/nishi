import Foundation

public enum NishiError: LocalizedError, Sendable, Equatable {
    case sessionExpired(String)
    case network(String)
    case server(String)
    case invalidInput(String)
    case unconfigured(String)

    public var errorDescription: String? {
        switch self {
        case .sessionExpired(let msg),
             .network(let msg),
             .server(let msg),
             .invalidInput(let msg),
             .unconfigured(let msg):
            return msg
        }
    }
}

public protocol XuexitongServicing: Sendable {
    func login(account: String, password: String) async throws
    func fetchNotices(maxPages: Int) async throws -> [XuexitongNotice]
    func fetchFullSchedule() async throws -> CachedSchedule
}

public protocol AcademicServicing: Sendable {
    func login(account: String, password: String) async throws
    func seedSessionCookie(_ cookieHeader: String) async
    func fetchSchedule(term: TermSpec?) async throws -> CachedSchedule
    func fetchStudentInfo() async throws -> StudentInfo?
    func fetchGrades(term: TermSpec) async throws -> GradeSnapshot
    func fetchAllGrades(preferredTerm: TermSpec) async throws -> [GradeSnapshot]
    func fetchExams(term: TermSpec) async throws -> [ExamRecord]
    func fetchNotifications() async throws -> [AcademicNotice]
    func fetchSelectedCourses(term: TermSpec) async throws -> [SelectedCourse]
    func fetchAcademicOverview() async throws -> AcademicOverview
}

public protocol ElectricityServicing: Sendable {
    func fetchRooms(account: String) async throws -> ElectricityParseResult
    func roomDetail(account: String, roomVerify: String) async throws -> ElectricityParseResult
    func zones(account: String) async throws -> [ElectricityArea]
    func buildings(account: String, zoneId: Int, command: String) async throws -> [ElectricityArea]
    func floors(account: String, buildId: Int, command: String) async throws -> [ElectricityArea]
    func rooms(account: String, floorId: Int, command: String) async throws -> [ElectricityArea]
    func bindRoom(account: String, zoneId: Int, buildId: Int, floorId: Int, roomNum: Int, command: String) async throws -> ElectricityBindOutcome
}

public protocol WaterServicing: Sendable {
    func fetchCaptcha(key: String) async throws -> Data
    func sendSmsCode(phone: String, captcha: String, key: String) async throws
    func login(phone: String, code: String) async throws -> String
    func fetchDevices(token: String) async throws -> [WaterDevice]
    func bindDevice(token: String, rawId: String) async throws
    func deviceStatus(token: String, id: String) async throws -> WaterDeviceStatus
    func startDevice(token: String, id: String, payType: Int) async throws
}

public protocol WashServicing: Sendable {
    func sendSmsCode(phone: String) async throws
    func login(phone: String, code: String) async throws -> String
    func validateSession(token: String) async throws -> WashUserInfo
    func latestUsed(token: String) async throws -> [WashDevice]
    func goodsDetails(token: String, goodsId: Int) async throws -> WashGoodsDetail
    func goodsSkus(token: String, goodsId: Int) async throws -> [WashSku]
    func attachList(token: String, goodsId: Int) async throws -> [WashAddon]
    func goodsScan(token: String, code: String) async throws -> WashGoodsScan
    func createTrade(token: String, promotions: String, items: String) async throws -> WashCreateTrade
    func prePay(token: String, orderNo: String, payType: Int) async throws -> WashPrePay
    func orderList(token: String, page: Int, pageSize: Int) async throws -> WashOrderPage
    func orderDetail(token: String, orderId: String) async throws -> WashOrderDetail
}

public protocol UpdateChecking: Sendable {
    func fetchLatestRelease() async throws -> AppReleaseInfo?
}
