import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import NishiCore

final class NishiRolloutTests: XCTestCase {
    private let fixedNow: Int64 = 1_792_741_500_000 // 2026-10-23 15:45:00 +08:00

    override func setUp() {
        super.setUp()
        NishiRollout.setAll(.shadow)
        NishiRollout.resetStats()
    }

    override func tearDown() {
        NishiRollout.setAll(.nishiPrimary)
        NishiRollout.resetStats()
        super.tearDown()
    }

    func testRolloutCoreModesStatsRollbackAndThrowingFallback() throws {
        let rollout = NishiRollout()
        for domain in NishiDomain.allCases {
            XCTAssertEqual(rollout.mode(for: domain), .nishiPrimary)
            XCTAssertEqual(rollout.stats(for: domain), NishiShadowStats())
        }
        rollout.setAll(.shadow)

        // Shadow mode returns native result unchanged and counts matches/mismatches.
        let matchVal = rollout.execute(.electricity, native: { 42 }, generated: { 42 })
        XCTAssertEqual(matchVal, 42)
        let mismatchVal = rollout.execute(.electricity, native: { "native" }, generated: { "generated" })
        XCTAssertEqual(mismatchVal, "native")

        struct SampleError: Error {}
        let shadowErrVal = try rollout.executeThrowing(
            .electricity,
            native: { "safe-native" },
            generated: { throw SampleError() }
        )
        XCTAssertEqual(shadowErrVal, "safe-native")
        XCTAssertEqual(
            rollout.stats(for: .electricity),
            NishiShadowStats(invocations: 3, matches: 1, mismatches: 1, shadowErrors: 1)
        )

        // nishiPrimary returns generated and falls back to native when throwing generated fails.
        rollout.setMode(.nishiPrimary, for: .electricity)
        var nativeCalled = false
        let primaryVal = rollout.execute(
            .electricity,
            native: {
                nativeCalled = true
                return "native"
            },
            generated: { "generated" }
        )
        XCTAssertEqual(primaryVal, "generated")
        XCTAssertFalse(nativeCalled)

        let fallbackVal = try rollout.executeThrowing(
            .electricity,
            native: { "native-fallback" },
            generated: { throw SampleError() }
        )
        XCTAssertEqual(fallbackVal, "native-fallback")

        // Instant rollback switches every domain to .nativeOnly and clears stats.
        rollout.resetAll()
        for domain in NishiDomain.allCases {
            XCTAssertEqual(rollout.mode(for: domain), .nativeOnly)
            XCTAssertEqual(rollout.stats(for: domain), NishiShadowStats())
        }
        var generatedCalled = false
        let rolledBack = rollout.execute(
            .electricity,
            native: { "native-only" },
            generated: {
                generatedCalled = true
                return "generated"
            }
        )
        XCTAssertEqual(rolledBack, "native-only")
        XCTAssertFalse(generatedCalled)
        XCTAssertEqual(rollout.stats(for: .electricity), NishiShadowStats())
    }

