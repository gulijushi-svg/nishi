package com.fengkao.timetable.parity

import com.fengkao.timetable.data.xuexitong.ChangeKind as NativeChangeKind
import com.fengkao.timetable.data.xuexitong.NoticeCategory as NativeCategory
import com.fengkao.timetable.data.xuexitong.NoticeExtract as NativeExtract
import com.fengkao.timetable.data.xuexitong.NoticeFormat as NativeFormat
import com.fengkao.timetable.data.xuexitong.NoticeMergeResult as NativeMergeResult
import com.fengkao.timetable.data.xuexitong.ScheduleChange as NativeScheduleChange
import com.fengkao.timetable.data.xuexitong.SubmitState as NativeSubmitState
import com.fengkao.timetable.data.xuexitong.TaskItem as NativeTaskItem
import com.fengkao.timetable.data.xuexitong.TaskKind as NativeTaskKind
import com.fengkao.timetable.data.xuexitong.TaskStatus as NativeTaskStatus
import com.fengkao.timetable.data.xuexitong.XuexitongNotice as NativeNotice
import com.fengkao.timetable.data.xuexitong.mergeNotices as nativeMergeNotices
import com.fengkao.timetable.generated.xuexitong.ChangeKind as GenChangeKind
import com.fengkao.timetable.generated.xuexitong.NoticeCategory as GenCategory
import com.fengkao.timetable.generated.xuexitong.NoticeMergeResult as GenMergeResult
import com.fengkao.timetable.generated.xuexitong.ScheduleChange as GenScheduleChange
import com.fengkao.timetable.generated.xuexitong.SubmitState as GenSubmitState
import com.fengkao.timetable.generated.xuexitong.TaskItem as GenTaskItem
import com.fengkao.timetable.generated.xuexitong.TaskKind as GenTaskKind
import com.fengkao.timetable.generated.xuexitong.TaskStatus as GenTaskStatus
import com.fengkao.timetable.generated.xuexitong.XuexitongNotice as GenNotice
import com.fengkao.timetable.generated.xuexitong.buildChanges as genBuildChanges
import com.fengkao.timetable.generated.xuexitong.buildTasks as genBuildTasks
import com.fengkao.timetable.generated.xuexitong.categoryLabel as genCategoryLabel
import com.fengkao.timetable.generated.xuexitong.classify as genClassify
import com.fengkao.timetable.generated.xuexitong.cleanContent as genCleanContent
import com.fengkao.timetable.generated.xuexitong.cleanTitle as genCleanTitle
import com.fengkao.timetable.generated.xuexitong.extractDeadline as genExtractDeadline
import com.fengkao.timetable.generated.xuexitong.fetchAge as genFetchAge
import com.fengkao.timetable.generated.xuexitong.matchCourseName as genMatchCourseName
import com.fengkao.timetable.generated.xuexitong.mergeNotices as genMergeNotices
import com.fengkao.timetable.generated.xuexitong.parseTime as genParseTime
import com.fengkao.timetable.generated.xuexitong.relativeTime as genRelativeTime
import com.fengkao.timetable.generated.xuexitong.senderLabel as genSenderLabel
import com.fengkao.timetable.generated.xuexitong.shortCourse as genShortCourse
import com.fengkao.timetable.generated.xuexitong.shortPlace as genShortPlace
import com.fengkao.timetable.generated.xuexitong.statusOf as genStatusOf
import com.fengkao.timetable.generated.xuexitong.stripHtmlNotice as genStripHtml
import com.fengkao.timetable.generated.xuexitong.taskKindLabel as genTaskKindLabel
import kotlinx.serialization.json.Json
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class NishiXuexitongParityTest {

    private val zone: ZoneId = ZoneId.of("Asia/Shanghai")
    private val fixedNow: Long = ZonedDateTime.parse("2026-10-23T15:45:00+08:00[Asia/Shanghai]")
        .toInstant().toEpochMilli()

    private fun GenCategory.toNative(): NativeCategory = when (this) {
        GenCategory.Homework -> NativeCategory.HOMEWORK
        GenCategory.Signin -> NativeCategory.SIGNIN
        GenCategory.Announcement -> NativeCategory.ANNOUNCEMENT
        GenCategory.Other -> NativeCategory.OTHER
    }

    private fun NativeCategory.toGen(): GenCategory = when (this) {
        NativeCategory.HOMEWORK -> GenCategory.Homework
        NativeCategory.SIGNIN -> GenCategory.Signin
        NativeCategory.ANNOUNCEMENT -> GenCategory.Announcement
        NativeCategory.OTHER -> GenCategory.Other
    }

    private fun GenTaskKind.toNative(): NativeTaskKind = when (this) {
        GenTaskKind.Homework -> NativeTaskKind.HOMEWORK
        GenTaskKind.Exam -> NativeTaskKind.EXAM
    }

    private fun GenTaskStatus.toNative(): NativeTaskStatus = when (this) {
        GenTaskStatus.Urgent -> NativeTaskStatus.URGENT
        GenTaskStatus.Open -> NativeTaskStatus.OPEN
        GenTaskStatus.Closed -> NativeTaskStatus.CLOSED
        GenTaskStatus.Undated -> NativeTaskStatus.UNDATED
    }

    private fun GenSubmitState.toNative(): NativeSubmitState = when (this) {
        GenSubmitState.Unknown -> NativeSubmitState.UNKNOWN
        GenSubmitState.NotSubmitted -> NativeSubmitState.NOT_SUBMITTED
    }

    private fun GenChangeKind.toNative(): NativeChangeKind = when (this) {
        GenChangeKind.Move -> NativeChangeKind.MOVE
        GenChangeKind.Swap -> NativeChangeKind.SWAP
        GenChangeKind.Cancel -> NativeChangeKind.CANCEL
        GenChangeKind.SyncHint -> NativeChangeKind.SYNC_HINT
    }

    private fun NativeNotice.toGen() = GenNotice(
        id = id,
        title = title,
        content = content,
        sender = sender,
        timeText = timeText,
        timeMillis = timeMillis,
        serverUnread = serverUnread,
        category = category.toGen(),
        deadline = deadline,
        attachmentName = attachmentName,
        attachmentUrl = attachmentUrl,
        attachmentKind = attachmentKind,
        attachmentSize = attachmentSize,
    )

    private fun GenNotice.toNative() = NativeNotice(
        id = id,
        title = title,
        content = content,
        sender = sender,
        timeText = timeText,
        timeMillis = timeMillis,
        serverUnread = serverUnread,
        category = category.toNative(),
        deadline = deadline,
        attachmentName = attachmentName,
        attachmentUrl = attachmentUrl,
        attachmentKind = attachmentKind,
        attachmentSize = attachmentSize,
    )

    private fun GenTaskItem.toNative() = NativeTaskItem(
        key = key,
        kind = kind.toNative(),
        courseName = courseName,
        title = title,
        deadlineMillis = deadlineMillis,
        deadlineEstimated = deadlineEstimated,
        status = status.toNative(),
        submitState = submitState.toNative(),
        reminderCount = reminderCount,
        latest = latest.toNative(),
        longWindow = longWindow,
    )

    private fun GenScheduleChange.toNative() = NativeScheduleChange(
        noticeId = noticeId,
        courseName = courseName,
        kind = kind.toNative(),
        toDate = toDate?.let { LocalDate.parse(it) },
        toStartPeriod = toStartPeriod,
        toEndPeriod = toEndPeriod,
        fromStartPeriod = fromStartPeriod,
        fromEndPeriod = fromEndPeriod,
        place = place,
        excerpt = excerpt,
        notice = notice.toNative(),
    )

    private fun GenMergeResult.toNative() = NativeMergeResult(
        notices = notices.map { it.toNative() },
        newUnread = newUnread.map { it.toNative() },
        unreadCount = unreadCount,
    )

    private fun loadFixtureNotices(): List<NativeNotice> {
        val text = checkNotNull(javaClass.classLoader?.getResourceAsStream("xuexitong-notices.json")) {
            "Missing test resource xuexitong-notices.json"
        }.bufferedReader().readText()
        val array = JSONArray(text)
        return (0 until array.length()).map { index ->
            val o = array.getJSONObject(index)
            val title = o.optString("title")
            val content = o.optString("content")
            val timeText = o.optString("timeText")
            NativeNotice(
                id = o.optString("id"),
                title = title,
                content = content,
                sender = o.optString("sender"),
                timeText = timeText,
                timeMillis = runCatching {
                    ZonedDateTime.parse(
                        timeText.replace(' ', 'T') + "+08:00[Asia/Shanghai]"
                    ).toInstant().toEpochMilli()
                }.getOrDefault(0L),
                category = NativeFormat.classify(title, content),
                deadline = o.optString("deadline").takeIf { it.isNotEmpty() },
                attachmentKind = o.optString("attachmentKind"),
                attachmentName = o.optString("attachmentName"),
                attachmentUrl = o.optString("attachmentUrl"),
            )
        }
    }

    @Test
    fun `labels, stripHtml, classify and extractDeadline match native`() {
        for (cat in GenCategory.values()) {
            assertEquals(cat.toNative().label, genCategoryLabel(cat))
        }
        for (kind in GenTaskKind.values()) {
            assertEquals(kind.toNative().label, genTaskKindLabel(kind))
        }

        val htmlSamples = listOf(
            "",
            "   \t\n ",
            "<p>课程名称：软件工程</p><p>作业名称：第三章<br>请于本周五前提交</p>",
            "课程名称：软件工程\r作业名称：第四章作业",
            "<div>a&nbsp;b &lt;c&gt; &quot;q&quot; &#39;s&#39; &apos;t&apos; &amp; &#65;</div>",
            "<script>alert(1)</script><style>body{}</style><p>正文</p>\n\n\n\n<p>末尾</p>",
        )
        for (raw in htmlSamples) {
            assertEquals(raw, NativeFormat.stripHtml(raw), genStripHtml(raw))
        }

        val classifyCases = listOf(
            "作业:《软件工程》第三章" to "结束时间：2026-11-01 23:00",
            "签到通知" to "请打开学习通完成手势签到",
            "《软件工程》调课通知" to "下周三的课程调整到本周六",
            "课程教学使用的 OpenGauss 安装方法" to "详见附件，请同学们按建议方法安装",
            "普通消息" to "请同学们互相转告",
            "签到与作业" to "签到优先于作业",
        )
        for ((title, content) in classifyCases) {
            assertEquals(
                "$title|$content",
                NativeFormat.classify(title, content),
                genClassify(title, content).toNative(),
            )
        }

        val deadlineCases = listOf(
            "作业通知" to "截止：本周五 23:59",
            "作业通知" to "请于本周五前提交第三章报告",
            "作业" to "结束时间：2026-11-01 23:00",
            "通知" to "请于10月28日 23:55前完成",
            "提醒" to "明天周三 18:00 交",
            "提醒" to "11月2日交实验报告",
            "普通通知" to "请同学们互相转告",
            "空截止" to "截止时间： ：，。",
        )
        for ((title, content) in deadlineCases) {
            assertEquals(
                "$title|$content",
                NativeFormat.extractDeadline(title, content),
                genExtractDeadline(title, content),
            )
        }
    }

    @Test
    fun `parseTime, relativeTime and fetchAge match native`() {
        val nowZoned = ZonedDateTime.of(2026, 10, 22, 20, 0, 0, 0, zone)
        val nowMillis = nowZoned.toInstant().toEpochMilli()
        val timeInputs = listOf(
            "",
            "   ",
            "2026-10-22 17:15:24",
            "2026-10-22 17:15",
            "2026/10/22 17:15:24",
            "2026/10/22 17:15",
            "2026-10-22",
            "2026/10/22",
            "10-21 12:12",
            "10/21 12:12",
            "10月21日 12:12",
            "5月3日 08:05",
            "12-25 10:00",
            "10-21",
            "10/21",
            "10月21日",
            "2026-12-31 29:30",
            "not-a-time",
        )
        for (raw in timeInputs) {
            assertEquals(
                raw,
                NativeFormat.parseTime(raw, nowZoned),
                genParseTime(raw, nowMillis),
            )
        }

        val offsets = listOf(
            0L,
            fixedNow + 3_600_000L,
            fixedNow - 30_000L,
            fixedNow - 10 * 60_000L,
            fixedNow - 2 * 3_600_000L,
            fixedNow - 25 * 3_600_000L,
            fixedNow - 3 * 86_400_000L,
            fixedNow - 10 * 86_400_000L,
        )
        for (ts in offsets) {
            assertEquals("rel:$ts", NativeFormat.relativeTime(ts, fixedNow), genRelativeTime(ts, fixedNow))
            assertEquals("age:$ts", NativeFormat.fetchAge(ts, fixedNow), genFetchAge(ts, fixedNow))
        }
    }

    @Test
    fun `title, sender, place, course, content cleaning and course matching match native`() {
        val titles = listOf(
            "", "   ", "【作业】第一章", "[考试]: 期末测验", "作业:《数据库原理》第一章作业",
            "通知：明天放假", "作业：", "标题\n作业：不要删第二行", "【作业】\n作业：多层前缀",
        )
        for (t in titles) {
            assertEquals(
                t,
                NativeFormat.cleanTitle(t, NativeCategory.HOMEWORK),
                genCleanTitle(t, GenCategory.Homework),
            )
        }

        val senders = listOf(
            "", " ", "学习通知", "系统通知", "超星", "学习通", "通知中心", "教务通知",
            "张老师", "王助教", "李管理员", "李明", "欧阳司马复姓", "超过六个字的课程名称", "2026001", "张1",
        )
        for (s in senders) {
            assertEquals(s, NativeFormat.senderLabel(s), genSenderLabel(s))
        }

        val places = listOf(
            "", " ", "明科楼713（软件室2）", "明科楼713(B)", "主楼【一楼】", "主楼[2]",
            "（全括号）", "A(B)", "明科楼·（室）", "···(室)", "纯地点",
        )
        for (p in places) {
            assertEquals(p, NativeFormat.shortPlace(p), genShortPlace(p))
        }

        val courses = listOf(
            "", " ", "WEB应用开发技术（2026春）", "高等数学 - 2026春", "线性代数—2025秋",
            "数据库原理·-2026", "软件工程",
        )
        for (c in courses) {
            assertEquals(c, NativeFormat.shortCourse(c), genShortCourse(c))
        }

        val fixtures = loadFixtureNotices()
        for (n in fixtures) {
            assertEquals(
                n.id,
                NativeFormat.cleanContent(n.content, n.title, n.attachmentName),
                genCleanContent(n.content, n.title, n.attachmentName),
            )
        }
        assertEquals(
            NativeFormat.cleanContent("课程名称：A\n开始时间：2026-10-01\n\n\n\n正文", "标题", ""),
            genCleanContent("课程名称：A\n开始时间：2026-10-01\n\n\n\n正文", "标题", ""),
        )
        assertEquals(
            NativeFormat.cleanContent("作业名称：保留作业\n结束时间：2026-10-02", "其他标题", "其他附件"),
            genCleanContent("作业名称：保留作业\n结束时间：2026-10-02", "其他标题", "其他附件"),
        )

        val courseList = listOf("软件工程（卓越班）", "WEB应用开发", "计算机网络", "高数")
        val matchCases = listOf(
            "作业:《WEB应用开发》第四讲" to "课程名称：WEB应用开发",
            "软件工程实验" to "请按时提交",
            "普通通知" to "无关正文",
        )
        for ((title, content) in matchCases) {
            assertEquals(
                title,
                NativeFormat.matchCourseName(title, content, courseList),
                genMatchCourseName(title, content, courseList),
            )
        }
    }

    @Test
    fun `mergeNotices matches native across baseline, dedup, locallyRead, archived and limit`() {
        fun mk(id: String, time: Long, unread: Boolean = true) =
            NativeNotice(id = id, title = id, timeMillis = time, serverUnread = unread)

        val fetched = listOf(mk("c", 400), mk("b", 200), mk("a", 100, unread = false), mk("d", 200))
        val old = listOf(mk("b", 200), mk("a", 100, unread = false), mk("old", 50))
        val cases = listOf(
            Triple(emptySet<String>(), true, emptySet<String>()),
            Triple(emptySet<String>(), false, emptySet<String>()),
            Triple(setOf("b", "c"), false, emptySet<String>()),
            Triple(setOf("b"), false, setOf("c", "old")),
        )
        for ((read, baseline, archived) in cases) {
            for (limit in listOf(2, 200)) {
                val expected = nativeMergeNotices(fetched, old, read, baseline, limit, archived)
                val actual = genMergeNotices(
                    fetched.map { it.toGen() },
                    old.map { it.toGen() },
                    read,
                    baseline,
                    limit,
                    archived,
                ).toNative()
                assertEquals("read=$read base=$baseline arch=$archived lim=$limit", expected, actual)
            }
        }
    }

    @Test
    fun `buildTasks and buildChanges match native on 13-notice synthetic corpus and edge cases`() {
        val corpus = loadFixtureNotices()
        val genCorpus = corpus.map { it.toGen() }

        val nativeTasks = NativeExtract.buildTasks(corpus, fixedNow)
        val genTasks = genBuildTasks(genCorpus, fixedNow)
        assertEquals(6, genTasks.size)
        assertEquals(nativeTasks, genTasks.map { it.toNative() })

        val nowZoned = ZonedDateTime.ofInstant(Instant.ofEpochMilli(fixedNow), zone)
        val nativeChanges = NativeExtract.buildChanges(corpus, nowZoned)
        val genChanges = genBuildChanges(genCorpus, fixedNow)
        assertEquals(5, genChanges.size)
        assertEquals(nativeChanges, genChanges.map { it.toNative() })
        assertEquals(nativeChanges.map { it.applicable }, genChanges.map { it.applicable })

        // Edge cases: estimated deadlines, notSubmitted, course|name fallback, undated, cross-year exam, period 10/13
        val decNowZoned = ZonedDateTime.of(2026, 12, 15, 10, 0, 0, 0, zone)
        val decNow = decNowZoned.toInstant().toEpochMilli()
        val edgeNotices = listOf(
            NativeNotice(
                id = "e1", title = "作业督促通知",
                content = "课程名称：数据结构\n作业名称：查找和排序\n你的作业仍未提交，还有 39 小时 57 分就要结束",
                timeMillis = NativeFormat.parseTime("2026-12-14 08:02:34", decNowZoned),
                category = NativeCategory.HOMEWORK, attachmentKind = "work",
                attachmentUrl = "https://example.com/work?taskrefId=9001",
            ),
            NativeNotice(
                id = "e2", title = "考试通知",
                content = "试卷名称：期末测试\n考试时间：12-17 09:00 - 01-05 23:59",
                timeMillis = NativeFormat.parseTime("2026-12-12 14:30:00", decNowZoned),
                category = NativeCategory.HOMEWORK, attachmentKind = "exam",
            ),
            NativeNotice(
                id = "e3", title = "作业通知",
                content = "课程名称：大学英语2\n作业名称：Unit 1\n结束时间：2026-12-10 23:59",
                timeMillis = NativeFormat.parseTime("2026-12-01 08:00:00", decNowZoned),
                category = NativeCategory.HOMEWORK, attachmentKind = "work",
            ),
            NativeNotice(
                id = "e4", title = "作业提醒",
                content = "课程名称：大学英语2\n作业名称：Unit 1",
                timeMillis = NativeFormat.parseTime("2026-12-05 08:00:00", decNowZoned),
                category = NativeCategory.HOMEWORK, attachmentKind = "work",
            ),
            NativeNotice(
                id = "e5", title = "作业通知", content = "课堂布置",
                timeMillis = NativeFormat.parseTime("2026-12-11 08:00:00", decNowZoned),
                category = NativeCategory.HOMEWORK, attachmentKind = "work",
            ),
            NativeNotice(
                id = "c-ny", title = "《编译原理》调课通知",
                content = "原课程调整到1月3日上午10节，地点在科技楼302",
                timeMillis = NativeFormat.parseTime("2026-12-20 09:00:00", decNowZoned),
                category = NativeCategory.ANNOUNCEMENT,
            ),
            NativeNotice(
                id = "c-13", title = "《编译原理》调课通知",
                content = "原课程调整到下周一13节",
                timeMillis = NativeFormat.parseTime("2026-12-20 09:00:00", decNowZoned),
                category = NativeCategory.ANNOUNCEMENT,
            ),
        )
        val genEdge = edgeNotices.map { it.toGen() }
        assertEquals(
            NativeExtract.buildTasks(edgeNotices, decNow),
            genBuildTasks(genEdge, decNow).map { it.toNative() },
        )
        assertEquals(
            NativeExtract.buildChanges(edgeNotices, decNowZoned),
            genBuildChanges(genEdge, decNow).map { it.toNative() },
        )

        for (d in listOf(null, fixedNow - 1L, fixedNow, fixedNow + 86_400_000L, fixedNow + 86_400_001L)) {
            assertEquals(NativeExtract.statusOf(d, fixedNow), genStatusOf(d, fixedNow).toNative())
        }
    }

    @Test
    fun `generated ScheduleChange omits computed applicable property in Json`() {
        val sample = genBuildChanges(loadFixtureNotices().map { it.toGen() }, fixedNow).first()
        val encoded = Json.encodeToString(GenScheduleChange.serializer(), sample)
        assertFalse(encoded.contains("\"applicable\""))
        val decoded = Json.decodeFromString(GenScheduleChange.serializer(), encoded)
        assertEquals(sample, decoded)
        assertTrue(decoded.applicable)
    }
}
