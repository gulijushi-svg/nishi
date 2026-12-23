import Foundation
import XCTest
@testable import NishiCore

final class NishiPocketParityTests: XCTestCase {
    private func nativeActivity(_ g: NishiPocket.PocketActivity) -> PocketActivity {
        PocketActivity(
            id: g.id, name: g.name, address: g.address, startTime: g.startTime, endTime: g.endTime,
            statusName: g.statusName, credit: g.credit, puAmount: g.puAmount,
            joinUserCount: g.joinUserCount, allowUserCount: g.allowUserCount
        )
    }

    private func nativeActivityDetail(_ g: NishiPocket.PocketActivityDetail) -> PocketActivityDetail {
        PocketActivityDetail(
            id: g.id, name: g.name, address: g.address, startTime: g.startTime, endTime: g.endTime,
            statusName: g.statusName, credit: g.credit, content: g.content,
            actionLabel: g.actionLabel, actionEvent: g.actionEvent, actionEnabled: g.actionEnabled,
            collected: g.collected, ruleName: g.ruleName, joinStartTime: g.joinStartTime,
            joinEndTime: g.joinEndTime, duration: g.duration, allowUserCount: g.allowUserCount,
            joinUserCount: g.joinUserCount, signInUserCount: g.signInUserCount,
            signOutUserCount: g.signOutUserCount, creatorName: g.creatorName, levelName: g.levelName,
            categoryName: g.categoryName, needAudit: g.needAudit, signInAddress: g.signInAddress,
            signOutAddress: g.signOutAddress, endAtMillis: g.endAtMillis, logoUrl: g.logoUrl,
            pictures: g.pictures, puAmount: g.puAmount, contact: g.contact,
            signStartTime: g.signStartTime, signOutStartTime: g.signOutStartTime,
            signTypeName: g.signTypeName, signOutRule: g.signOutRule, newsTitle: g.newsTitle,
            newsContent: g.newsContent, averageStar: g.averageStar, joinScope: g.joinScope
        )
    }

    private func nativeNotice(_ g: NishiPocket.PocketNotice) -> PocketNotice {
        PocketNotice(id: g.id, title: g.title, content: g.content, time: g.time, author: g.author)
    }

    private func nativeMember(_ g: NishiPocket.PocketMember) -> PocketMember {
        PocketMember(id: g.id, name: g.name, level: g.level, signName: g.signName, meta: g.meta)
    }

    private func nativeSignRecord(_ g: NishiPocket.PocketSignRecord) -> PocketSignRecord {
        PocketSignRecord(
            marks: g.marks.map { PocketSignMark(title: $0.title, done: $0.done, time: $0.time, address: $0.address, remark: $0.remark) },
            midways: g.midways.map { PocketSignMark(title: $0.title, done: $0.done, time: $0.time, address: $0.address, remark: $0.remark) },
            multi: g.multi, multiDone: g.multiDone, multiTotal: g.multiTotal
        )
    }

    private func nativeTribe(_ g: NishiPocket.PocketTribe) -> PocketTribe {
        PocketTribe(id: g.id, name: g.name, typeName: g.typeName, college: g.college, activeNum: g.activeNum)
    }

    private func nativeTribeDetail(_ g: NishiPocket.PocketTribeDetail) -> PocketTribeDetail {
        PocketTribeDetail(id: g.id, name: g.name, typeName: g.typeName, college: g.college, intro: g.intro, member: g.member, pending: g.pending)
    }

    private func nativeMessage(_ g: NishiPocket.PocketMessage) -> PocketMessage {
        // Android/NishiLang uses serverRead; iOS stores isUnread = !serverRead.
        PocketMessage(id: g.key, kind: g.kind, title: g.title, content: g.content, time: g.time, isUnread: !g.serverRead)
    }

    private func nativeStatus(_ s: NishiCredit.PocketCreditStatusTab) -> PocketCreditStatusTab {
        switch s {
        case .pending: return .pending
        case .approved: return .approved
        case .rejected: return .rejected
        }
    }

    private func nativeCreditCategory(_ g: NishiCredit.PocketCreditCategory) -> PocketCreditCategory {
        PocketCreditCategory(
            id: g.id,
            name: g.name,
            children: g.children.map(nativeCreditCategory),
            forms: g.forms.map { PocketCreditFormEntry(id: $0.id, name: $0.name, subtitle: $0.subtitle) }
        )
    }