    func testElectricityDomainRolloutAndRollback() {
        let raw = #"{"body":{"roomlist":[{"roomfullname":" 东1-101 ","roomverify":" v1 ","detaillist":[{"businesstype":"0","devicename":"电表","use":"12.5","odd":"33.25","status":"1"}]}]}}"#
        let fixedTime: Int64 = 1_766_000_000_000

        // 1. nativeOnly
        NishiRollout.setMode(.nativeOnly, for: .electricity)
        let nativeRes = ElectricityParser.parse(raw, fetchedAt: fixedTime)
        XCTAssertEqual(ElectricityAccount.normalize(" 20240001 "), "20240001")
        XCTAssertEqual(NishiRollout.stats(for: .electricity), NishiShadowStats())

        // 2. shadow (0 mismatches on parity vectors)
        NishiRollout.setMode(.shadow, for: .electricity)
        NishiRollout.resetStats()
        let shadowRes = ElectricityParser.parse(raw, fetchedAt: fixedTime)
        XCTAssertEqual(shadowRes, nativeRes)
        XCTAssertEqual(ElectricityParser.parse(#"{"body":{"existflag":"0"}}"#, fetchedAt: fixedTime), .notBound)
        XCTAssertEqual(ElectricityParser.parse(#"{"msg":"学号不存在","body":""}"#, fetchedAt: fixedTime), .roomNotFound)
        XCTAssertEqual(ElectricityParser.parse("not-json", fetchedAt: fixedTime), .malformed)
        XCTAssertEqual(ElectricityAccount.normalize(" 0012 "), "0012")
        XCTAssertEqual(ElectricityAccount.normalize("123"), "")

        let stats = NishiRollout.stats(for: .electricity)
        XCTAssertEqual(stats.invocations, 6)
        XCTAssertEqual(stats.matches, 6)
        XCTAssertEqual(stats.mismatches, 0)
        XCTAssertEqual(stats.shadowErrors, 0)

        // 3. nishiPrimary
        NishiRollout.setMode(.nishiPrimary, for: .electricity)
        XCTAssertEqual(ElectricityParser.parse(raw, fetchedAt: fixedTime), nativeRes)
        XCTAssertEqual(ElectricityAccount.normalize(" 20240001 "), "20240001")

        // 4. Instant rollback
        NishiRollout.resetAll()
        XCTAssertEqual(NishiRollout.mode(for: .electricity), .nativeOnly)
        XCTAssertEqual(ElectricityParser.parse(raw, fetchedAt: fixedTime), nativeRes)
        XCTAssertEqual(NishiRollout.stats(for: .electricity), NishiShadowStats())
    }

    func testClassroomDomainRolloutAndRollback() {
        let buildingsJson = #"{"lhList":[{"JXLDM":"04","JXLMC":"4号教学楼","XQH_ID":"1"}]}"#
        let roomsJson = #"{"items":[{"cd_id":"1","cdbh":"04101","cdmc":"崇智楼101","lh":"04","jxlmc":"4号教学楼","xqh_id":"1","xqmc":"","cdlbmc":"多媒体教室","zws":60,"lch":"1","sfkjy":"是"}]}"#

        // Shadow mode with default fallback has 100% parity
        NishiRollout.setMode(.shadow, for: .classroom)
        NishiRollout.resetStats()
        let buildings = NishiClassroomRollout.parseBuildings(buildingsJson)
        let meta = NishiClassroomRollout.parseMeta(xqjcJson: buildingsJson, qtlbJson: #"{"DQZC":5,"DQXQ":3,"nxqzcList":[1,2]}"#)
        let rooms = NishiClassroomRollout.parseClassrooms(roomsJson)
        let grouped = NishiClassroomRollout.groupByBuilding(rooms)
        let floors = NishiClassroomRollout.groupRoomsByFloor(rooms)

        XCTAssertEqual(buildings.first?.displayName, "崇智楼")
        XCTAssertEqual(meta.currentWeek, 5)
        XCTAssertEqual(grouped.first?.freeCount, 1)
        XCTAssertEqual(floors.first?.label, "1 楼")

        let stats = NishiRollout.stats(for: .classroom)
        XCTAssertEqual(stats.invocations, 5)
        XCTAssertEqual(stats.matches, 5)
        XCTAssertEqual(stats.mismatches, 0)
        XCTAssertEqual(stats.shadowErrors, 0)

        // Custom nativeFallback verifies shadow returns native while nishiPrimary uses generated
        let fallbackShadow = NishiClassroomRollout.parseBuildings(buildingsJson, nativeFallback: { [] })
        XCTAssertTrue(fallbackShadow.isEmpty)
        XCTAssertEqual(NishiRollout.stats(for: .classroom).mismatches, 1)

        NishiRollout.setMode(.nishiPrimary, for: .classroom)
        let primaryBuildings = NishiClassroomRollout.parseBuildings(buildingsJson, nativeFallback: { [] })
        XCTAssertEqual(primaryBuildings.count, 1)

        NishiRollout.resetAll()
        XCTAssertEqual(NishiRollout.mode(for: .classroom), .nativeOnly)
        XCTAssertTrue(NishiClassroomRollout.parseBuildings(buildingsJson, nativeFallback: { [] }).isEmpty)
    }

    func testXuexitongDomainRolloutEdgeCasesAndRollback() {
        let refDate = Date(timeIntervalSince1970: Double(fixedNow) / 1000.0)
        let hwNotice = XuexitongNotice(
            id: "SYN-HW-001",
            title: "作业:《数据库原理》第一章作业",
            content: "课程名称：数据库原理\n作业名称：第一章作业\n开始时间：2026-10-21 12:08\n结束时间：2026-10-25 23:00",
            sender: "学习通知",
            timeText: "2026-10-21 12:08:00",
            timeMillis: 1_792_555_680_000,
            serverUnread: true,
            category: .homework,
            deadline: "2026-10-25 23:00",
            attachmentName: "第一章作业",
            attachmentUrl: "https://example.com/work?taskrefId=1001",
            attachmentKind: "work"
        )
        let changeNotice = XuexitongNotice(
            id: "SYN-CH-001",
            title: "《数据库原理》调课通知",
            content: "因明天下午（周三，9月23日）有会议，明天下午678节的《数据库原理》课程调整到明天上午345节，地点在示例楼A101，请相互通知。",
            sender: "教师甲",
            timeText: "2026-09-22 21:08:00",
            timeMillis: 1_790_082_480_000,
            serverUnread: true,
            category: .announcement
        )

        // Shadow mode on parity vectors -> 0 mismatches
        NishiRollout.setMode(.shadow, for: .xuexitong)
        NishiRollout.resetStats()
        XCTAssertEqual(NoticeFormat.stripHtml("<p>课程名称：软件工程<br>提交</p>"), "课程名称：软件工程\n提交")
        XCTAssertEqual(NoticeFormat.classify(title: "签到通知", content: "手势签到"), .signin)
        XCTAssertEqual(NoticeFormat.extractDeadline(title: "作业", content: "结束时间：2026-10-25 23:00"), "2026-10-25 23:00")
        let parsedTs = NoticeFormat.parseTime("2026-10-22 17:15:24", now: refDate)
        XCTAssertGreaterThan(parsedTs, 0)
        XCTAssertEqual(NoticeFormat.relativeTime(fixedNow - 600_000, nowMillis: fixedNow), "10分钟前")
        XCTAssertEqual(NoticeFormat.cleanTitle("【作业】第一章", category: .homework), "第一章")
        XCTAssertEqual(NoticeExtract.statusOf(deadline: fixedNow + 3_600_000, nowMillis: fixedNow), .urgent)
        let tasks = NoticeExtract.buildTasks(notices: [hwNotice], nowMillis: fixedNow)
        XCTAssertEqual(tasks.count, 1)
        let changes = NoticeExtract.buildChanges(notices: [changeNotice], now: refDate)
        XCTAssertEqual(changes.count, 1)
        let merged = NoticeMerge.merge(fetched: [hwNotice], old: [], locallyRead: [], firstBaseline: false)
        XCTAssertEqual(merged.unreadCount, 1)

        let parityStats = NishiRollout.stats(for: .xuexitong)
        XCTAssertEqual(parityStats.invocations, 10)
        XCTAssertEqual(parityStats.matches, 10)
        XCTAssertEqual(parityStats.mismatches, 0)
        XCTAssertEqual(parityStats.shadowErrors, 0)

        // Known iOS-vs-Android edge case: date-only string & period 13.
        // In .shadow, native iOS behavior is preserved while mismatches increment.
        let dateOnlyShadow = NoticeFormat.parseTime("2026-10-22", now: refDate)
        XCTAssertGreaterThan(dateOnlyShadow, 0)
        let p13Notice = XuexitongNotice(
            id: "CH-13",
            title: "《编译原理》调课通知",
            content: "原课程调整到明天13节",
            timeMillis: fixedNow,
            category: .announcement
        )
        let p13Shadow = NoticeExtract.buildChanges(notices: [p13Notice], now: refDate).first
        XCTAssertEqual(p13Shadow?.toStartPeriod, 13)
        XCTAssertEqual(NishiRollout.stats(for: .xuexitong).mismatches, 2)

        // In .nishiPrimary, Android-canonical generated logic activates.
        NishiRollout.setMode(.nishiPrimary, for: .xuexitong)
        XCTAssertEqual(NoticeFormat.parseTime("2026-10-22", now: refDate), 0)
        let p13Primary = NoticeExtract.buildChanges(notices: [p13Notice], now: refDate).first
        XCTAssertEqual(p13Primary?.toStartPeriod, 1)
        XCTAssertEqual(p13Primary?.toEndPeriod, 3)
        XCTAssertEqual(NoticeExtract.buildTasks(notices: [hwNotice], nowMillis: fixedNow), tasks)

        // Instant rollback restores nativeOnly immediately.
        NishiRollout.resetAll()
        XCTAssertEqual(NishiRollout.mode(for: .xuexitong), .nativeOnly)
        XCTAssertGreaterThan(NoticeFormat.parseTime("2026-10-22", now: refDate), 0)
        XCTAssertEqual(NoticeExtract.buildChanges(notices: [p13Notice], now: refDate).first?.toStartPeriod, 13)
    }

    func testPickupDomainRolloutAndRollback() throws {
        let no = "YT123456789012"
        let sfNo = "SF123456789012"
        let whenMs: Int64 = 1_700_000_000_000
        let nowMs: Int64 = 1_850_000_000_000
        let smsBody = "【菜鸟驿站】您的圆通包裹已到菜鸟驿站，运单号 \(no)，取件码 5-2-1088，请凭码取件。"
        let sfJson = try PickupJSON.parseObject(#"{"billCode":"SF123456789012","pickupCode":"4112"}"#)
        let pddIdJson = try PickupJSON.parseObject(#"{"identification_code":"DD-SAMPLE-01","expire_mills":603000}"#)
        let pddPickupJson = try PickupJSON.parseObject(#"{"status_type":400,"pick_code":"取件码：A-05-0432"}"#)
        let tbJson = try PickupJSON.parseObject(
            #"{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[{"waybillNo":"YT123456789012","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}]}]}}}"#
        )
        let tbAdapter = TaobaoAdapter(http: PickupRolloutDummyTransport())

        // Shadow mode -> 0 mismatches
        NishiRollout.setMode(.shadow, for: .pickup)
        NishiRollout.resetStats()
        XCTAssertTrue(WaybillNumbers.isComplete(no))
        XCTAssertEqual(WaybillNumbers.extract("单号：\(no)"), no)
        XCTAssertEqual(WaybillNumbers.extractFromMessage("单号 \(no)"), no)
        XCTAssertTrue(WaybillNumbers.isSf(sfNo))
        XCTAssertTrue(PickupCodes.usable("5-2-1088"))
        XCTAssertNotNil(PickupCodes.match(PickupCode(expressId: no, platform: .pdd, code: "5-2-1088"), no: no, platform: .pdd))
        XCTAssertTrue(PickupPlatform.taobao.acceptsLoginUrl("https://login.m.taobao.com/login.htm"))
        XCTAssertFalse(SmsCodeExtractor.containsVerificationCode(smsBody))
        let sms = SmsCodeExtractor.extract(body: smsBody, date: whenMs)
        XCTAssertEqual(sms?.code, "5-2-1088")
        let notif = SmsCodeExtractor.extractFromNotification(packageName: "com.cainiao.wireless", title: "包裹到站", text: "取件码 A12-3456", whenMs: whenMs)
        XCTAssertEqual(notif?.station, "菜鸟驿站")
        XCTAssertEqual(SfAdapter.build(timeSec: 1_640_010_000 + 100, staticSeg: "2853414300"), "100ACS2853414300")
        XCTAssertEqual(SfAdapter.sfPickup(item: sfJson, requested: sfNo)?.code, "4112")
        XCTAssertEqual(PddAdapter.sanitizePddError("操作过于频繁，请稍后再试", errCode: "54001"), "操作过于频繁，请稍后再试 (54001)")
        let pddId = try PddAdapter.pddIdentity(pddIdJson, requestedAt: nowMs)
        XCTAssertEqual(pddId.content, "DD-SAMPLE-01")
        let pddPickup = PddAdapter.pddPickup(pddPickupJson)
        XCTAssertEqual(pddPickup.0, .waitPickup)
        XCTAssertEqual(pddPickup.1, "A-05-0432")
        let tbHit = try tbAdapter.matchSearch(tbJson, expressId: no)
        XCTAssertEqual(tbHit?.0.pickupCode, "A-12-0304")
        XCTAssertEqual(tbHit?.1, "YZ")

        let stats = NishiRollout.stats(for: .pickup)
        XCTAssertEqual(stats.invocations, 16)
        XCTAssertEqual(stats.matches, 16)
        XCTAssertEqual(stats.mismatches, 0)
        XCTAssertEqual(stats.shadowErrors, 0)

        // nishiPrimary
        NishiRollout.setMode(.nishiPrimary, for: .pickup)
        XCTAssertEqual(SmsCodeExtractor.extract(body: smsBody, date: whenMs), sms)
        XCTAssertEqual(SfAdapter.sfPickup(item: sfJson, requested: sfNo)?.code, "4112")
        XCTAssertEqual(try PddAdapter.pddIdentity(pddIdJson, requestedAt: nowMs), pddId)
        XCTAssertEqual(try tbAdapter.matchSearch(tbJson, expressId: no)?.0.pickupCode, "A-12-0304")

        // Rollback
        NishiRollout.resetAll()
        XCTAssertEqual(NishiRollout.mode(for: .pickup), .nativeOnly)
        XCTAssertEqual(WaybillNumbers.extract("单号：\(no)"), no)
        XCTAssertEqual(NishiRollout.stats(for: .pickup), NishiShadowStats())
    }

    func testPocketAndCreditDomainsRolloutEdgeCasesAndRollback() throws {
        // --- Pocket domain ---
        NishiRollout.setMode(.shadow, for: .pocket)
        NishiRollout.resetStats()

        XCTAssertTrue(PocketIdentity.isPhone("13800138000"))
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "13800138000", teachingAccount: "20240002"), "20240002")
        XCTAssertTrue(PocketIdentity.isCampusLife(name: "校园生活"))
        XCTAssertTrue(PocketLinks.isTrustedWebUrl("https://mobile.pocketuni.net/applyNew/#/"))
        XCTAssertEqual(PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail?activityId=42"), 42)
        XCTAssertEqual(PocketLinks.extractActivityId("邀请参加 https://h5.pocketuni.net/share/activityDetail?activityId=42，快来看看！"), 42)

        let schoolsBody = #"{"code":0,"data":{"list":[{"id":2401,"name":"郑州师范学院"}]}}"#
        let legacyBody = #"[{"name":"郑州师范学院","school":"88"}]"#
        let schools = try pocketParseSchoolList(schoolsBody)
        let codes = pocketParseLegacySchoolCodes(legacyBody)
        let mergedSchools = pocketMergeSchoolCodes(schools, codes: codes)
        XCTAssertEqual(pocketMatchSchool(mergedSchools)?.code, "88")

        let actBody = #"{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-01 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1}}}"#
        let actPage = try pocketParseActivities(actBody)
        XCTAssertEqual(actPage.items.count, 1)
        XCTAssertEqual(pocketCountdownText(endAtMillis: 2_000_000_000_000, nowMillis: 1_998_883_160_000), "12天 22:14:00")
        XCTAssertEqual(pocketPlaceText(parts: ["河南省", "郑州市", "金水区", "郑州市"]), "河南省郑州市金水区")

        let noticesBody = #"{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(try pocketParseNotices(noticesBody).items.count, 1)
        let membersBody = #"{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(try pocketParseMembers(membersBody).items.count, 1)
        let signBody = #"{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":"0","isMidSign":0,"multiSign":false,"multiSignOkCount":0,"multiSignCount":0}}"#
        XCTAssertTrue(try pocketParseSignRecord(signBody).marks[0].done)
        let tribesBody = #"{"code":0,"data":{"list":[{"id":2,"name":"读书会","typeName":"文体","college":"文学院","activeNum":"99"}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(try pocketParseTribes(tribesBody).items.count, 1)
        let tribeInfo = #"{"code":0,"data":{"id":2,"name":"读书会","typeName":"文体","college":"文学院","intro":"<p>读书</p>","joinStatus":0}}"#
        XCTAssertTrue(try pocketParseTribeDetail(infoBody: tribeInfo, joinBody: #"{"code":0,"data":{"id":5}}"#).pending)
        let statsBody = #"{"code":0,"data":{"credit":"12.5","cx":"100","puAmount":"30"}}"#
        XCTAssertEqual(try pocketParseStats(statsBody).credit, "12.5")
        XCTAssertEqual(try pocketParseTodoCount(#"{"code":0,"data":{"pageInfo":{"count":4}}}"#), 4)
        let sysBody = #"{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":1}}}"#
        let schBody = #"{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}"#
        XCTAssertEqual(try pocketMergeMessages(system: sysBody, school: schBody).items.count, 2)
        XCTAssertEqual(pocketParseEntries(#"{"content":[{"name":"二课部落","code":"pu_organization"},{"name":"校园生活","code":"CampusLife"}]}"#).count, 1)
        XCTAssertEqual(pocketH5Pages().count, 4)
        XCTAssertEqual(pocketClassWebUrl("https://class.pocketuni.net/#/tribe", token: "tok", sid: "2040"), "https://class.pocketuni.net/?token=tok&sid=2040#/tribe")
        let range = pocketMonthEpochRange(year: 2026, month: 3)
        XCTAssertLessThan(range.0, range.1)
        XCTAssertEqual(pocketMarkedDays(in: actPage.items, year: 2026, month: 3), [1])
        XCTAssertTrue(pocketQrFresh(timestamp: 1_700_000_000, nowSeconds: 1_700_000_010, limitSeconds: 30))
        XCTAssertEqual(pocketParseQr("xyhui://activity/42/99").activityId, 42)

        let pocketStats = NishiRollout.stats(for: .pocket)
        XCTAssertGreaterThanOrEqual(pocketStats.invocations, 27)
        XCTAssertEqual(pocketStats.matches, pocketStats.invocations)
        XCTAssertEqual(pocketStats.mismatches, 0)
        XCTAssertEqual(pocketStats.shadowErrors, 0)

        // Known trailing-dot divergence: shadow keeps native true + counts mismatch; nishiPrimary enforces strict false.
        XCTAssertTrue(PocketLinks.isTrustedWebUrl("https://class.pocketuni.net./"))
        XCTAssertEqual(NishiRollout.stats(for: .pocket).mismatches, 1)

        NishiRollout.setMode(.nishiPrimary, for: .pocket)
        XCTAssertFalse(PocketLinks.isTrustedWebUrl("https://class.pocketuni.net./"))
        XCTAssertEqual(try pocketParseActivities(actBody).items, actPage.items)

        // --- Credit domain ---
        NishiRollout.setMode(.shadow, for: .credit)
        NishiRollout.resetStats()

        XCTAssertTrue(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/form?formId=101"))
        XCTAssertEqual(pocketCreditAuditorModuleCode(for: 3), 401)
        XCTAssertEqual(pocketNormalizeCreditUrl("pu/2026/cert.jpg"), "https://img.pocketuni.net/pu/2026/cert.jpg")

        let info = #"{"code":0,"data":{"creditName":"素拓学分","laborCreditName":"劳动学分","laborName":"劳动实践","laborNameShort":"劳动","realname":"张三","username":"2024001"}}"#
        let mod = #"{"code":0,"data":{"list":[{"short":"labor","status":1},{"short":"young_marx","status":1}]}}"#
        let overview = pocketParseCreditOverview(infoBody: info, moduleBody: mod)
        XCTAssertTrue(overview.hasLabor)
        XCTAssertTrue(overview.hasYoungMarx)

        let catsBody = #"{"code":0,"data":{"list":[{"id":1,"name":"<b>技能培训类</b>","children":[],"formList":[{"id":102,"name":"个人荣誉表彰","title":""}]}]}}"#
        let cats = try pocketParseCreditCategories(catsBody)
        XCTAssertEqual(cats.count, 1)

        let listBody = #"{"code":0,"data":{"list":[{"id":5001,"formId":102,"name":"文明交通","categoryName":"技能培训类","formName":"个人荣誉表彰","puType":0,"createdAt":"2026-12-11 12:11:54","auditor":"张倩","credit":"5","isZyfw":0,"semName":"2026-2027学年第一学期"}],"pageInfo":{"page":1,"total":3,"count":25}}}"#
        let recs = try pocketParseCreditRecords(listBody)
        XCTAssertEqual(recs.items.count, 1)

        let detailBody = #"{"code":0,"data":{"id":5001,"formId":102,"status":0,"name":"文明交通","categoryName":"技能培训类","formName":"个人荣誉表彰","defaultSem":"实践或获奖时间","semName":"2026-2027学年第一学期","formOpt":[{"id":1,"name":"等级","type":3,"value":"院级","credit":"5","attachInfo":[]}],"auditInfo":[{"name":"张倩","statusName":"待审核","auditStep":"初审","AuditorTime":"2026-12-11 12:20:00","reason":""}]}}"#
        let detail = try pocketParseCreditRecordDetail(detailBody)
        XCTAssertEqual(detail.status, .pending)

        let creditStats = NishiRollout.stats(for: .credit)
        XCTAssertEqual(creditStats.invocations, 7)
        XCTAssertEqual(creditStats.matches, 7)
        XCTAssertEqual(creditStats.mismatches, 0)
        XCTAssertEqual(creditStats.shadowErrors, 0)

        NishiRollout.setMode(.nishiPrimary, for: .credit)
        XCTAssertEqual(pocketParseCreditOverview(infoBody: info, moduleBody: mod), overview)
        XCTAssertEqual(try pocketParseCreditCategories(catsBody), cats)
        XCTAssertEqual(try pocketParseCreditRecords(listBody).items, recs.items)
        XCTAssertEqual(try pocketParseCreditRecordDetail(detailBody), detail)

        // Instant rollback across both pocket and credit
        NishiRollout.resetAll()
        XCTAssertEqual(NishiRollout.mode(for: .pocket), .nativeOnly)
        XCTAssertEqual(NishiRollout.mode(for: .credit), .nativeOnly)
        XCTAssertTrue(PocketLinks.isTrustedWebUrl("https://class.pocketuni.net./"))
        XCTAssertEqual(pocketCreditAuditorModuleCode(for: 3), 401)
    }
}

private struct PickupRolloutDummyTransport: PickupHTTPTransport {
    func send(_ request: URLRequest, followRedirects: Bool) async throws -> PickupHTTPResponse {
        PickupHTTPResponse(statusCode: 200, body: Data(), setCookies: [], headers: [:])
    }
}
