import XCTest
@testable import NishiCore

final class NishiXuexitongParityTests: XCTestCase {
    private let fixedNow: Int64 = 1_792_741_500_000 // 2026-10-23 15:45:00 +08:00
    private let shanghaiZone = TimeZone(identifier: "Asia/Shanghai")!

    private func isoDate(_ date: Date?) -> String? {
        guard let date else { return nil }
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.timeZone = shanghaiZone
        df.dateFormat = "yyyy-MM-dd"
        return df.string(from: date)
    }

    private func toNative(_ category: NishiXuexitong.NoticeCategory) -> NoticeCategory {
        switch category {
        case .homework: return .homework
        case .signin: return .signin
        case .announcement: return .announcement
        case .other: return .other
        }
    }

    private func toGen(_ category: NoticeCategory) -> NishiXuexitong.NoticeCategory {
        switch category {
        case .homework: return .homework
        case .signin: return .signin
        case .announcement: return .announcement
        case .other: return .other
        }
    }

    private func toNative(_ kind: NishiXuexitong.TaskKind) -> TaskKind {
        switch kind {
        case .homework: return .homework
        case .exam: return .exam
        }
    }

    private func toNative(_ status: NishiXuexitong.TaskStatus) -> TaskStatus {
        switch status {
        case .urgent: return .urgent
        case .open: return .open
        case .closed: return .closed
        case .undated: return .undated
        }
    }

    private func toNative(_ state: NishiXuexitong.SubmitState) -> SubmitState {
        switch state {
        case .unknown: return .unknown
        case .notSubmitted: return .notSubmitted
        }
    }

    private func toNative(_ kind: NishiXuexitong.ChangeKind) -> ChangeKind {
        switch kind {
        case .move: return .move
        case .swap: return .swap
        case .cancel: return .cancel
        case .syncHint: return .syncHint
        }
    }

    private func toGen(_ n: XuexitongNotice) -> NishiXuexitong.XuexitongNotice {
        NishiXuexitong.XuexitongNotice(
            id: n.id,
            title: n.title,
            content: n.content,
            sender: n.sender,
            timeText: n.timeText,
            timeMillis: n.timeMillis,
            serverUnread: n.serverUnread,
            category: toGen(n.category),
            deadline: n.deadline,
            attachmentName: n.attachmentName,
            attachmentUrl: n.attachmentUrl,
            attachmentKind: n.attachmentKind,
            attachmentSize: n.attachmentSize
        )
    }

    private func toNative(_ n: NishiXuexitong.XuexitongNotice) -> XuexitongNotice {
        XuexitongNotice(
            id: n.id,
            title: n.title,
            content: n.content,
            sender: n.sender,
            timeText: n.timeText,
            timeMillis: n.timeMillis,
            serverUnread: n.serverUnread,
            category: toNative(n.category),
            deadline: n.deadline,
            attachmentName: n.attachmentName,
            attachmentUrl: n.attachmentUrl,
            attachmentKind: n.attachmentKind,
            attachmentSize: n.attachmentSize
        )
    }