    func testIdentityLinksQrAndCalendarParity() {
        XCTAssertEqual(NishiPocket.schoolName, PocketIdentity.schoolName)
        XCTAssertEqual(NishiPocket.userAgent, PocketIdentity.userAgent)
        XCTAssertEqual(NishiPocket.device, PocketIdentity.device)
        XCTAssertEqual(NishiPocket.lutBase, PocketIdentity.lutBase)
        XCTAssertEqual(NishiPocket.legacyBase, PocketIdentity.legacyBase)

        for raw in ["13800138000", "1380013800a", "1380013800", "23800138000", ""] {
            XCTAssertEqual(NishiPocket.isPhone(raw), PocketIdentity.isPhone(raw), raw)
        }
        for (sched, teach): (String?, String?) in [("20240101", "other"), ("", "20240002"), (nil, " 20240002 "), ("13800138000", "20240002")] {
            XCTAssertEqual(NishiPocket.academicStudentId(sched, teach), PocketIdentity.academicStudentId(scheduleStudentId: sched, teachingAccount: teach))
        }
        XCTAssertEqual(NishiPocket.pocketH5Pages().map(\.name), pocketH5Pages().map(\.name))
        XCTAssertEqual(NishiPocket.pocketH5Pages().map(\.url), pocketH5Pages().map(\.url))

        XCTAssertEqual(
            NishiPocket.pocketPlaceText(NishiPocket.PocketPlace(line: "", admin: "河南省", locality: "郑州市", district: "金水区", street: "", name: "郑州市")),
            pocketPlaceText(parts: ["河南省", "郑州市", "金水区", "郑州市"])
        )

        for url in [
            "https://mobile.pocketuni.net/applyNew/#/",
            "https://class.pocketuni.net/#/tribe",
            "https://pocketuni.net/",
            "https://h5.pocketuni.net:443/",
            "http://mobile.pocketuni.net/applyNew/#/",
            "https://evilpocketuni.net/steal",
            "https://other.pocketuni.net/",
            "https://class.pocketuni.net:444/",
            "https://user@class.pocketuni.net/",
            "javascript:alert(1)",
        ] {
            XCTAssertEqual(NishiPocket.isTrustedWebUrl(url), PocketLinks.isTrustedWebUrl(url), url)
        }
        // Android reference strictly rejects trailing dot
        XCTAssertFalse(NishiPocket.isTrustedWebUrl("https://class.pocketuni.net./"))

        for url in [
            "https://class.pocketuni.net/#/tribe",
            "https://mobile.pocketuni.net/applyNew/#/",
            "https://evil.com/?q=class.pocketuni.net",
            "http://class.pocketuni.net/#/tribe",
        ] {
            XCTAssertEqual(NishiPocket.classWebUrl(url, "tok en", "2040"), pocketClassWebUrl(url, token: "tok en", sid: "2040"), url)
        }

        let share = "https://h5.pocketuni.net/share/activityDetail?activityId=392549955928069&sid=204033791164416"
        let ext = #"{"redirect_url":"","relation_id":"392549955928069","redirect_type":"event"}"#
            .addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!
        let urlSafe = Data(#"{"url":"\#(share)"}"#.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        for link in [
            share,
            "https://h5.pocketuni.net/#/share/activityDetail?activityId=392549955928069&sid=1",
            "puapp://pocketuni.net/share?ExtPar=\(ext)",
            "puapp://pocketuni.net/share?param=\(urlSafe)",
            "nishi://pocket/activity/392549955928069",
            "nishi://pocket?activityId=392549955928069",
            "xyhui://activity/392549955928069/99",
            "xyhui://event/392549955928069",
            "https://h5.pocketuni.net/share/weibo?activityId=9",
        ] {
            XCTAssertEqual(NishiPocket.activityId(link), PocketLinks.activityId(link), link)
        }
        for text in ["【PU口袋校园】邀请你参加活动：\(share)，快来看看吧！", "普通聊天文字"] {
            XCTAssertEqual(NishiPocket.extractActivityId(text), PocketLinks.extractActivityId(text), text)
        }

        for raw in ["xyhui://user/9/1700000000/%E6%9D%8E%E5%9B%9B", "xyhui://activity/42/99", "xyhui://event/88/99", "https://mobile.pocketuni.net/a", "plain"] {
            let n = pocketParseQr(raw)
            let g = NishiPocket.parsePocketQr(raw)
            XCTAssertEqual(g.kind, n.kind)
            XCTAssertEqual(g.uid, n.uid)
            XCTAssertEqual(g.name, n.name)
            XCTAssertEqual(g.timestamp, n.timestamp)
            XCTAssertEqual(g.activityId, n.activityId)
            XCTAssertEqual(g.opensActivity, n.opensActivity)
            XCTAssertEqual(NishiPocket.qrFresh(g, 1_700_000_010, 30), pocketQrFresh(timestamp: n.timestamp, nowSeconds: 1_700_000_010, limitSeconds: 30))
        }

        let nRange = pocketMonthEpochRange(year: 2026, month: 3)
        let gRange = NishiPocket.monthEpochRange(2026, 3)
        XCTAssertEqual(gRange.startSec, nRange.0)
        XCTAssertEqual(gRange.endSec, nRange.1)

        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Shanghai")!
        let day = cal.date(from: DateComponents(year: 2026, month: 3, day: 2, hour: 12))!
        let gItems = [
            NishiPocket.PocketActivity(id: 1, name: "甲", address: "", startTime: "2026-03-02 09:00:00"),
            NishiPocket.PocketActivity(id: 2, name: "乙", address: "", startTime: "2026-03-03 09:00:00"),
            NishiPocket.PocketActivity(id: 3, name: "跨月", address: "", startTime: "2026-02-28 23:00:00"),
        ]
        let nItems = gItems.map(nativeActivity)
        XCTAssertEqual(Set(NishiPocket.markedDaysInMonth(gItems, 2026, 3)), pocketMarkedDays(in: nItems, year: 2026, month: 3))
        XCTAssertEqual(NishiPocket.activitiesOnDay(gItems, 2026, 3, 2).map(nativeActivity), pocketActivitiesOnDay(nItems, day: day))
    }

