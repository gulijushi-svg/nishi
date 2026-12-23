package com.fengkao.timetable.parity

import com.fengkao.timetable.data.classroom.EmptyClassroomParser
import com.fengkao.timetable.data.electricity.ElectricityAccount
import com.fengkao.timetable.data.electricity.ElectricityParseResult
import com.fengkao.timetable.data.electricity.ElectricityParser
import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.data.nishi.NishiRolloutMode
import com.fengkao.timetable.data.nishi.NishiShadowStats
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import com.fengkao.timetable.data.pickup.platform.pdd.pddIdentity
import com.fengkao.timetable.data.pickup.platform.pdd.pddPickup
import com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.platform.sf.sfPickup
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import com.fengkao.timetable.data.pocket.PocketActivity
import com.fengkao.timetable.data.pocket.PocketEntry
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.pocket.PocketPlace
import com.fengkao.timetable.data.pocket.activitiesOnDay
import com.fengkao.timetable.data.pocket.activityDuration
import com.fengkao.timetable.data.pocket.classWebUrl
import com.fengkao.timetable.data.pocket.countdownText
import com.fengkao.timetable.data.pocket.ensureOk
import com.fengkao.timetable.data.pocket.extractOauth
import com.fengkao.timetable.data.pocket.hasMoreItems
import com.fengkao.timetable.data.pocket.markedDaysInMonth
import com.fengkao.timetable.data.pocket.matchZhengzhouNormal
import com.fengkao.timetable.data.pocket.mergeMessages
import com.fengkao.timetable.data.pocket.mergeSchoolCodes
import com.fengkao.timetable.data.pocket.monthEpochRange
import com.fengkao.timetable.data.pocket.parseActivities
import com.fengkao.timetable.data.pocket.parseActivityDetail
import com.fengkao.timetable.data.pocket.parseEntries
import com.fengkao.timetable.data.pocket.parseLegacySchoolCodes
import com.fengkao.timetable.data.pocket.parseMembers
import com.fengkao.timetable.data.pocket.parseNotices
import com.fengkao.timetable.data.pocket.parsePocketQr
import com.fengkao.timetable.data.pocket.parsePocketTime
import com.fengkao.timetable.data.pocket.parseSchoolList
import com.fengkao.timetable.data.pocket.parseSignRecord
import com.fengkao.timetable.data.pocket.parseStats
import com.fengkao.timetable.data.pocket.parseTodoCount
import com.fengkao.timetable.data.pocket.parseTribeDetail
import com.fengkao.timetable.data.pocket.parseTribes
import com.fengkao.timetable.data.pocket.plainPocketText
import com.fengkao.timetable.data.pocket.pocketAmount
import com.fengkao.timetable.data.pocket.pocketH5Pages
import com.fengkao.timetable.data.pocket.pocketImageUrls
import com.fengkao.timetable.data.pocket.pocketMediaUrl
import com.fengkao.timetable.data.pocket.pocketPhone
import com.fengkao.timetable.data.pocket.pocketPlaceText
import com.fengkao.timetable.data.pocket.pocketShortcuts
import com.fengkao.timetable.data.pocket.pocketSignTypeName
import com.fengkao.timetable.data.pocket.qrFresh
import com.fengkao.timetable.data.pocket.withoutCampusLife
import com.fengkao.timetable.data.xuexitong.NoticeCategory
import com.fengkao.timetable.data.xuexitong.NoticeExtract
import com.fengkao.timetable.data.xuexitong.NoticeFormat
import com.fengkao.timetable.data.xuexitong.XuexitongNotice
import com.fengkao.timetable.data.xuexitong.mergeNotices
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class NishiRolloutTest {
    private val shanghai = ZoneId.of("Asia/Shanghai")

    @Before
    fun setUp() {
        NishiRollout.setAll(NishiRolloutMode.NISHI_PRIMARY)
        NishiRollout.resetStats()
    }

    @After
    fun tearDown() {
        NishiRollout.setAll(NishiRolloutMode.NISHI_PRIMARY)
        NishiRollout.resetStats()
    }

    @Test
    fun `default mode is NISHI_PRIMARY and resetAll rolls back to NATIVE_ONLY`() {
        for (domain in NishiDomain.entries) {
            assertEquals(NishiRolloutMode.NISHI_PRIMARY, NishiRollout.modeOf(domain))
        }
        NishiRollout.resetAll()
        for (domain in NishiDomain.entries) {
            assertEquals(NishiRolloutMode.NATIVE_ONLY, NishiRollout.modeOf(domain))
        }
    }

    private fun jsonObj(raw: String) = Json.parseToJsonElement(raw).jsonObject

    private fun runElectricityWorkload(): List<Any?> {
        val payload = """{"body":{"roomfullname":"示例楼101","roomverify":"rv1","detaillist":[{"businesstype":"0","devicename":"照明","use":12.5,"odd":34.5,"status":1}]}}"""
        val objPayload = JSONObject("""{"roomfullname":"示例楼102","detaillist":[{"use":"5.5","odd":"20.0","status":"0"}]}""")
        return listOf(
            ElectricityAccount.normalize(" 20240001 "),
            ElectricityAccount.normalize("123"),
            ElectricityParser.parse(payload, 1_700_000_000_000L),
            ElectricityParser.parse(objPayload, 1_700_000_000_000L),
            ElectricityParser.parse("not-json", 1_700_000_000_000L),
            ElectricityParser.parse("""{"message":"未查询到宿舍","body":""}""", 1_700_000_000_000L),
        )
    }

    private fun runClassroomWorkload(): List<Any?> {
        val xqjc = """{"lhList":[{"JXLDM":"04","JXLMC":"崇智楼","XQH_ID":"1"},{"JXLDM":"08","JXLMC":"图书馆","XQH_ID":"2"}]}"""
        val qtlb = """{"DQZC":5,"DQXQ":3,"nxqzcList":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]}"""
        val kxcdlb = """{"items":[
            {"cd_id":"1","cdbh":"04101","cdmc":"B10","lh":"04","jxlmc":"崇智楼","xqh_id":"1","xqmc":"","cdlbmc":"多媒体教室","zws":60,"lch":"1","sfkjy":"是"},
            {"cd_id":"2","cdbh":"04102","cdmc":"B2","lh":"04","jxlmc":"崇智楼","xqh_id":"1","xqmc":"","cdlbmc":"多媒体教室","zws":45,"lch":"1","sfkjy":"否"},
            {"cd_id":"3","cdbh":"08201","cdmc":"201","lh":"08","jxlmc":"图书馆","xqh_id":"2","xqmc":"","cdlbmc":"会议室","zws":30,"lch":"2","sfkjy":"否"}
        ]}"""
        val meta = EmptyClassroomParser.parseMeta(xqjc, qtlb)
        val rooms = EmptyClassroomParser.parseClassrooms(kxcdlb)
        val grouped = EmptyClassroomParser.groupByBuilding(rooms, campusId = "1", regularOnly = true, searchQuery = "")
        val floors = EmptyClassroomParser.groupRoomsByFloor(rooms)
        return listOf(meta, rooms, grouped, floors)
    }

    private fun runXuexitongWorkload(): List<Any?> {
        val nowZdt = ZonedDateTime.parse("2026-10-23T15:45:00+08:00[Asia/Shanghai]")
        val nowMs = nowZdt.toInstant().toEpochMilli()
        val notices = listOf(
            XuexitongNotice(
                id = "n1",
                title = "【作业】第一次实验",
                content = "课程名称：软件工程\n作业名称：第一次实验\n开始时间：2026-10-23 08:00\n结束时间：2026-10-24 12:00\n你的作业仍未提交",
                sender = "张明",
                timeText = "2026-10-23 09:00",
                timeMillis = nowMs - 3_600_000L,
                serverUnread = true,
                category = NoticeCategory.HOMEWORK,
                attachmentName = "第一次实验",
                attachmentUrl = "https://example.edu/work?taskrefId=9001&enc=1",
                attachmentKind = "work",
            ),
            XuexitongNotice(
                id = "n2",
                title = "调课通知",
                content = "课程名称：计算机网络\n本周五下午678节调整到明天上午345节，地点在明科楼713",
                sender = "李老师",
                timeText = "2026-10-23 10:00",
                timeMillis = nowMs - 1_800_000L,
                serverUnread = true,
                category = NoticeCategory.ANNOUNCEMENT,
            ),
        )
        return listOf(
            NoticeFormat.stripHtml("<p>你好<br/>世界 &amp; 测试</p>"),
            NoticeFormat.classify("作业提醒", "请按时提交实验报告"),
            NoticeFormat.extractDeadline("实验通知", "截止时间：2026-10-30 23:59"),
            NoticeFormat.parseTime("2026-10-23 15:45", nowZdt),
            NoticeFormat.relativeTime(nowMs - 180_000L, nowMs),
            NoticeFormat.fetchAge(nowMs - 120_000L, nowMs),
            NoticeFormat.cleanTitle("【作业】第一次实验", NoticeCategory.HOMEWORK),
            NoticeFormat.senderLabel("张明"),
            NoticeFormat.shortPlace("明科楼713（软件室2）"),
            NoticeFormat.shortCourse("WEB应用开发技术（2026春）"),
            NoticeFormat.cleanContent(notices[0].content, notices[0].title, notices[0].attachmentName),
            NoticeFormat.matchCourseName("软件工程作业", "请提交", listOf("软件工程（卓越班）", "高等数学")),
            NoticeExtract.statusOf(nowMs + 3_600_000L, nowMs),
            NoticeExtract.buildTasks(notices, nowMs),
            NoticeExtract.buildChanges(notices, nowZdt),
            mergeNotices(notices, emptyList(), setOf("n2"), firstBaseline = false),
        )
    }

    private fun runPickupWorkload(): List<Any?> {
        val no = "YT123456789012"
        val sfNo = "SF123456789012"
        val now = 1_850_000_000_000L
        val taobaoAdapter = TaobaoAdapter()
        val taobaoSearch = jsonObj(
            """{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[{"waybillNo":"$no","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}]}]}}}""",
        )
        val taobaoMatch = taobaoAdapter.matchSearch(taobaoSearch, no)
        return listOf(
            WaybillNumbers.isComplete(no),
            WaybillNumbers.extract("运单号 $no 请取件"),
            WaybillNumbers.extractFromMessage("包裹$sfNo 已到站"),
            WaybillNumbers.isSf(sfNo),
            PickupCodes.usable("5-2-1088"),
            PickupCodes.match(PickupCode(no, Platform.PDD, "5-2-1088"), no, Platform.PDD),
            Platform.TAOBAO.acceptsLoginUrl("https://login.m.taobao.com/login.htm"),
            Platform.PDD.acceptsLoginUrl("https://mobile.yangkeduo.com/login.html"),
            Platform.SF.acceptsLoginUrl("https://appassets.androidplatform.net/assets/sf_geetest.html"),
            SmsCodeExtractor.extract("【菜鸟驿站】您的圆通包裹已到菜鸟驿站，取件码 5-2-1088，请凭码取件。", 1_700_000_000_000L),
            SmsCodeExtractor.extractFromNotification("com.cainiao.wireless", "包裹到站", "取件码 A12-3456", 1_700_000_000_000L),
            SfAdapter.build(1_640_010_000L + 150_610_521L, "2853414300"),
            sfPickup(jsonObj("""{"billCode":"$sfNo","pickupCode":"4112"}"""), sfNo),
            pddIdentity(jsonObj("""{"identification_code":"DD-SAMPLE-01","expire_mills":603000}"""), now),
            pddPickup(jsonObj("""{"status_type":400,"pick_code":"取件码：A-05-0432"}""")),
            sanitizePddError("操作过于频繁，请稍后再试", "54001"),
            taobaoMatch?.let { listOf(it.first.station, it.second, it.first.pickupCode, it.first.status) },
        )
    }

    private fun runPocketWorkload(): List<Any?> {
        val schoolsBody = """{"code":0,"data":{"list":[{"id":2401,"name":"郑州师范学院"},{"id":12,"name":"郑州大学"}]}}"""
        val legacyBody = """[{"name":"郑州师范学院","school":"88"}]"""
        val schools = mergeSchoolCodes(parseSchoolList(schoolsBody), parseLegacySchoolCodes(legacyBody))
        val actBody = """{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-02 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        val actPage = parseActivities(actBody)
        val detailBody = """{"code":0,"data":{"baseInfo":{"id":7,"name":"志愿","content":"你好<br>世界","startTime":"2026-03-02 09:00:00","endTime":"2026-03-02 11:00:00"},"buttonInfo":[{"name":"已收藏","event":"cancelCollect"},{"name":"我要报名","event":"join"}],"joinStatus":{"ruleName":"开始前可取消"}}}"""
        val noticesBody = """{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        val membersBody = """{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        val signBody = """{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":0,"isMidSign":1,"midSignList":[{"name":"中场","createdAt":"12:30"}],"multiSign":true,"multiSignOkCount":1,"multiSignCount":3}}"""
        val tribesBody = """{"code":0,"data":{"list":[{"id":2,"name":"读书会","typeName":"文体","college":"文学院","activeNum":"99"}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        val tribeInfo = """{"code":0,"data":{"id":2,"name":"读书会","typeName":"文体","college":"文学院","intro":"<p>读书</p>","joinStatus":0}}"""
        val tribeJoin = """{"code":0,"data":{"id":5}}"""
        val statsBody = """{"code":0,"data":{"credit":"1.5","cx":"99","puAmount":"2"}}"""
        val todoBody = """{"code":0,"data":{"pageInfo":{"count":8}}}"""
        val sysBody = """{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":2}}}"""
        val schBody = """{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}"""
        val entriesBody = """{"content":[{"name":"二课部落","code":"pu_organization","url":"https://class.pocketuni.net/#/tribe"},{"name":"校园生活","code":"CampusLife","url":"https://class.pocketuni.net/#/service"}]}"""
        val sampleActs = listOf(
            PocketActivity(1, "甲", "", "2026-03-02 09:00:00", "", "", "", "", "", ""),
            PocketActivity(2, "乙", "", "2026-03-03 09:00:00", "", "", "", "", "", ""),
        )
        return listOf(
            PocketIdentity.isPhone("13800138000"),
            PocketIdentity.academicStudentId("13800138000", "20240002"),
            PocketIdentity.isCampusLife("校园生活", ""),
            matchZhengzhouNormal(schools),
            withoutCampusLife(listOf(PocketEntry("二课部落", "pu_organization"), PocketEntry("校园生活", "CampusLife"))),
            pocketShortcuts(),
            pocketH5Pages(),
            pocketPlaceText(PocketPlace(admin = "河南省", locality = "郑州市", district = "金水区", name = "郑州市")),
            PocketLinks.isTrustedWebUrl("https://class.pocketuni.net/#/tribe"),
            PocketLinks.extractActivityId("邀请参加 https://h5.pocketuni.net/share/activityDetail?activityId=392549955928069&sid=1"),
            PocketLinks.activityId("nishi://pocket/activity/392549955928069"),
            classWebUrl("https://class.pocketuni.net/#/tribe", "SAMPLE_TOKEN", "2040"),
            monthEpochRange(2026, 3),
            parsePocketQr("xyhui://user/8/1700000000/Li"),
            qrFresh(1_700_000_000L, 1_700_000_010L, 30L),
            markedDaysInMonth(sampleActs, 2026, 3),
            activitiesOnDay(sampleActs, LocalDate.of(2026, 3, 2)),
            ensureOk("""{"code":0,"data":{}}""").optInt("code"),
            extractOauth("""{"content":{"oauth_token":"tok","oauth_token_secret":"sec"}}"""),
            actPage,
            hasMoreItems(1, actPage, 1, 20),
            parseActivityDetail(detailBody, 0L),
            activityDuration("2026-03-02 09:00:00", "2026-03-02 10:30:00"),
            countdownText(2_000_000_000_000L, 1_998_883_160_000L),
            parseNotices(noticesBody),
            parseMembers(membersBody),
            parseSignRecord(signBody),
            parsePocketTime("2026-12-23 12:00:00"),
            plainPocketText("<p>a</p><br>b"),
            pocketMediaUrl("https://img.pocketuni.net//a.png"),
            pocketImageUrls("<img src='https://img.pocketuni.net/a.png'>"),
            pocketAmount("4.5"),
            pocketPhone("13800001111"),
            pocketSignTypeName(1),
            parseTribes(tribesBody),
            parseTribeDetail(tribeInfo, tribeJoin),
            parseStats(statsBody),
            parseTodoCount(todoBody),
            mergeMessages(sysBody, schBody),
            parseEntries(entriesBody),
        )
    }

    private fun verifyDomainModes(domain: NishiDomain, workload: () -> List<Any?>) {
        // 1) NATIVE_ONLY: zero shadow invocations
        NishiRollout.setMode(domain, NishiRolloutMode.NATIVE_ONLY)
        NishiRollout.resetStats()
        val nativeOnlyResult = workload()
        assertEquals(NishiShadowStats(0L, 0L, 0L, 0L), NishiRollout.statsOf(domain))

        // 2) SHADOW: identical output, invocations > 0, 0 mismatches, 0 shadow errors
        NishiRollout.setMode(domain, NishiRolloutMode.SHADOW)
        NishiRollout.resetStats()
        val shadowResult = workload()
        val shadowStats = NishiRollout.statsOf(domain)
        assertEquals(nativeOnlyResult, shadowResult)
        assertTrue("Expected invocations > 0 for $domain", shadowStats.invocations > 0L)
        assertEquals("Expected matches == invocations for $domain", shadowStats.invocations, shadowStats.matches)
        assertEquals("Expected 0 mismatches for $domain", 0L, shadowStats.mismatches)
        assertEquals("Expected 0 shadowErrors for $domain", 0L, shadowStats.shadowErrors)

        // 3) NISHI_PRIMARY: identical output, invocations > 0, 0 shadow errors
        NishiRollout.setMode(domain, NishiRolloutMode.NISHI_PRIMARY)
        NishiRollout.resetStats()
        val primaryResult = workload()
        val primaryStats = NishiRollout.statsOf(domain)
        assertEquals(nativeOnlyResult, primaryResult)
        assertTrue("Expected invocations > 0 in primary for $domain", primaryStats.invocations > 0L)
        assertEquals("Expected 0 shadowErrors in primary for $domain", 0L, primaryStats.shadowErrors)

        // 4) Instant rollback via resetAll()
        NishiRollout.resetAll()
        assertEquals(NishiRolloutMode.NATIVE_ONLY, NishiRollout.modeOf(domain))
        NishiRollout.resetStats()
        val rolledBackResult = workload()
        assertEquals(nativeOnlyResult, rolledBackResult)
        assertEquals(NishiShadowStats(0L, 0L, 0L, 0L), NishiRollout.statsOf(domain))
    }

    @Test
    fun `all five wired Android domains match across native shadow primary and rollback`() {
        verifyDomainModes(NishiDomain.ELECTRICITY, ::runElectricityWorkload)
        verifyDomainModes(NishiDomain.CLASSROOM, ::runClassroomWorkload)
        verifyDomainModes(NishiDomain.XUEXITONG, ::runXuexitongWorkload)
        verifyDomainModes(NishiDomain.PICKUP, ::runPickupWorkload)
        verifyDomainModes(NishiDomain.POCKET, ::runPocketWorkload)
    }

    @Test
    fun `shadow mode counts mismatches and errors while always returning native result`() {
        NishiRollout.setMode(NishiDomain.CREDIT, NishiRolloutMode.SHADOW)
        NishiRollout.resetStats()

        val matched = NishiRollout.execute(
            domain = NishiDomain.CREDIT,
            native = { "native-ok" },
            generated = { "native-ok" },
        )
        assertEquals("native-ok", matched)

        val mismatched = NishiRollout.execute(
            domain = NishiDomain.CREDIT,
            native = { "native-value" },
            generated = { "different-value" },
        )
        assertEquals("native-value", mismatched)

        val errored = NishiRollout.execute(
            domain = NishiDomain.CREDIT,
            native = { "native-safe" },
            generated = { throw IllegalStateException("synthetic shadow failure") },
        )
        assertEquals("native-safe", errored)

        assertEquals(
            NishiShadowStats(invocations = 3L, matches = 1L, mismatches = 1L, shadowErrors = 1L),
            NishiRollout.statsOf(NishiDomain.CREDIT),
        )
    }

    @Test
    fun `nishi primary falls back to native and increments shadowErrors on exception`() {
        NishiRollout.setMode(NishiDomain.CREDIT, NishiRolloutMode.NISHI_PRIMARY)
        NishiRollout.resetStats()

        var nativeCalls = 0
        val ok = NishiRollout.execute(
            domain = NishiDomain.CREDIT,
            native = {
                nativeCalls++
                "native"
            },
            generated = { "generated" },
        )
        assertEquals("generated", ok)
        assertEquals(0, nativeCalls)

        val fallback = NishiRollout.execute(
            domain = NishiDomain.CREDIT,
            native = {
                nativeCalls++
                "native-fallback"
            },
            generated = { throw RuntimeException("synthetic primary failure") },
        )
        assertEquals("native-fallback", fallback)
        assertEquals(1, nativeCalls)
        assertEquals(
            NishiShadowStats(invocations = 2L, matches = 0L, mismatches = 0L, shadowErrors = 1L),
            NishiRollout.statsOf(NishiDomain.CREDIT),
        )
    }

    @Test
    fun `resetAll immediately rolls back every domain to NATIVE_ONLY`() {
        NishiRollout.setAll(NishiRolloutMode.NISHI_PRIMARY)
        for (domain in NishiDomain.entries) {
            assertEquals(NishiRolloutMode.NISHI_PRIMARY, NishiRollout.modeOf(domain))
        }

        NishiRollout.resetAll()
        for (domain in NishiDomain.entries) {
            assertEquals(NishiRolloutMode.NATIVE_ONLY, NishiRollout.modeOf(domain))
        }

        var generatedRan = false
        val result = NishiRollout.execute(
            domain = NishiDomain.ELECTRICITY,
            native = { "rolled-back" },
            generated = {
                generatedRan = true
                "generated"
            },
        )
        assertEquals("rolled-back", result)
        assertFalse(generatedRan)
        assertNotNull(ElectricityParser.parse("""{"roomfullname":"R1","detaillist":[{"use":1,"odd":2,"status":1}]}""", 1L) as? ElectricityParseResult.Success)
    }
}