    private func syntheticCorpus() -> [XuexitongNotice] {
        func mk(
            _ id: String,
            _ title: String,
            _ content: String,
            sender: String = "学习通知",
            timeText: String,
            deadline: String? = nil,
            attachmentName: String = "",
            attachmentUrl: String = "",
            attachmentKind: String = ""
        ) -> XuexitongNotice {
            XuexitongNotice(
                id: id,
                title: title,
                content: content,
                sender: sender,
                timeText: timeText,
                timeMillis: NishiXuexitong.parseTime(timeText, fixedNow),
                serverUnread: true,
                category: NoticeFormat.classify(title: title, content: content),
                deadline: deadline,
                attachmentName: attachmentName,
                attachmentUrl: attachmentUrl,
                attachmentKind: attachmentKind
            )
        }

        return [
            mk("SYN-HW-001", "作业:《数据库原理》第一章作业",
               "课程名称：数据库原理\n作业名称：第一章作业\n开始时间：2026-10-21 12:08\n结束时间：2026-10-25 23:00",
               timeText: "2026-10-21 12:08:00", deadline: "2026-10-25 23:00",
               attachmentName: "第一章作业", attachmentUrl: "https://example.com/work?taskrefId=1001", attachmentKind: "work"),
            mk("SYN-HW-002", "作业:《数据库原理》第二章作业",
               "课程名称：数据库原理\n作业名称：第二章作业\n开始时间：2026-10-21 12:11\n结束时间：2026-11-01 23:00",
               timeText: "2026-10-21 12:11:00", deadline: "2026-11-01 23:00",
               attachmentName: "第二章作业", attachmentUrl: "https://example.com/work?taskrefId=1002", attachmentKind: "work"),
            mk("SYN-HW-003", "作业:《软件工程》上机实验作业2",
               "课程名称：软件工程\n作业名称：上机实验作业2\n开始时间：2026-10-23 09:37\n结束时间：2026-10-28 23:55",
               timeText: "2026-10-23 09:37:00", deadline: "2026-10-28 23:55",
               attachmentName: "上机实验作业2", attachmentUrl: "https://example.com/work?taskrefId=1003", attachmentKind: "work"),
            mk("SYN-HW-004", "作业:《软件工程》第五章作业",
               "课程名称：软件工程\n作业名称：第五章作业\n开始时间：2026-10-23 10:48\n结束时间：2026-10-30 11:48",
               timeText: "2026-10-23 10:48:00", deadline: "2026-10-30 11:48",
               attachmentName: "第五章作业", attachmentUrl: "https://example.com/work?taskrefId=1004", attachmentKind: "work"),
            mk("SYN-REM-001", "作业结束提醒",
               "课程名称：数据库原理\n作业名称：第一章作业\n你的作业还有48个小时就要结束，请尽快作答",
               timeText: "2026-10-23 15:00:00",
               attachmentName: "第一章作业", attachmentUrl: "https://example.com/work?taskrefId=1001", attachmentKind: "work"),
            mk("SYN-EX-001", "考试通知",
               "课程名称：安全与急救\n考试名称：安全与急救\n考试时间：09-08 00:00 至 2027-01-04 23:59\n考试时长：60分钟\n考试形式：自主考试",
               timeText: "2026-09-07 17:28:00",
               attachmentName: "安全与急救", attachmentUrl: "https://example.com/exam?taskrefId=2001", attachmentKind: "exam"),
            mk("SYN-EX-002", "考试通知",
               "课程名称：实验室安全\n考试名称：实验室安全\n考试时间：09-08 00:00 至 2027-01-04 23:59\n考试时长：60分钟\n考试形式：自主考试",
               timeText: "2026-09-07 17:27:00",
               attachmentName: "实验室安全", attachmentUrl: "https://example.com/exam?taskrefId=2002", attachmentKind: "exam"),
            mk("SYN-CH-001", "《数据库原理》调课通知",
               "因明天下午（周三，9月23日）有会议，明天下午678节的《数据库原理》课程调整到明天上午345节，地点在示例楼A101，请相互通知。",
               sender: "教师甲", timeText: "2026-09-22 21:08:00"),
            mk("SYN-CH-002", "《软件工程》调课通知",
               "下周三10月21日上午的课程调整到本周六10月17日上午3.4.5节，地点示例楼B203，请相互通知。",
               sender: "教师乙", timeText: "2026-10-15 16:25:00"),
            mk("SYN-CH-003", "本周《数据库原理》调课通知",
               "因要参加会议，本周三的数据库原理课程和周五的操作系统课程互调，调整后周三下午上《操作系统》，周五上午345节上《数据库原理》，请相互转告。",
               sender: "教师甲", timeText: "2026-10-13 06:43:00"),
            mk("SYN-CH-004", "《软件工程》课程紧急调整通知",
               "按原通知今天的课程4.5节上课，因会议时长较长，本次课程停课，上课时间另行通知，请相互转告。",
               sender: "教师乙", timeText: "2026-09-09 09:31:00"),
            mk("SYN-CH-005", "关于第二周形势与政策课调整的通知",
               "因老师被学校外派参加9月13-18日的培训，第二周课程不能按时上课。老师已经在教务系统上调课，您可以更新课表后查看最新上课时间、地点。",
               sender: "教师丙", timeText: "2026-09-11 11:10:00"),
            mk("SYN-ANN-001", "关于同学们请假流程的提醒",
               "请假请提前联系辅导员并在教务系统提交申请。",
               sender: "教务通知", timeText: "2026-09-10 10:00:00"),
        ]
    }