    func testEnvelopeAndProtocolParsersParity() throws {
        XCTAssertEqual(NishiPocket.checkPocketBody(#"{"code":0,"data":{}}"#), .ok)
        XCTAssertEqual(
            NishiPocket.checkPocketBody("<html>502</html>"),
            .failed(error: NishiPocket.PocketError(kind: .transient, message: "PU 口袋返回了无法识别的数据"))
        )
        XCTAssertEqual(
            NishiPocket.checkPocketBody(#"{"code":401,"message":"Please Login"}"#),
            .failed(error: NishiPocket.PocketError(kind: .auth, message: "登录已过期，请重新输入密码"))
        )

        let schoolsBody = #"{"code":0,"data":{"list":[{"id":11,"name":"郑州师范学院附属中学"},{"id":2401,"name":"郑州师范学院"}]}}"#
        let legacyBody = #"[{"name":"郑州师范学院","school":"88"}]"#
        let nSchools = pocketMergeSchoolCodes(try pocketParseSchoolList(schoolsBody), codes: pocketParseLegacySchoolCodes(legacyBody))
        let gSchools = NishiPocket.mergeSchoolCodes(NishiPocket.parseSchoolList(schoolsBody), NishiPocket.parseLegacySchoolCodes(legacyBody))
        XCTAssertEqual(gSchools.map { PocketSchool(id: $0.id, name: $0.name, code: $0.code) }, nSchools)
        XCTAssertEqual(NishiPocket.matchZhengzhouNormal(gSchools)?.id, pocketMatchSchool(nSchools)?.id)

        let actBody = #"{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-01 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1}}}"#
        let nPage = try pocketParseActivities(actBody)
        let gPage = NishiPocket.parseActivities(actBody)
        XCTAssertEqual(gPage.items.map(nativeActivity), nPage.items)
        XCTAssertEqual(NishiPocket.hasMoreItems(1, gPage.count, 1, 20), nPage.hasMore(loaded: 1, lastBatch: 1, limit: 20))

        let liveBody = #"{"code":0,"data":{"baseInfo":{"id":9,"name":"读书角","logo":"https://img.pocketuni.net//lzlg/cover.png","credit":2,"puAmount":3,"address":"图书馆211","startTime":"2024-04-01 19:30:00","endTime":"2024-04-07 21:00:00","description":"现场签到<img src='https://img.pocketuni.net/a.png'>","joinType":2,"signType":2,"signPlace":"图书馆门口","signRadius":100,"needSignOut":1,"contact":"时慧","contactPhone":"13800001111","signStartTime":"2024-04-01 18:30:00","allowCollege":[{"name":"文学院"}],"allowYear":["2023","2024"]},"newsInfo":{"title":"集合","content":"门口见"},"evaluateInfo":{"averageStar":4.5}}}"#
        let gDetail = try XCTUnwrap(NishiPocket.parseActivityDetail(liveBody, 0))
        XCTAssertEqual(nativeActivityDetail(gDetail), try pocketParseActivityDetail(liveBody, nowMillis: 0))
        XCTAssertEqual(NishiPocket.countdownText(2_000_000_000_000, 1_998_883_160_000), pocketCountdownText(endAtMillis: 2_000_000_000_000, nowMillis: 1_998_883_160_000))

        let noticesBody = #"{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(NishiPocket.parseNotices(noticesBody).items.map(nativeNotice), try pocketParseNotices(noticesBody).items)

        let membersBody = #"{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(NishiPocket.parseMembers(membersBody).items.map(nativeMember), try pocketParseMembers(membersBody).items)

        let signBody = #"{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":"0","isMidSign":1,"midSignList":[{"name":"中场","createdAt":"12:30"}],"multiSign":true,"multiSignOkCount":1,"multiSignCount":3}}"#
        XCTAssertEqual(nativeSignRecord(try XCTUnwrap(NishiPocket.parseSignRecord(signBody))), try pocketParseSignRecord(signBody))

        let tribesBody = #"{"code":0,"data":{"list":[{"id":2,"name":"读书会","typeName":"文体","college":"文学院","activeNum":"99"}],"pageInfo":{"count":1,"page":1,"total":1}}}"#
        XCTAssertEqual(NishiPocket.parseTribes(tribesBody).items.map(nativeTribe), try pocketParseTribes(tribesBody).items)

        let tribeInfo = #"{"code":0,"data":{"id":2,"name":"读书会","typeName":"文体","college":"文学院","intro":"<p>读书</p>","joinStatus":0}}"#
        let tribeJoin = #"{"code":0,"data":{"id":5}}"#
        XCTAssertEqual(nativeTribeDetail(try XCTUnwrap(NishiPocket.parseTribeDetail(tribeInfo, tribeJoin))), try pocketParseTribeDetail(infoBody: tribeInfo, joinBody: tribeJoin))

        let sysBody = #"{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":2}}}"#
        let schBody = #"{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}"#
        let nFeed = try pocketMergeMessages(system: sysBody, school: schBody)
        guard case .ok(let gFeed) = NishiPocket.mergeMessages(sysBody, schBody) else {
            return XCTFail("expected ok feed")
        }
        XCTAssertEqual(gFeed.items.map(nativeMessage), nFeed.items)
        XCTAssertEqual(gFeed.more, nFeed.more)

        let entriesBody = #"{"content":[{"name":"二课部落","code":"pu_organization"},{"name":"校园生活","code":"CampusLife"},{"name":"活动日历","code":"eventCalendar"}]}"#
        XCTAssertEqual(NishiPocket.parseEntries(entriesBody).map(\.name), pocketParseEntries(entriesBody).map(\.name))
    }

    func testCreditRecognitionParity() throws {
        for url in [
            "https://mobile.pocketuni.net/applyNew/#/",
            "https://mobile.pocketuni.net/applyNew/#/form?formId=101",
            "https://mobile.pocketuni.net/applyNew/#/myApplication",
            "https://mobile.pocketuni.net/applyNew/#/questionnaire",
            "https://mobile.pocketuni.net/activity/#/event",
        ] {
            XCTAssertEqual(NishiCredit.isCreditApplyWebUrl(url), PocketLinks.isCreditApplyWebUrl(url), url)
        }
        for t in [0, 1, 2, 3, 99] {
            XCTAssertEqual(NishiCredit.creditAuditorModuleCode(t), pocketCreditAuditorModuleCode(for: t))
        }
        for u in ["pu/2026/cert.jpg", "/pu/2026/cert.jpg", "https://img.pocketuni.net//pu/a.jpg", ""] {
            XCTAssertEqual(NishiCredit.normalizeCreditUrl(u), pocketNormalizeCreditUrl(u), u)
        }

        let info = #"{"code":0,"data":{"creditName":"素拓学分","laborCreditName":"劳动学分","laborName":"劳动实践","laborNameShort":"劳动","realname":"张三","username":"2024001"}}"#
        let mod = #"{"code":0,"data":{"list":[{"short":"labor","status":1},{"short":"young_marx","status":1}]}}"#
        let nOv = pocketParseCreditOverview(infoBody: info, moduleBody: mod)
        let gOv = NishiCredit.parseCreditOverview(info, mod)
        XCTAssertEqual(NishiCredit.creditTabs(gOv).map { PocketCreditModuleTab(code: $0.code, title: $0.title) }, nOv.tabs)
        for t in [0, 1, 2, 3] {
            XCTAssertEqual(NishiCredit.creditLabel(gOv, t), nOv.creditLabel(for: t))
        }

        let catsBody = """
        {"code":0,"data":{"list":[
          {"id":1,"name":"<b>技能培训类</b>","children":[
            {"id":11,"name":"空子分类","children":[],"formList":[]},
            {"id":12,"name":"组织任职","children":[],"formList":[{"id":101,"name":"团学履历","title":"学生干部任职"}]}
          ],"formList":[{"id":102,"name":"个人荣誉表彰","title":""}]},
          {"id":2,"name":"空大类","children":[],"formList":[]}
        ]}}
        """
        let nCats = try pocketParseCreditCategories(catsBody)
        let gCats = NishiCredit.parseCreditCategories(catsBody)
        XCTAssertEqual(gCats.map(nativeCreditCategory), nCats)
        XCTAssertEqual(
            NishiCredit.filterCreditCategories(gCats, "团学").map(nativeCreditCategory),
            nCats.compactMap { $0.filtered(by: "团学") }
        )

        let listBody = """
        {"code":0,"data":{
          "list":[{"id":5001,"formId":102,"name":"文明交通","categoryName":"技能培训类","formName":"个人荣誉表彰","puType":0,"createdAt":"2026-12-11 12:11:54","auditor":"张倩","credit":"5","isZyfw":0,"semName":"2026-2027学年第一学期"}],
          "pageInfo":{"page":1,"total":3,"count":25}
        }}
        """
        let nRecs = try pocketParseCreditRecords(listBody)
        let gRecs = NishiCredit.parseCreditRecords(listBody)
        XCTAssertEqual(gRecs.page, nRecs.page)
        XCTAssertEqual(gRecs.total, nRecs.total)
        XCTAssertEqual(gRecs.count, nRecs.count)
        XCTAssertEqual(gRecs.items.map(\.belongPath), nRecs.items.map(\.belongPath))

        let detailBody = """
        {"code":0,"data":{
          "id":5001,"formId":102,"status":0,"name":"文明交通",
          "categoryName":"技能培训类","formName":"个人荣誉表彰",
          "defaultSem":"实践或获奖时间","semName":"2026-2027学年第一学期",
          "formOpt":[
            {"id":1,"name":"等级","type":3,"value":"院级","credit":"5","attachInfo":[]},
            {"id":2,"name":"日期","type":6,"value":"","timeRange":1796918400,"attachInfo":[]},
            {"id":3,"name":"证明","type":4,"value":"","attachInfo":[{"id":77,"name":"cert.jpg","path":"pu/2026/cert.jpg"}]}
          ],
          "auditInfo":[
            {"name":"","statusName":"空"},
            {"name":"张倩","statusName":"待审核","auditStep":"初审","AuditorTime":"2026-12-11 12:20:00","reason":""}
          ]
        }}
        """
        let nDet = try pocketParseCreditRecordDetail(detailBody)
        let gDet = try XCTUnwrap(NishiCredit.parseCreditRecordDetail(detailBody))
        XCTAssertEqual(nativeStatus(gDet.status), nDet.status)
        XCTAssertEqual(gDet.allowsEditAndDelete, nDet.allowsEditAndDelete)
        XCTAssertEqual(gDet.belongPath, nDet.belongPath)
        XCTAssertEqual(gDet.semesterLabel, nDet.semesterLabel)
        XCTAssertEqual(gDet.semesterValue, nDet.semesterValue)
        XCTAssertEqual(gDet.fields.map(\.valueText), nDet.fields.map(\.valueText))
        XCTAssertEqual(gDet.fields[2].attachments.map(\.url), nDet.fields[2].attachments.map(\.url))
        XCTAssertEqual(gDet.fields[2].attachments.map(\.isImage), nDet.fields[2].attachments.map(\.isImage))
        XCTAssertEqual(gDet.auditSteps.map(\.auditorName), nDet.auditSteps.map(\.auditorName))
        XCTAssertEqual(gDet.auditSteps.map(\.time), nDet.auditSteps.map(\.time))
    }
}
