import Foundation

public struct DemoXuexitongService: XuexitongServicing {
    public init() {}
    public func login(account: String, password: String) async throws {}
    public func fetchNotices(maxPages: Int) async throws -> [XuexitongNotice] {
        DemoFixtures.notices()
    }
    public func fetchFullSchedule() async throws -> CachedSchedule {
        DemoFixtures.schedule()
    }
}

public struct DemoAcademicService: AcademicServicing {
    public init() {}
    public func login(account: String, password: String) async throws {}
    public func seedSessionCookie(_ cookieHeader: String) async {}
    public func fetchSchedule(term: TermSpec?) async throws -> CachedSchedule {
        DemoFixtures.schedule(term: term ?? TermCalculator.autoTerm())
    }
    public func fetchStudentInfo() async throws -> StudentInfo? {
        DemoFixtures.schedule().student
    }
    public func fetchGrades(term: TermSpec) async throws -> GradeSnapshot {
        let snapshots = DemoFixtures.gradeSnapshots(term: term)
        return snapshots.first ?? GradeSnapshot(xnm: term.xnm, term: term.term)
    }
    public func fetchAllGrades(preferredTerm: TermSpec) async throws -> [GradeSnapshot] {
        DemoFixtures.gradeSnapshots(term: preferredTerm)
    }
    public func fetchExams(term: TermSpec) async throws -> [ExamRecord] {
        DemoFixtures.exams()
    }
    public func fetchNotifications() async throws -> [AcademicNotice] {
        DemoFixtures.academicNotices()
    }
    public func fetchSelectedCourses(term: TermSpec) async throws -> [SelectedCourse] {
        DemoFixtures.selectedCourses()
    }
    public func fetchAcademicOverview() async throws -> AcademicOverview {
        AcademicOverview(gpa: 3.92, requiredCredits: 160.0, earnedCredits: 78.5, passedCourses: 24, failedCourses: 0, rawText: "演示学业数据")
    }
}

public struct DemoElectricityService: ElectricityServicing {
    public init() {}
    public func fetchRooms(account: String) async throws -> ElectricityParseResult {
        .success(DemoFixtures.electricitySnapshot())
    }
    public func roomDetail(account: String, roomVerify: String) async throws -> ElectricityParseResult {
        .success(DemoFixtures.electricitySnapshot())
    }
    public func zones(account: String) async throws -> [ElectricityArea] {
        [ElectricityArea(id: 1, name: "东校区"), ElectricityArea(id: 2, name: "西校区")]
    }
    public func buildings(account: String, zoneId: Int, command: String) async throws -> [ElectricityArea] {
        [ElectricityArea(id: 3, name: zoneId == 2 ? "怡馨公寓3号楼" : "3号公寓")]
    }
    public func floors(account: String, buildId: Int, command: String) async throws -> [ElectricityArea] {
        [ElectricityArea(id: 4, name: "4层")]
    }
    public func rooms(account: String, floorId: Int, command: String) async throws -> [ElectricityArea] {
        [ElectricityArea(id: 412, name: "412", roomVerify: "DEMO-ROOM-412")]
    }
    public func bindRoom(account: String, zoneId: Int, buildId: Int, floorId: Int, roomNum: Int, command: String) async throws -> ElectricityBindOutcome {
        .success(roomName: "东校区 · 3号公寓 \(roomNum)")
    }
}

public struct DemoWaterService: WaterServicing {
    public init() {}
    public func fetchCaptcha(key: String) async throws -> Data { Data() }
    public func sendSmsCode(phone: String, captcha: String, key: String) async throws {}
    public func login(phone: String, code: String) async throws -> String { "demo-water-token" }
    public func fetchDevices(token: String) async throws -> [WaterDevice] { DemoFixtures.waterDevices() }
    public func bindDevice(token: String, rawId: String) async throws {}
    public func deviceStatus(token: String, id: String) async throws -> WaterDeviceStatus {
        WaterDeviceStatus(link: 1, gene: 99)
    }
    public func startDevice(token: String, id: String, payType: Int) async throws {}
}

public struct DemoWashService: WashServicing {
    public init() {}
    public func sendSmsCode(phone: String) async throws {}
    public func login(phone: String, code: String) async throws -> String { "demo-wash-token" }
    public func validateSession(token: String) async throws -> WashUserInfo {
        WashUserInfo(id: "demo", phone: "13800001234", balance: "28.50")
    }
    public func latestUsed(token: String) async throws -> [WashDevice] { DemoFixtures.washDevices() }
    public func goodsDetails(token: String, goodsId: Int) async throws -> WashGoodsDetail {
        WashGoodsDetail(goodsId: goodsId, name: "洗衣机 01 · 滚筒", orgId: 1, orgName: "东校区 · 3号公寓洗衣房")
    }
    public func goodsSkus(token: String, goodsId: Int) async throws -> [WashSku] {
        [
            WashSku(skuId: 1, name: "标准洗", feature: "约 35 分钟", price: "3.00", unit: "次"),
            WashSku(skuId: 2, name: "大件洗", feature: "约 50 分钟", price: "5.00", unit: "次"),
        ]
    }
    public func attachList(token: String, goodsId: Int) async throws -> [WashAddon] { [] }
    public func goodsScan(token: String, code: String) async throws -> WashGoodsScan {
        let digits = code.filter(\.isNumber)
        let id = Int(digits) ?? 101
        return WashGoodsScan(id: String(id), categoryCode: "001", categoryName: "洗衣机", type: "demo")
    }
    public func createTrade(token: String, promotions: String, items: String) async throws -> WashCreateTrade {
        WashCreateTrade(tradeType: 1, tradeNo: "DEMO-TRADE", orderId: "DEMO-ORDER")
    }
    public func prePay(token: String, orderNo: String, payType: Int) async throws -> WashPrePay {
        WashPrePay(exist: true, gateway: "demo")
    }
    public func orderList(token: String, page: Int, pageSize: Int) async throws -> WashOrderPage {
        WashOrderPage(total: 2, items: DemoFixtures.washOrders())
    }
    public func orderDetail(token: String, orderId: String) async throws -> WashOrderDetail {
        WashOrderDetail(id: orderId, orderNo: orderId, orderStatus: 3, markPrice: "4.00", payPrice: "3.00", machineName: "洗衣机 01 · 滚筒", machineFunctionName: "标准洗")
    }
}

public struct DemoUpdateChecker: UpdateChecking {
    public init() {}
    public func fetchLatestRelease() async throws -> AppReleaseInfo? {
        AppReleaseInfo(tagName: "v1.3.0", title: "泥石 v1.3.0", body: "演示环境已是最新版本", pageUrl: "https://github.com/gulijushi-svg/nishi/releases", publishedAt: "2026-12-10")
    }
}