    func testNoticeFormatParityAndAndroidCanonicalHelpers() {
        XCTAssertEqual(NishiXuexitong.categoryLabel(.homework), NoticeCategory.homework.label)
        XCTAssertEqual(NishiXuexitong.categoryLabel(.signin), NoticeCategory.signin.label)
        XCTAssertEqual(NishiXuexitong.categoryLabel(.announcement), NoticeCategory.announcement.label)
        XCTAssertEqual(NishiXuexitong.categoryLabel(.other), NoticeCategory.other.label)
        XCTAssertEqual(NishiXuexitong.taskKindLabel(.homework), TaskKind.homework.label)
        XCTAssertEqual(NishiXuexitong.taskKindLabel(.exam), TaskKind.exam.label)

        for raw in [
            "", "  ",
            "<p>课程名称：软件工程</p><p>作业名称：第三章<br>请于本周五前提交</p>",
            "课程名称：软件工程\r作业名称：第四章作业",
            "<div>a&nbsp;b &lt;c&gt; &amp; &#65;<script>alert(1)</script></div>",
        ] {
            XCTAssertEqual(NishiXuexitong.stripHtmlNotice(raw), NoticeFormat.stripHtml(raw), raw)
        }

        for (title, content) in [
            ("作业:《软件工程》第三章", "结束时间：2026-11-01 23:00"),
            ("签到通知", "请打开学习通完成手势签到"),
            ("《软件工程》调课通知", "下周三的课程调整到本周六"),
            ("课程教学使用的 OpenGauss 安装方法", "详见附件"),
            ("普通消息", "请同学们互相转告"),
        ] {
            XCTAssertEqual(
                toNative(NishiXuexitong.classify(title, content)),
                NoticeFormat.classify(title: title, content: content),
                title
            )
            XCTAssertEqual(
                NishiXuexitong.extractDeadline(title, content),
                NoticeFormat.extractDeadline(title: title, content: content),
                title
            )
        }

        let refMillis: Int64 = NishiXuexitong.parseTime("2026-10-22 20:00:00", 0)
        let refDate = Date(timeIntervalSince1970: Double(refMillis) / 1000.0)
        for raw in [
            "", "2026-10-22 17:15:24", "2026-10-22 17:15", "2026/10/22 17:15:24",
            "2026/10/22 17:15", "10-21 12:12", "10/21 12:12", "10月21日 12:12", "12-25 10:00",
        ] {
            XCTAssertEqual(
                NishiXuexitong.parseTime(raw, refMillis),
                NoticeFormat.parseTime(raw, now: refDate),
                raw
            )
        }
        // Android reference rule: date-only strings fail LocalDateTime.parse and return 0.
        XCTAssertEqual(NishiXuexitong.parseTime("2026-10-22", refMillis), 0)
        XCTAssertEqual(NishiXuexitong.parseTime("10-21", refMillis), 0)

        for ts in [
            0, fixedNow + 3_600_000, fixedNow - 30_000, fixedNow - 600_000,
            fixedNow - 7_200_000, fixedNow - 90_000_000, fixedNow - 259_200_000, fixedNow - 864_000_000,
        ] {
            XCTAssertEqual(
                NishiXuexitong.relativeTime(ts, fixedNow),
                NoticeFormat.relativeTime(ts, nowMillis: fixedNow),
                "ts=\(ts)"
            )
        }

        for title in ["", "【作业】第一章", "作业:《数据库原理》第一章作业", "作业："] {
            XCTAssertEqual(
                NishiXuexitong.cleanTitle(title, .homework),
                NoticeFormat.cleanTitle(title, category: .homework),
                title
            )
        }

        // Android-canonical helpers not present in legacy iOS NoticeFormat.
        XCTAssertEqual(NishiXuexitong.fetchAge(0, fixedNow), "尚未抓取")
        XCTAssertEqual(NishiXuexitong.fetchAge(fixedNow - 300_000, fixedNow), "5分钟前抓取")
        XCTAssertEqual(NishiXuexitong.senderLabel("学习通知"), "")
        XCTAssertEqual(NishiXuexitong.senderLabel("李明"), "李明老师")
        XCTAssertEqual(NishiXuexitong.shortPlace("明科楼713（软件室2）"), "明科楼713")
        XCTAssertEqual(NishiXuexitong.shortCourse("WEB应用开发技术（2026春）"), "WEB应用开发技术")
        XCTAssertEqual(
            NishiXuexitong.cleanContent(
                "课程名称：数据库原理\n作业名称：第一章作业\n开始时间：2026-10-21 12:08\n结束时间：2026-10-25 23:00",
                "作业:《数据库原理》第一章作业",
                "第一章作业"
            ),
            "2026-10-21 12:08 → 2026-10-25 23:00"
        )
        XCTAssertEqual(
            NishiXuexitong.matchCourseName("软件工程实验", "请提交", ["软件工程（卓越班）", "数据库"]),
            "软件工程"
        )
    }

