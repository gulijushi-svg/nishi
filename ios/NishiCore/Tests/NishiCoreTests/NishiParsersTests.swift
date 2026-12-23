import XCTest
@testable import NishiCore

final class NishiParsersTests: XCTestCase {
    func testTermCalculatorAutoTermRules() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        let sep = cal.date(from: DateComponents(year: 2026, month: 9, day: 15))!
        XCTAssertEqual(TermCalculator.autoTerm(today: sep), TermSpec(xnm: 2026, term: 1))

        let jan = cal.date(from: DateComponents(year: 2027, month: 1, day: 10))!
        XCTAssertEqual(TermCalculator.autoTerm(today: jan), TermSpec(xnm: 2026, term: 1))

        let apr = cal.date(from: DateComponents(year: 2027, month: 4, day: 1))!
        XCTAssertEqual(TermCalculator.autoTerm(today: apr), TermSpec(xnm: 2026, term: 2))
    }

    func testWebScheduleParserParsesCoursesAndWeeks() throws {
        let json = """
        {
          "xnm": "2026",
          "xqm": "3",
          "data": {
            "xsxx": { "XM": "张三", "XH_ID": "2024001", "BJMC": "计科1班" },
            "kbList": [
              {
                "kcmc": "数据结构",
                "xqj": "1",
                "jcs": "6-7",
                "zcd": "1-16周(单)",
                "cdmc": "明科楼713",
                "xm": "韦国强"
              }
            ]
          }
        }
        """.data(using: .utf8)!
        let schedule = WebScheduleParser.parse(data: json)
        XCTAssertNotNil(schedule)
        XCTAssertEqual(schedule?.xnm, 2026)
        XCTAssertEqual(schedule?.term, 1)
        XCTAssertEqual(schedule?.student.name, "张三")
        XCTAssertEqual(schedule?.courses.count, 1)
        XCTAssertEqual(schedule?.courses.first?.weeks, [1, 3, 5, 7, 9, 11, 13, 15])
    }

    func testGradeParserParsesJsonAndHtmlFallback() {
        let html = """
        <table>
          <tr><th>课程名称</th><th>学分</th><th>成绩</th><th>任课教师</th></tr>
          <tr><td>数据结构</td><td>4.0</td><td>92</td><td>韦国强</td></tr>
          <tr><td>大学体育</td><td>1.0</td><td>80</td><td>李振华</td></tr>
        </table>
        """
        let snap = GradeParser.parseHTML(html: html, xnm: 2026, term: 1)
        XCTAssertNotNil(snap)
        XCTAssertEqual(snap?.records.count, 2)
        XCTAssertTrue(snap?.usedFallbackGradePoint == true)
        XCTAssertEqual(snap?.totalCredits() ?? 0, 5.0, accuracy: 0.01)
        XCTAssertEqual(snap?.gpa() ?? 0, (4.0 * 4.2 + 1.0 * 3.0) / 5.0, accuracy: 0.01)
    }

    func testNoticeExtractTasksAndScheduleChanges() throws {
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-12-10T12:00:00+08:00"))
        let notices = DemoFixtures.notices(now: now)
        let tasks = NoticeExtract.buildTasks(notices: notices, nowMillis: Int64(now.timeIntervalSince1970 * 1000))
        XCTAssertEqual(tasks.count, 3)
        XCTAssertEqual(tasks.first?.status, .urgent)
        XCTAssertEqual(tasks.first?.submitState, .notSubmitted)

        let changes = NoticeExtract.buildChanges(notices: notices, now: now)
        XCTAssertEqual(changes.count, 1)
        XCTAssertEqual(changes.first?.kind, .move)
        XCTAssertEqual(changes.first?.applicable, true)
    }

    func testLegacySettingsAndPeriodThirteen() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let store = NishiLocalStore(baseDirectory: directory)
        defer { try? FileManager.default.removeItem(at: directory) }

        var periods = Array(defaultPeriodTimes().prefix(12))
        periods[0].startMinute = 15
        var expected = AppSettings(xnm: 2025, term: 2, periodTimes: periods, colorScheme: .dark, showWeekend: false)
        let encoded = try JSONEncoder().encode(expected)
        XCTAssertFalse(try JSONDecoder().decode(AppSettings.self, from: encoded).showWeekend)
        var json = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        json.removeValue(forKey: "showWeekend")
        let legacy = try JSONSerialization.data(withJSONObject: json)
        expected.showWeekend = true
        XCTAssertEqual(try JSONDecoder().decode(AppSettings.self, from: legacy), expected)

        try legacy.write(to: directory.appendingPathComponent("settings.json"))
        expected.periodTimes.append(PeriodTime(period: 13, startHour: 20, startMinute: 20, endHour: 21, endMinute: 5))
        XCTAssertEqual(store.loadSettings(), expected)
        store.saveSettings(AppSettings(periodTimes: []))
        XCTAssertEqual(store.loadSettings().periodTimes, defaultPeriodTimes())

        let notice = XuexitongNotice(id: "move-13", title: "调课通知", content: "课程调整到明天第13节")
        let change = try XCTUnwrap(NoticeExtract.buildChanges(notices: [notice]).first)
        XCTAssertEqual(change.kind, .move)
        // Default rollout is nishiPrimary: generated Android period rules treat 13 as 1 then 3.
        XCTAssertEqual(change.toStartPeriod, 1)
        XCTAssertEqual(change.toEndPeriod, 3)
    }

    func testElectricityParserAndBuildingSearch() {
        let raw = #"{"result_":"true","body":"{\"roomlist\":[{\"roomfullname\":\"东校区3号公寓412\",\"roomverify\":\"3-412\",\"detaillist\":[{\"businesstype\":\"0\",\"use\":\"120.5\",\"odd\":\"45.2\",\"status\":1}]}]}"}"#
        let parsed = ElectricityParser.parse(raw)
        guard case .success(let snap) = parsed else {
            XCTFail("Expected success, got \(parsed)")
            return
        }
        XCTAssertEqual(snap.rooms.first?.remainingKwh, 45.2)
        XCTAssertEqual(snap.rooms.first?.isPoweredOn, true)
        XCTAssertTrue(ElectricityBuildingSearch.matches(query: "西区3#", zoneName: "西区", buildName: "怡馨公寓三号楼"))
        XCTAssertEqual(DeviceIdParser.normalize("https://i.ilife798.com/q/1234567890"), "1234567890")
    }

    func testWashModelsKeepPartialPayloads() throws {
        let skus = try JSONDecoder().decode([WashSku].self, from: Data("""
        [{"name":"快洗","price":2.0,"feature":"35分钟"}]
        """.utf8))
        XCTAssertEqual(skus.first?.name, "快洗")
        XCTAssertEqual(skus.first?.price, "2")
        XCTAssertEqual(skus.first?.skuId, 0)
        XCTAssertEqual(skus.first?.attach, 0)

        let page = try JSONDecoder().decode(WashOrderPage.self, from: Data("""
        {"items":[{"machineName":"2-1西","payPrice":"2.00","orderStatus":"1","createTime":"2026-11-26 22:14:23"}]}
        """.utf8))
        XCTAssertEqual(page.total, 0)
        XCTAssertEqual(page.items?.first?.machineName, "2-1西")
        XCTAssertEqual(page.items?.first?.orderStatus, 1)
        XCTAssertEqual(page.items?.first?.payPrice, "2.00")

        let scan = try JSONDecoder().decode(WashGoodsScan.self, from: Data("""
        {"id":128945,"categoryCode":1,"categoryName":"洗衣机"}
        """.utf8))
        XCTAssertEqual(scan.id, "128945")
        XCTAssertEqual(scan.categoryCode, "1")
        XCTAssertEqual(scan.categoryName, "洗衣机")

        let user = try JSONDecoder().decode(WashUserInfo.self, from: Data("""
        {"id":99,"phone":13800001234,"balance":18.5}
        """.utf8))
        XCTAssertEqual(user.id, "99")
        XCTAssertEqual(user.phone, "13800001234")
        XCTAssertEqual(user.balance, "18.5")
    }

    func testHairDryerTiersComeFromExtAttr() throws {
        let skus = try JSONDecoder().decode([WashSku].self, from: Data("""
        [{
          "skuId":"11",
          "name":"左边1号",
          "price":"0.20",
          "stockState":1,
          "scanAvailable":true,
          "extAttr":"{\\"perPrice\\":[{\\"time\\":5,\\"price\\":\\"1\\",\\"status\\":true},{\\"time\\":15,\\"price\\":\\"3.00\\",\\"status\\":true},{\\"time\\":10,\\"price\\":\\"2\\",\\"status\\":true},{\\"time\\":20,\\"price\\":\\"4\\",\\"status\\":false}]}"
        },{
          "skuId":12,
          "name":"右边2号",
          "price":0.2,
          "scanAvailable":"false",
          "extAttr":{"perPrice":[{"time":"5","price":1,"status":true}]}
        }]
        """.utf8))
        let enabled = skus[0].timeTiers.filter(\.enabled)
        XCTAssertEqual(enabled.map(\.minutes), [15, 10, 5])
        XCTAssertEqual(enabled.first?.price, "3.00")
        XCTAssertTrue(skus[0].portAvailable)
        XCTAssertFalse(skus[1].portAvailable)
        XCTAssertEqual(skus[1].timeTiers.first?.minutes, 5)
        XCTAssertEqual(washPrimaryTradeItem(goodsId: "99", skuId: "11", quantity: "15")["amount"], "15")
        XCTAssertEqual(washPrimaryTradeItem(goodsId: "99", skuId: "11", quantity: "15")["num"], "15")
        XCTAssertEqual(washPaidMessage(categoryCode: "3", portName: "左边1号", minutes: 15), "支付成功。吹风机会在到账后自动启动，请使用左边1号，约 15 分钟")
        XCTAssertTrue(washDeviceIsTimed(categoryCode: "03", skus: skus))
        XCTAssertEqual(washMoney("3.00"), "3")
        XCTAssertFalse(isTimedWashCategory("00"))
        XCTAssertEqual(washPortSummary(skus), "1/2 空闲")
    }

    func testHairDryerPortAvailabilityChecksStockStateAndExtAttr() throws {
        let skus = try JSONDecoder().decode([WashSku].self, from: Data("""
        [{
          "skuId":21,
          "name":"左边1号",
          "price":"0.20",
          "stockState":0,
          "extAttr":"{\\"perPrice\\":[{\\"time\\":5,\\"price\\":\\"1\\",\\"status\\":\\"0\\"},{\\"time\\":10,\\"price\\":\\"2\\",\\"status\\":\\"no\\"},{\\"time\\":15,\\"price\\":\\"3\\",\\"status\\":\\"1\\"}]}"
        },{
          "skuId":22,
          "name":"右边2号",
          "price":"0.20",
          "stockState":1,
          "extAttr":"{\\"perPrice\\":[{\\"time\\":5,\\"price\\":\\"1\\",\\"status\\":true}],\\"scanAvailable\\":\\"false\\"}"
        },{
          "skuId":23,
          "name":"中间3号",
          "price":"0.20",
          "extAttr":{"perPrice":[{"time":5,"price":"1","status":true}]}
        }]
        """.utf8))
        XCTAssertFalse(skus[0].portAvailable)
        XCTAssertEqual(skus[0].timeTiers.filter(\.enabled).map(\.minutes), [15])
        XCTAssertFalse(skus[1].portAvailable)
        XCTAssertTrue(skus[2].portAvailable)
        XCTAssertEqual(washPortSummary(skus), "1/3 空闲")
        XCTAssertEqual(washPortSummary(Array(skus.prefix(2))), "全部使用中")
        XCTAssertEqual(washPortSummary([]), "")
        XCTAssertTrue(washPortAvailable(stockState: nil, scanAvailable: nil))
        XCTAssertFalse(washPortAvailable(stockState: 0, scanAvailable: nil))
        XCTAssertFalse(washPortAvailable(stockState: 1, scanAvailable: nil, extAttr: #"{"scanAvailable":"0"}"#))
        XCTAssertTrue(washPortAvailable(stockState: 1, scanAvailable: true, extAttr: #"{"scanAvailable":false}"#))
    }
}
