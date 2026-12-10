import XCTest
@testable import NishiCore

final class PocketProtocolTests: XCTestCase {
    func testStudentIdComesFromTheAcademicSystem() {
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "20240101", teachingAccount: "other"), "20240101")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "  20240101  ", teachingAccount: ""), "20240101")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "", teachingAccount: "20240002"), "20240002")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: nil, teachingAccount: " 20240002 "), "20240002")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "  ", teachingAccount: " "), "")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "13800138000", teachingAccount: "20240002"), "20240002")
        XCTAssertEqual(PocketIdentity.academicStudentId(scheduleStudentId: "13800138000", teachingAccount: ""), "")
    }

    func testSchoolMatchIsExactlyZhengzhouNormal() throws {
        let schools = try pocketParseSchoolList(#"{"code":0,"data":{"list":[{"id":11,"name":"郑州师范学院附属中学"},{"id":2401,"name":"郑州师范学院"},{"id":12,"name":"郑州大学"}]}}"#)
        XCTAssertEqual(pocketMatchSchool(schools)?.id, "2401")
        let merged = pocketMergeSchoolCodes(schools, codes: ["郑州师范学院": "88"])
        XCTAssertEqual(merged.first { $0.id == "2401" }?.code, "88")
    }

    func testEntriesOmitCampusLife() {
        let visible = pocketParseEntries(#"{"content":[{"name":"二课部落","code":"pu_organization"},{"name":"校园生活","code":"CampusLife"},{"name":"活动日历","code":"eventCalendar"}]}"#)
        XCTAssertEqual(visible.map(\.name), ["二课部落", "活动日历"])
    }

    func testXSignRoundTripsTheOfficialPayload() {
        let iv = Array(UInt8(0)..<16)
        let token = PocketSign.xSign(epochSeconds: 1_700_000_000, echo: "11111111-1111-4111-8111-111111111111", iv: iv)
        XCTAssertEqual(
            PocketSign.open(token),
            #"{"echo":"11111111-1111-4111-8111-111111111111","client":"android","timestamp":"1700000000"}"#
        )
    }

    func testLoginBodyUsesAcademicIdAndNumericSchoolId() throws {
        let body = pocketLoginBody(account: "20240101", password: "secret", sid: 2401)
        let data = try JSONSerialization.data(withJSONObject: body)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        XCTAssertEqual(json?["userName"] as? String, "20240101")
        XCTAssertEqual((json?["sid"] as? NSNumber)?.int64Value, 2401)
        XCTAssertEqual(json?["device"] as? String, "app")
        XCTAssertNil(json?["schoolName"])
        XCTAssertEqual(json?["password"] as? String, "secret")
    }

    func testActivityListAndDetailFollowServerButtons() throws {
        let page = try pocketParseActivities(#"{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-01 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1}}}"#)
        XCTAssertEqual(page.items.map(\.id), [7])
        XCTAssertEqual(page.items.first?.name, "志愿")
        XCTAssertFalse(page.hasMore(loaded: 1, lastBatch: 1, limit: 20))

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        let now = calendar.date(from: DateComponents(year: 2026, month: 3, day: 1, hour: 8))!
        let detail = try pocketParseActivityDetail(
            #"{"code":0,"data":{"baseInfo":{"id":7,"name":"志愿","content":"你好<br>世界"},"buttonInfo":[{"name":"已收藏","event":"cancelCollect"},{"name":"我要报名","event":"join"}],"joinStatus":{"ruleName":"开始前可取消"}}}"#,
            nowMillis: Int64(now.timeIntervalSince1970 * 1000)
        )
        XCTAssertEqual(detail.actionEvent, "join")
        XCTAssertTrue(detail.actionEnabled)
        XCTAssertTrue(detail.collected)
        XCTAssertEqual(detail.content, "你好\n世界")
        XCTAssertEqual(detail.ruleName, "开始前可取消")
    }

    func testActivityDetailKeepsOfficialFields() throws {
        let detail = try pocketParseActivityDetail(
            #"{"code":0,"data":{"baseInfo":{"id":9,"name":"茶香漫纸","statusName":"未开始","joinType":2,"levelName":"校级","categoryName":"文体艺术","startTime":"2026-12-18 12:00:00","endTime":"2026-12-23 12:00:00","joinStartTime":"2026-12-16 12:30:00","joinEndTime":"2026-12-18 12:30:00","credit":"2","allowUserCount":200,"joinUserCount":1,"signInUserCount":1,"signOutUserCount":1,"creatorName":"朱鑫淼","description":"简介"}}}"#,
            nowMillis: 0
        )
        XCTAssertEqual(detail.duration, "120小时")
        XCTAssertEqual(detail.joinStartTime, "2026-12-16 12:30:00")
        XCTAssertEqual(detail.creatorName, "朱鑫淼")
        XCTAssertEqual(detail.allowUserCount, "200")
        XCTAssertEqual(detail.signInUserCount, "1")
        XCTAssertEqual(detail.signOutUserCount, "1")
        XCTAssertTrue(detail.needAudit)
        XCTAssertEqual(detail.content, "简介")
        XCTAssertGreaterThan(detail.endAtMillis, 0)
    }

    func testLiveActivityInfoShape() throws {
        let detail = try pocketParseActivityDetail(
            #"{"code":0,"data":{"baseInfo":{"name":"读书角","logo":"https://img.pocketuni.net//lzlg/cover.png","credit":2,"puAmount":3,"address":"图书馆211","description":"现场签到<img src='https://img.pocketuni.net/a.png'>","joinType":2,"signType":2,"signPlace":"图书馆门口","signRadius":100,"needSignOut":1,"contact":"时慧","contactPhone":"13800001111","signStartTime":"2024-04-01 18:30:00","allowCollege":[{"name":"文学院"}]},"newsInfo":{"title":"集合","content":"门口见"},"evaluateInfo":{"averageStar":4.5}}}"#,
            nowMillis: 0
        )
        XCTAssertEqual(detail.logoUrl, "https://img.pocketuni.net/lzlg/cover.png")
        XCTAssertEqual(detail.address, "图书馆211")
        XCTAssertEqual(detail.credit, "2")
        XCTAssertEqual(detail.puAmount, "3")
        XCTAssertEqual(detail.signInAddress, "图书馆门口（100米内）")
        XCTAssertEqual(detail.signTypeName, "定位签到")
        XCTAssertEqual(detail.signOutRule, "需要签退")
        XCTAssertEqual(detail.contact, "时慧 · 13800001111")
        XCTAssertEqual(detail.content, "现场签到")
        XCTAssertEqual(detail.pictures, ["https://img.pocketuni.net/a.png"])
        XCTAssertEqual(detail.newsTitle, "集合")
        XCTAssertEqual(detail.newsContent, "门口见")
        XCTAssertEqual(detail.joinScope, "文学院")
        XCTAssertEqual(detail.averageStar, "4.5")
        XCTAssertEqual(detail.signStartTime, "2024-04-01 18:30:00")
        XCTAssertTrue(detail.needAudit)
        XCTAssertEqual(pocketPhone("***********"), "")
        XCTAssertEqual(pocketSignTypeName(1), "扫码签到")
    }

    func testCountdownFormatsRemainingTime() {
        let end: Int64 = 2_000_000_000_000
        let now = end - 1_116_840_000
        XCTAssertEqual(pocketCountdownText(endAtMillis: end, nowMillis: now), "12天 22:14:00")
        XCTAssertEqual(pocketCountdownText(endAtMillis: end, nowMillis: end + Int64(1)), "活动已结束")
        XCTAssertEqual(pocketCountdownText(endAtMillis: 0, nowMillis: 1), "")
    }

    func testNoticesMembersAndSignRecordUseOfficialLists() throws {
        XCTAssertEqual(pocketPlaceText(line: "郑州师范学院", parts: ["河南省"]), "郑州师范学院")
        XCTAssertEqual(pocketPlaceText(parts: ["河南省", "郑州市", "金水区", "郑州市"]), "河南省郑州市金水区")

        let notices = try pocketParseNotices(#"{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}}],"pageInfo":{"count":1,"page":1,"total":1}}}"#)
        XCTAssertEqual(notices.items.first?.title, "集合")
        XCTAssertEqual(notices.items.first?.content, "门口\n见")
        XCTAssertEqual(notices.items.first?.author, "主办")
        let members = try pocketParseMembers(#"{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}"#)
        XCTAssertEqual(members.items.first?.name, "李四")
        XCTAssertEqual(members.items.first?.meta, "软工1班 · 计算机")
        let record = try pocketParseSignRecord(#"{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":"0","isMidSign":1,"midSignList":[{"name":"中场","createdAt":"12:30"}],"multiSign":true,"multiSignOkCount":1,"multiSignCount":3}}"#)
        XCTAssertEqual(record.marks.first?.done, true)
        XCTAssertEqual(record.marks.last?.done, false)
        XCTAssertEqual(record.midways.first?.title, "中场")
        XCTAssertTrue(record.multi)
        XCTAssertEqual(record.multiDone, "1")
    }

    func testMessagesReadSchoolListFromMsgList() throws {
        let feed = try pocketMergeMessages(
            system: #"{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":2}}}"#,
            school: #"{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}"#
        )
        XCTAssertEqual(feed.items.map(\.title), ["校内", "系统"])
        XCTAssertEqual(feed.items.first?.id, "sch:9")
        XCTAssertTrue(feed.items.last?.isUnread == true)
        XCTAssertTrue(feed.more)
    }

    func testLoginResponseKeepsSchoolWhenSidMissing() throws {
        var session = PocketSession()
        session.schoolGoId = "2401"
        let challenge = try pocketApplyLogin(&session, body: #"{"code":0,"data":{"token":"t","sid":"","oldUserInfo":{"oauth_token":"ot","oauth_token_secret":"os","user_info":{"uid":"8","user_name":"20240101"}},"baseUserInfo":{}}}"#)
        XCTAssertNil(challenge)
        XCTAssertEqual(session.goId, "2401")
        XCTAssertEqual(session.uid, "8")
        XCTAssertEqual(session.userName, "20240101")
        XCTAssertTrue(session.ready)
    }

    func testShareLinkOpensThatActivity() {
        let share = "https://h5.pocketuni.net/share/activityDetail?activityId=392549955928069&sid=204033791164416"
        XCTAssertEqual(PocketLinks.activityId(share), 392549955928069)
        XCTAssertEqual(PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail/?activityId=392549955928069"), 392549955928069)
        XCTAssertNil(PocketLinks.activityId("https://example.com/share/activityDetail?activityId=392549955928069"))
        XCTAssertNil(PocketLinks.activityId("https://h5.pocketuni.net/share/weibo?activityId=9"))
        let ext = #"{"redirect_url":"","relation_id":"392549955928069","redirect_type":"event"}"#
            .addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!
        XCTAssertEqual(PocketLinks.activityId("puapp://pocketuni.net/share?ExtPar=\(ext)"), 392549955928069)
        let tribe = #"{"relation_id":"99","redirect_type":"tribe"}"#.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!
        XCTAssertNil(PocketLinks.activityId("puapp://pocketuni.net/share?ExtPar=\(tribe)"))
    }
}