    func testMergeTasksAndChangesParityAgainstNative() {
        let corpus = syntheticCorpus()
        let genCorpus = corpus.map(toGen)

        let nativeTasks = NoticeExtract.buildTasks(notices: corpus, nowMillis: fixedNow)
        let genTasks = NishiXuexitong.buildTasks(genCorpus, fixedNow)
        XCTAssertEqual(genTasks.count, 6)
        XCTAssertEqual(genTasks.count, nativeTasks.count)
        for (g, n) in zip(genTasks, nativeTasks) {
            XCTAssertEqual(g.key, n.key)
            XCTAssertEqual(toNative(g.kind), n.kind)
            XCTAssertEqual(g.courseName, n.courseName)
            XCTAssertEqual(g.title, n.title)
            XCTAssertEqual(g.deadlineMillis, n.deadlineMillis)
            XCTAssertEqual(g.deadlineEstimated, n.deadlineEstimated)
            XCTAssertEqual(toNative(g.status), n.status)
            XCTAssertEqual(toNative(g.submitState), n.submitState)
            XCTAssertEqual(g.reminderCount, n.reminderCount)
            XCTAssertEqual(toNative(g.latest), n.latest)
            XCTAssertEqual(g.longWindow, n.longWindow)
        }

        let nowDate = Date(timeIntervalSince1970: Double(fixedNow) / 1000.0)
        let nativeChanges = NoticeExtract.buildChanges(notices: corpus, now: nowDate)
        let genChanges = NishiXuexitong.buildChanges(genCorpus, fixedNow)
        XCTAssertEqual(genChanges.count, 5)
        XCTAssertEqual(genChanges.count, nativeChanges.count)
        for (g, n) in zip(genChanges, nativeChanges) {
            XCTAssertEqual(g.noticeId, n.noticeId)
            XCTAssertEqual(g.courseName, n.courseName)
            XCTAssertEqual(toNative(g.kind), n.kind)
            XCTAssertEqual(g.toDate, isoDate(n.toDate))
            XCTAssertEqual(g.toStartPeriod, n.toStartPeriod)
            XCTAssertEqual(g.toEndPeriod, n.toEndPeriod)
            XCTAssertEqual(g.fromStartPeriod, n.fromStartPeriod)
            XCTAssertEqual(g.fromEndPeriod, n.fromEndPeriod)
            XCTAssertEqual(g.place, n.place)
            XCTAssertEqual(g.excerpt, n.excerpt)
            XCTAssertEqual(g.applicable, n.applicable)
            XCTAssertEqual(toNative(g.notice), n.notice)
        }

        // Android reference rule settles period 13 (iOS legacy had a special case for 13).
        let p13 = NishiXuexitong.XuexitongNotice(
            id: "CH-13",
            title: "《编译原理》调课通知",
            content: "原课程调整到明天13节",
            timeMillis: fixedNow,
            category: .announcement
        )
        let p13Change = NishiXuexitong.buildChanges([p13], fixedNow).first
        XCTAssertEqual(p13Change?.toStartPeriod, 1)
        XCTAssertEqual(p13Change?.toEndPeriod, 3)

        // Merge parity against NoticeMerge.merge (plus Android archived set).
        let a = XuexitongNotice(id: "a", title: "a", timeMillis: 100, serverUnread: false)
        let b = XuexitongNotice(id: "b", title: "b", timeMillis: 200, serverUnread: true)
        let c = XuexitongNotice(id: "c", title: "c", timeMillis: 400, serverUnread: true)
        let nativeMerge = NoticeMerge.merge(
            fetched: [c, b, a],
            old: [b, a],
            locallyRead: ["b"],
            firstBaseline: false,
            limit: 200
        )
        let genMerge = NishiXuexitong.mergeNotices(
            [toGen(c), toGen(b), toGen(a)],
            [toGen(b), toGen(a)],
            ["b"],
            false,
            200,
            []
        )
        XCTAssertEqual(genMerge.notices.map(toNative), nativeMerge.notices)
        XCTAssertEqual(genMerge.newUnread.map(toNative), nativeMerge.newUnread)
        XCTAssertEqual(genMerge.unreadCount, nativeMerge.unreadCount)

        let archivedMerge = NishiXuexitong.mergeNotices([toGen(c)], [], [], false, 200, ["c"])
        XCTAssertTrue(archivedMerge.newUnread.isEmpty)
        XCTAssertEqual(archivedMerge.unreadCount, 0)
    }
}
