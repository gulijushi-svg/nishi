package com.fengkao.timetable.data.pocket

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class PocketProtocolTest {
    @Test fun studentIdComesFromTheAcademicSystem() {
        assertEquals("20240101", PocketIdentity.academicStudentId("20240101", "other"))
        assertEquals("20240101", PocketIdentity.academicStudentId("  20240101  ", ""))
        assertEquals("20240002", PocketIdentity.academicStudentId("", "20240002"))
        assertEquals("20240002", PocketIdentity.academicStudentId(null, " 20240002 "))
        assertEquals("", PocketIdentity.academicStudentId("  ", " "))
        assertEquals("20240002", PocketIdentity.academicStudentId("13800138000", "20240002"))
        assertEquals("", PocketIdentity.academicStudentId("13800138000", ""))
        assertFalse(PocketIdentity.isPhone("1380013800a"))
    }

    @Test fun schoolMatchIsExactlyZhengzhouNormal() {
        val schools = listOf(
            PocketSchool("11", "郑州师范学院附属中学"),
            PocketSchool("2401", "郑州师范学院", "88"),
            PocketSchool("12", "郑州大学"),
        )
        assertEquals("2401", matchZhengzhouNormal(schools)?.id)
        assertNull(matchZhengzhouNormal(listOf(PocketSchool("11", "郑州师范学院附属中学"))))
    }

    @Test fun shortcutsAndServerEntriesOmitCampusLife() {
        assertTrue(pocketShortcuts().none { PocketIdentity.isCampusLife(it.name, it.code) })
        val visible = parseEntries(
            """{"content":[
                {"name":"二课部落","code":"pu_organization","url":"https://class.pocketuni.net/#/tribe"},
                {"name":"校园生活","code":"CampusLife","url":"https://class.pocketuni.net/#/service"},
                {"name":"活动日历","code":"eventCalendar","url":"https://class.pocketuni.net/#/activity"}
            ]}"""
        )
        assertEquals(listOf("二课部落", "活动日历"), visible.map { it.name })
        assertTrue(visible.none { it.code == "CampusLife" })
    }

    @Test fun xSignRoundTripsTheOfficialPayload() {
        val iv = ByteArray(16) { index -> index.toByte() }
        val token = PocketSign.xSign(1_700_000_000L, "11111111-1111-4111-8111-111111111111", iv)
        assertEquals(
            """{"echo":"11111111-1111-4111-8111-111111111111","client":"android","timestamp":"1700000000"}""",
            PocketSign.open(token),
        )
    }

    @Test fun loginBodyUsesAcademicIdAndNumericSchoolId() {
        val body = loginBody("20240101", "secret", 2401)
        assertEquals("20240101", body.getString("userName"))
        assertEquals(2401L, body.getLong("sid"))
        assertEquals("app", body.getString("device"))
        assertFalse(body.has("schoolName"))
        assertEquals("secret", body.getString("password"))
    }

    @Test fun ensureOkMarksNonJsonAsTransient() {
        val err = runCatching { ensureOk("<html>502 Bad Gateway</html>") }.exceptionOrNull()
        assertTrue(err is PocketException)
        assertTrue((err as PocketException).transient)
    }

    @Test fun mergeUniqueDeduplicatesPaginatedResults() {
        val merged = mergeUnique(listOf("a", "b"), listOf("b", "c", "a")) { it }
        assertEquals(listOf("a", "b", "c"), merged)
    }

    @Test fun activityListAndDetailFollowServerButtons() {
        val page = parseActivities(
            """{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-01 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1}}}"""
        )
        assertEquals(7L, page.items.single().id)
        assertEquals("志愿", page.items.single().name)
        assertFalse(hasMoreItems(1, page, 1, 20))

        val now = LocalDateTime.of(2026, 3, 1, 8, 0).atZone(ZoneId.of("Asia/Shanghai")).toInstant().toEpochMilli()
        val detail = parseActivityDetail(
            """{"code":0,"data":{"baseInfo":{"id":7,"name":"志愿","content":"你好<br>世界"},
                "buttonInfo":[{"name":"已收藏","event":"cancelCollect"},{"name":"我要报名","event":"join"}],
                "joinStatus":{"ruleName":"开始前可取消"}}}""",
            now,
        )
        assertEquals("join", detail.actionEvent)
        assertTrue(detail.actionEnabled)
        assertTrue(detail.collected)
        assertEquals("你好\n世界", detail.content)
        assertEquals("开始前可取消", detail.ruleName)
    }

    @Test fun activityButtonsAcceptTheObjectForm() {
        val detail = parseActivityDetail(
            """{"code":0,"data":{"baseInfo":{"id":8,"name":"茶话"},"buttonInfo":{"0":{"name":"收藏","event":"collect"},"1":{"name":"我要报名","event":"join"}}}}""",
        )
        assertEquals("join", detail.actionEvent)
        assertFalse(detail.collected)
    }

    @Test fun messagesReadSchoolListAndRaiseAuthExpiry() {
        val feed = mergeMessages(
            """{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":2}}}""",
            """{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}""",
        )
        assertEquals(listOf("校内", "系统"), feed.items.map { it.title })
        assertEquals("sch:9", feed.items.first().key)
        assertTrue(feed.items.first().serverRead)
        assertFalse(feed.items.last().serverRead)
        assertTrue(feed.more)

        val expired = runCatching {
            mergeMessages(
                """{"code":401,"message":"Please Login"}""",
                """{"code":401,"message":"Please Login"}""",
            )
        }.exceptionOrNull()
        assertTrue(expired is PocketAuthException)
    }

    @Test fun loginResponseKeepsSchoolWhenSidMissing() {
        val session = PocketSession().apply { schoolGoId = "2401" }
        assertNull(applyLogin(session, """{"code":0,"data":{"token":"t","sid":"","oldUserInfo":{"oauth_token":"ot","oauth_token_secret":"os","user_info":{"uid":"8","user_name":"20240101"}},"baseUserInfo":{}}}"""))
        assertEquals("2401", session.goId)
        assertEquals("8", session.uid)
        assertEquals("20240101", session.userName)
        assertTrue(session.ready)
    }

    @Test fun oauthPairCanBePulledFromLegacyBody() {
        val pair = extractOauth("""{"content":{"oauth_token":"tok","oauth_token_secret":"sec"}}""")
        assertEquals("tok" to "sec", pair)
    }

    @Test fun legacySchoolCodeJoinsByName() {
        val merged = mergeSchoolCodes(
            parseSchoolList("""{"code":0,"data":{"list":[{"id":2401,"name":"郑州师范学院"}]}}"""),
            parseLegacySchoolCodes("""[{"name":"郑州师范学院","school":"88"}]"""),
        )
        assertEquals("88", merged.single().code)
        assertEquals("2401", JSONObject().put("id", merged.single().id).getString("id"))
    }

    @Test fun activityDetailKeepsOfficialFields() {
        val detail = parseActivityDetail(
            """{"code":0,"data":{"baseInfo":{"id":9,"name":"茶香漫纸","statusName":"未开始","joinType":2,"levelName":"校级","categoryName":"文体艺术",
                "startTime":"2026-12-18 12:00:00","endTime":"2026-12-23 12:00:00","joinStartTime":"2026-12-16 12:30:00","joinEndTime":"2026-12-18 12:30:00",
                "credit":"2","allowUserCount":200,"joinUserCount":1,"signInUserCount":1,"signOutUserCount":1,"creatorName":"朱鑫淼","description":"简介"}}}""",
            0,
        )
        assertEquals("120小时", detail.duration)
        assertEquals("2026-12-16 12:30:00", detail.joinStartTime)
        assertEquals("2", detail.credit)
        assertEquals("200", detail.allowUserCount)
        assertEquals("1 / 1", "${detail.signInUserCount} / ${detail.signOutUserCount}")
        assertEquals("朱鑫淼", detail.creatorName)
        assertEquals(listOf("未开始", "校级", "文体艺术"), listOf(detail.statusName, detail.levelName, detail.categoryName))
        assertTrue(detail.needAudit)
        assertEquals("简介", detail.content)
        assertEquals("12天 22:14:00", countdownText(detail.endAtMillis, detail.endAtMillis - (12L * 86_400 + 22 * 3_600 + 14 * 60) * 1000))
        assertEquals("活动已结束", countdownText(detail.endAtMillis, detail.endAtMillis + 1))
    }

    @Test fun activityDetailReadsTheLiveInfoShapeAndNumericYears() {
        val detail = parseActivityDetail(
            """{"code":0,"data":{"baseInfo":{"name":"读书角","logo":"https://img.pocketuni.net//lzlg/cover.png","statusName":"未开始","categoryName":"学术科技","credit":2,"puAmount":3,"joinStartTime":"2024-04-01 00:00:00","joinEndTime":"2024-04-07 21:00:00","startTime":"2024-04-01 19:30:00","endTime":"2024-04-07 21:00:00","address":"图书馆211","allowUserCount":100,"joinUserCount":1,"signInUserCount":1,"signOutUserCount":1,"description":"现场签到<img src='https://img.pocketuni.net/a.png'>","joinType":2,"signType":2,"signPlace":"图书馆门口","signRadius":100,"needSignOut":1,"contact":"时慧","contactPhone":"13800001111","signStartTime":"2024-04-01 18:30:00","signOutStartTime":"2024-04-07 20:30:00","allowCollege":[{"name":"文学院"}],"allowYear":["2023","2024"]},"newsInfo":{"title":"集合","content":"门口见"},"evaluateInfo":{"averageStar":4.5}}}""",
            0,
        )
        assertEquals("https://img.pocketuni.net/lzlg/cover.png", detail.logoUrl)
        assertEquals("图书馆211", detail.address)
        assertEquals("2", detail.credit)
        assertEquals("3", detail.puAmount)
        assertEquals("图书馆门口（100米内）", detail.signInAddress)
        assertEquals("定位签到", detail.signTypeName)
        assertEquals("需要签退", detail.signOutRule)
        assertEquals("时慧 · 13800001111", detail.contact)
        assertEquals("现场签到", detail.content)
        assertEquals(listOf("https://img.pocketuni.net/a.png"), detail.pictures)
        assertEquals("集合", detail.newsTitle)
        assertEquals("门口见", detail.newsContent)
        assertEquals("文学院 · 2023级、2024级", detail.joinScope)
        assertEquals("4.5", detail.averageStar)
        assertEquals("2024-04-01 18:30:00", detail.signStartTime)
        assertTrue(detail.needAudit)
        assertEquals("", pocketPhone("***********"))
        assertEquals("扫码签到", pocketSignTypeName(1))
    }

    @Test fun noticesMembersAndSignRecordUseOfficialLists() {
        val notices = parseNotices(
            """{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}}],"pageInfo":{"count":1,"page":1,"total":1}}}""",
        )
        assertEquals("集合", notices.items.single().title)
        assertEquals("门口\n见", notices.items.single().content)
        assertEquals("主办", notices.items.single().author)

        val members = parseMembers(
            """{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}""",
        )
        assertEquals("李四", members.items.single().name)
        assertEquals("管理员", members.items.single().level)
        assertEquals("软工1班 · 计算机", members.items.single().meta)

        val record = parseSignRecord(
            """{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":"0","isMidSign":1,"midSignList":[{"name":"中场","createdAt":"12:30"}],"multiSign":true,"multiSignOkCount":1,"multiSignCount":3}}""",
        )
        assertTrue(record.marks.first().done)
        assertFalse(record.marks.last().done)
        assertEquals("中场", record.midways.single().title)
        assertTrue(record.multi)
        assertEquals("1", record.multiDone)
        assertEquals("3", record.multiTotal)
    }

    @Test fun placeTextPrefersTheGeocoderLine() {
        assertEquals("郑州师范学院", pocketPlaceText(PocketPlace(line = "郑州师范学院", admin = "河南省")))
        assertEquals("河南省郑州市金水区", pocketPlaceText(PocketPlace(admin = "河南省", locality = "郑州市", district = "金水区", name = "郑州市")))
    }
}
