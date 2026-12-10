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
