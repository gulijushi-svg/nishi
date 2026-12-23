package com.fengkao.timetable.parity

import com.fengkao.timetable.data.pocket.PocketActivity as NativeActivity
import com.fengkao.timetable.data.pocket.PocketActivityDetail as NativeActivityDetail
import com.fengkao.timetable.data.pocket.PocketAuthException
import com.fengkao.timetable.data.pocket.PocketEntry as NativeEntry
import com.fengkao.timetable.data.pocket.PocketException
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.data.pocket.PocketMember as NativeMember
import com.fengkao.timetable.data.pocket.PocketMessage as NativeMessage
import com.fengkao.timetable.data.pocket.PocketNotice as NativeNotice
import com.fengkao.timetable.data.pocket.PocketPlace as NativePlace
import com.fengkao.timetable.data.pocket.PocketSchool as NativeSchool
import com.fengkao.timetable.data.pocket.PocketSignMark as NativeSignMark
import com.fengkao.timetable.data.pocket.PocketSignRecord as NativeSignRecord
import com.fengkao.timetable.data.pocket.PocketStats as NativeStats
import com.fengkao.timetable.data.pocket.PocketTribe as NativeTribe
import com.fengkao.timetable.data.pocket.PocketTribeDetail as NativeTribeDetail
import com.fengkao.timetable.data.pocket.activitiesOnDay as nativeActivitiesOnDay
import com.fengkao.timetable.data.pocket.activityDuration as nativeActivityDuration
import com.fengkao.timetable.data.pocket.classWebUrl as nativeClassWebUrl
import com.fengkao.timetable.data.pocket.countdownText as nativeCountdownText
import com.fengkao.timetable.data.pocket.ensureOk as nativeEnsureOk
import com.fengkao.timetable.data.pocket.extractOauth as nativeExtractOauth
import com.fengkao.timetable.data.pocket.hasMoreItems as nativeHasMoreItems
import com.fengkao.timetable.data.pocket.markedDaysInMonth as nativeMarkedDaysInMonth
import com.fengkao.timetable.data.pocket.matchZhengzhouNormal as nativeMatchSchool
import com.fengkao.timetable.data.pocket.mergeMessages as nativeMergeMessages
import com.fengkao.timetable.data.pocket.mergeSchoolCodes as nativeMergeSchoolCodes
import com.fengkao.timetable.data.pocket.monthEpochRange as nativeMonthEpochRange
import com.fengkao.timetable.data.pocket.parseActivities as nativeParseActivities
import com.fengkao.timetable.data.pocket.parseActivityDetail as nativeParseActivityDetail
import com.fengkao.timetable.data.pocket.parseEntries as nativeParseEntries
import com.fengkao.timetable.data.pocket.parseLegacySchoolCodes as nativeParseLegacySchoolCodes
import com.fengkao.timetable.data.pocket.parseMembers as nativeParseMembers
import com.fengkao.timetable.data.pocket.parseNotices as nativeParseNotices
import com.fengkao.timetable.data.pocket.parsePocketQr as nativeParsePocketQr
import com.fengkao.timetable.data.pocket.parsePocketTime as nativeParsePocketTime
import com.fengkao.timetable.data.pocket.parseSchoolList as nativeParseSchoolList
import com.fengkao.timetable.data.pocket.parseSignRecord as nativeParseSignRecord
import com.fengkao.timetable.data.pocket.parseStats as nativeParseStats
import com.fengkao.timetable.data.pocket.parseTodoCount as nativeParseTodoCount
import com.fengkao.timetable.data.pocket.parseTribeDetail as nativeParseTribeDetail
import com.fengkao.timetable.data.pocket.parseTribes as nativeParseTribes
import com.fengkao.timetable.data.pocket.plainPocketText as nativePlainPocketText
import com.fengkao.timetable.data.pocket.pocketAmount as nativePocketAmount
import com.fengkao.timetable.data.pocket.pocketH5Pages as nativePocketH5Pages
import com.fengkao.timetable.data.pocket.pocketImageUrls as nativePocketImageUrls
import com.fengkao.timetable.data.pocket.pocketMediaUrl as nativePocketMediaUrl
import com.fengkao.timetable.data.pocket.pocketPhone as nativePocketPhone
import com.fengkao.timetable.data.pocket.pocketPlaceText as nativePocketPlaceText
import com.fengkao.timetable.data.pocket.pocketShortcuts as nativePocketShortcuts
import com.fengkao.timetable.data.pocket.pocketSignTypeName as nativePocketSignTypeName
import com.fengkao.timetable.data.pocket.qrFresh as nativeQrFresh
import com.fengkao.timetable.data.pocket.withoutCampusLife as nativeWithoutCampusLife
import com.fengkao.timetable.generated.credit.PocketCreditStatusTab
import com.fengkao.timetable.generated.credit.creditAuditorModuleCode
import com.fengkao.timetable.generated.credit.creditLabel
import com.fengkao.timetable.generated.credit.creditTabs
import com.fengkao.timetable.generated.credit.filterCreditCategories
import com.fengkao.timetable.generated.credit.isCreditApplyWebUrl
import com.fengkao.timetable.generated.credit.normalizeCreditUrl
import com.fengkao.timetable.generated.credit.parseCreditCategories
import com.fengkao.timetable.generated.credit.parseCreditOverview
import com.fengkao.timetable.generated.credit.parseCreditRecordDetail
import com.fengkao.timetable.generated.credit.parseCreditRecords
import com.fengkao.timetable.generated.pocket.PocketActivity as GenActivity
import com.fengkao.timetable.generated.pocket.PocketActivityDetail as GenActivityDetail
import com.fengkao.timetable.generated.pocket.PocketEntry as GenEntry
import com.fengkao.timetable.generated.pocket.PocketErrorKind
import com.fengkao.timetable.generated.pocket.PocketFeedResult
import com.fengkao.timetable.generated.pocket.PocketMember as GenMember
import com.fengkao.timetable.generated.pocket.PocketMessage as GenMessage
import com.fengkao.timetable.generated.pocket.PocketNotice as GenNotice
import com.fengkao.timetable.generated.pocket.PocketOkCheck
import com.fengkao.timetable.generated.pocket.PocketPlace as GenPlace
import com.fengkao.timetable.generated.pocket.PocketSchool as GenSchool
import com.fengkao.timetable.generated.pocket.PocketSignMark as GenSignMark
import com.fengkao.timetable.generated.pocket.PocketSignRecord as GenSignRecord
import com.fengkao.timetable.generated.pocket.PocketStats as GenStats
import com.fengkao.timetable.generated.pocket.PocketTribe as GenTribe
import com.fengkao.timetable.generated.pocket.PocketTribeDetail as GenTribeDetail
import com.fengkao.timetable.generated.pocket.academicStudentId as genAcademicStudentId
import com.fengkao.timetable.generated.pocket.activitiesOnDay as genActivitiesOnDay
import com.fengkao.timetable.generated.pocket.activityDuration as genActivityDuration
import com.fengkao.timetable.generated.pocket.activityId as genActivityId
import com.fengkao.timetable.generated.pocket.checkPocketBody as genCheckPocketBody
import com.fengkao.timetable.generated.pocket.classWebUrl as genClassWebUrl
import com.fengkao.timetable.generated.pocket.countdownText as genCountdownText
import com.fengkao.timetable.generated.pocket.device as genDevice
import com.fengkao.timetable.generated.pocket.extractActivityId as genExtractActivityId
import com.fengkao.timetable.generated.pocket.extractOauth as genExtractOauth
import com.fengkao.timetable.generated.pocket.hasMoreItems as genHasMoreItems
import com.fengkao.timetable.generated.pocket.isCampusLife as genIsCampusLife
import com.fengkao.timetable.generated.pocket.isPhone as genIsPhone
import com.fengkao.timetable.generated.pocket.isTrustedWebUrl as genIsTrustedWebUrl
import com.fengkao.timetable.generated.pocket.legacyBase as genLegacyBase
import com.fengkao.timetable.generated.pocket.lutBase as genLutBase
import com.fengkao.timetable.generated.pocket.markedDaysInMonth as genMarkedDaysInMonth
import com.fengkao.timetable.generated.pocket.matchZhengzhouNormal as genMatchSchool
import com.fengkao.timetable.generated.pocket.mergeMessages as genMergeMessages
import com.fengkao.timetable.generated.pocket.mergeSchoolCodes as genMergeSchoolCodes
import com.fengkao.timetable.generated.pocket.monthEpochRange as genMonthEpochRange
import com.fengkao.timetable.generated.pocket.parseActivities as genParseActivities
import com.fengkao.timetable.generated.pocket.parseActivityDetail as genParseActivityDetail
import com.fengkao.timetable.generated.pocket.parseEntries as genParseEntries
import com.fengkao.timetable.generated.pocket.parseLegacySchoolCodes as genParseLegacySchoolCodes
import com.fengkao.timetable.generated.pocket.parseMembers as genParseMembers
import com.fengkao.timetable.generated.pocket.parseNotices as genParseNotices
import com.fengkao.timetable.generated.pocket.parsePocketQr as genParsePocketQr
import com.fengkao.timetable.generated.pocket.parsePocketTime as genParsePocketTime
import com.fengkao.timetable.generated.pocket.parseSchoolList as genParseSchoolList
import com.fengkao.timetable.generated.pocket.parseSignRecord as genParseSignRecord
import com.fengkao.timetable.generated.pocket.parseStats as genParseStats
import com.fengkao.timetable.generated.pocket.parseTodoCount as genParseTodoCount
import com.fengkao.timetable.generated.pocket.parseTribeDetail as genParseTribeDetail
import com.fengkao.timetable.generated.pocket.parseTribes as genParseTribes
import com.fengkao.timetable.generated.pocket.plainPocketText as genPlainPocketText
import com.fengkao.timetable.generated.pocket.pocketAmount as genPocketAmount
import com.fengkao.timetable.generated.pocket.pocketH5Pages as genPocketH5Pages
import com.fengkao.timetable.generated.pocket.pocketImageUrls as genPocketImageUrls
import com.fengkao.timetable.generated.pocket.pocketMediaUrl as genPocketMediaUrl
import com.fengkao.timetable.generated.pocket.pocketPhone as genPocketPhone
import com.fengkao.timetable.generated.pocket.pocketPlaceText as genPocketPlaceText
import com.fengkao.timetable.generated.pocket.pocketShortcuts as genPocketShortcuts
import com.fengkao.timetable.generated.pocket.pocketSignTypeName as genPocketSignTypeName
import com.fengkao.timetable.generated.pocket.qrFresh as genQrFresh
import com.fengkao.timetable.generated.pocket.schoolName as genSchoolName
import com.fengkao.timetable.generated.pocket.userAgent as genUserAgent
import com.fengkao.timetable.generated.pocket.withoutCampusLife as genWithoutCampusLife
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URLEncoder
import java.time.LocalDate
import java.util.Base64

class NishiPocketParityTest {
    private fun GenEntry.toNative() = NativeEntry(name, code, url)
    private fun GenSchool.toNative() = NativeSchool(id, name, code)
    private fun GenActivity.toNative() = NativeActivity(
        id, name, address, startTime, endTime, statusName, credit, puAmount, joinUserCount, allowUserCount,
    )
    private fun GenActivityDetail.toNative() = NativeActivityDetail(
        id = id, name = name, address = address, startTime = startTime, endTime = endTime,
        statusName = statusName, credit = credit, content = content,
        actionLabel = actionLabel, actionEvent = actionEvent, actionEnabled = actionEnabled,
        collected = collected, ruleName = ruleName, joinStartTime = joinStartTime,
        joinEndTime = joinEndTime, duration = duration, allowUserCount = allowUserCount,
        joinUserCount = joinUserCount, signInUserCount = signInUserCount,
        signOutUserCount = signOutUserCount, creatorName = creatorName, levelName = levelName,
        categoryName = categoryName, needAudit = needAudit, signInAddress = signInAddress,
        signOutAddress = signOutAddress, endAtMillis = endAtMillis, logoUrl = logoUrl,
        pictures = pictures, puAmount = puAmount, contact = contact,
        signStartTime = signStartTime, signOutStartTime = signOutStartTime,
        signTypeName = signTypeName, signOutRule = signOutRule, newsTitle = newsTitle,
        newsContent = newsContent, averageStar = averageStar, joinScope = joinScope,
    )
    private fun GenNotice.toNative() = NativeNotice(id, title, content, time, author)
    private fun GenMember.toNative() = NativeMember(id, name, level, signName, meta)
    private fun GenSignMark.toNative() = NativeSignMark(title, done, time, address, remark)
    private fun GenSignRecord.toNative() = NativeSignRecord(
        marks.map { it.toNative() }, midways.map { it.toNative() }, multi, multiDone, multiTotal,
    )
    private fun GenTribe.toNative() = NativeTribe(id, name, typeName, college, activeNum)
    private fun GenTribeDetail.toNative() = NativeTribeDetail(id, name, typeName, college, intro, member, pending)
    private fun GenMessage.toNative() = NativeMessage(key, kind, title, content, time, serverRead)
    private fun GenStats.toNative() = NativeStats(credit, cx, puAmount, signIn, signOut, evaluate)

    @Test
    fun `constants, identity, shortcuts, h5 pages and place text match Android`() {
        assertEquals(PocketIdentity.SCHOOL_NAME, genSchoolName)
        assertEquals(PocketIdentity.USER_AGENT, genUserAgent)
        assertEquals(PocketIdentity.DEVICE, genDevice)
        assertEquals(PocketIdentity.LUT_BASE, genLutBase)
        assertEquals(PocketIdentity.LEGACY_BASE, genLegacyBase)

        for (raw in listOf("13800138000", "1380013800a", "1380013800", "23800138000", "")) {
            assertEquals(PocketIdentity.isPhone(raw), genIsPhone(raw))
        }
        val studentPairs = listOf(
            "20240101" to "other",
            "  20240101  " to "",
            "" to "20240002",
            null to " 20240002 ",
            "  " to " ",
            "13800138000" to "20240002",
            "13800138000" to "",
        )
        for ((sched, teach) in studentPairs) {
            assertEquals(PocketIdentity.academicStudentId(sched, teach), genAcademicStudentId(sched, teach))
        }
        for ((n, c) in listOf("校园生活" to "", "其他" to "CampusLife", "二课部落" to "pu_organization")) {
            assertEquals(PocketIdentity.isCampusLife(n, c), genIsCampusLife(n, c))
        }
        assertEquals(nativePocketShortcuts(), genPocketShortcuts().map { it.toNative() })
        assertEquals(nativePocketH5Pages(), genPocketH5Pages().map { it.toNative() })

        val sampleEntries = listOf(
            NativeEntry("二课部落", "pu_organization", ""),
            NativeEntry("校园生活", "CampusLife", ""),
            NativeEntry("消息", "messages", ""),
        )
        assertEquals(
            nativeWithoutCampusLife(sampleEntries),
            genWithoutCampusLife(sampleEntries.map { GenEntry(it.name, it.code, it.url) }).map { it.toNative() },
        )

        val places = listOf(
            NativePlace(line = "郑州师范学院", admin = "河南省"),
            NativePlace(admin = "河南省", locality = "郑州市", district = "金水区", name = "郑州市"),
        )
        for (p in places) {
            assertEquals(
                nativePocketPlaceText(p),
                genPocketPlaceText(GenPlace(p.line, p.admin, p.locality, p.district, p.street, p.name)),
            )
        }
    }

    @Test
    fun `trusted urls, share links, classWebUrl and QR parsing match Android`() {
        val urls = listOf(
            null, "",
            "https://mobile.pocketuni.net/applyNew/#/",
            "https://class.pocketuni.net/#/tribe",
            "https://pocketuni.net/",
            "https://h5.pocketuni.net:443/",
            "http://mobile.pocketuni.net/applyNew/#/",
            "https://evilpocketuni.net/steal",
            "https://evil.com/?next=https://class.pocketuni.net",
            "javascript:alert(1)",
            "https://other.pocketuni.net/",
            "https://class.pocketuni.net:444/",
            "https://user@class.pocketuni.net/",
            "https://class.pocketuni.net./",
            "https://class.pocketuni.net:/",
        )
        for (u in urls) {
            assertEquals("trusted: $u", PocketLinks.isTrustedWebUrl(u), genIsTrustedWebUrl(u))
        }

        // Exact token without spaces matches verbatim; spaces use RFC 3986 %20 in NishiLang vs + in java.net.URLEncoder
        for (u in listOf(
            "https://class.pocketuni.net/#/tribe",
            "https://class.pocketuni.net/a?x=1#/tribe",
            "https://mobile.pocketuni.net/applyNew/#/",
            "https://evil.com/?q=class.pocketuni.net",
            "http://class.pocketuni.net/#/tribe",
            "https://class.pocketuni.net./",
        )) {
            assertEquals("classWebUrl: $u", nativeClassWebUrl(u, "SAMPLE_TOKEN", "2040"), genClassWebUrl(u, "SAMPLE_TOKEN", "2040"))
        }
        assertEquals(
            "https://class.pocketuni.net/?token=tok%20en&sid=2040#/tribe",
            genClassWebUrl("https://class.pocketuni.net/#/tribe", "tok en", "2040"),
        )

        val share = "https://h5.pocketuni.net/share/activityDetail?activityId=392549955928069&sid=204033791164416"
        val ext = URLEncoder.encode("""{"redirect_url":"","relation_id":"392549955928069","redirect_type":"event"}""", "UTF-8")
        val extTribe = URLEncoder.encode("""{"relation_id":"99","redirect_type":"tribe"}""", "UTF-8")
        val param = URLEncoder.encode(
            Base64.getUrlEncoder().withoutPadding().encodeToString("""{"url":"$share"}""".toByteArray()),
            "UTF-8",
        )
        val linkCases = listOf(
            null, "", share,
            "https://h5.pocketuni.net/share/activityDetail/?activityId=392549955928069&sid=204033791164416",
            "http://h5.pocketuni.net/share/activityDetail?activityId=392549955928069",
            "https://h5.pocketuni.net/#/share/activityDetail?activityId=392549955928069&sid=204033791164416",
            "  $share  ",
            "https://h5.pocketuni.net/share/activityDetail?activityId=0",
            "https://h5.pocketuni.net/share/activityDetail?activityId=12abc",
            "https://example.com/share/activityDetail?activityId=392549955928069",
            "https://h5.pocketuni.net/share/weibo?activityId=392549955928069",
            "puapp://pocketuni.net/share?param=ignored&ExtPar=$ext",
            "puapp://pocketuni.net?ExtPar=$ext",
            "puapp://pocketuni.net/share?activityId=392549955928069",
            "puapp://pocketuni.net/share?ExtPar=$extTribe",
            "puapp://pocketuni.net/share?param=$param",
            "nishi://pocket/activity/392549955928069",
            "nishi://pocket?activityId=392549955928069",
            "nishi://other/activity/392549955928069",
            "xyhui://activity/392549955928069/99",
            "xyhui://event/392549955928069",
        )
        for (raw in linkCases) {
            assertEquals("activityId: $raw", PocketLinks.activityId(raw), genActivityId(raw))
        }
        for (text in listOf(
            "【PU口袋校园】邀请你参加活动：$share，快来看看吧！",
            "点这里进泥石：nishi://pocket/activity/392549955928069。",
            "这里没有链接",
        )) {
            assertEquals("extract: $text", PocketLinks.extractActivityId(text), genExtractActivityId(text))
        }

        for (raw in listOf(
            "xyhui://user/8/1700000000/Li",
            "xyhui://user/9/1/%E6%9D%8E%E5%9B%9B",
            "xyhui://activity/42/99",
            "xyhui://event/88/99",
            "https://mobile.pocketuni.net/a",
            "plain text",
        )) {
            val n = nativeParsePocketQr(raw)
            val g = genParsePocketQr(raw)
            assertEquals(n.kind, g.kind)
            assertEquals(n.raw, g.raw)
            assertEquals(n.uid, g.uid)
            assertEquals(n.name, g.name)
            assertEquals(n.timestamp, g.timestamp)
            assertEquals(n.activityId, g.activityId)
            assertEquals(n.url, g.url)
            assertEquals(n.opensActivity, g.opensActivity)
            assertEquals(nativeQrFresh(n.timestamp, 1_700_000_010L, 30L), genQrFresh(g, 1_700_000_010L, 30L))
            assertEquals(nativeQrFresh(n.timestamp, 1_700_000_040L, 30L), genQrFresh(g, 1_700_000_040L, 30L))
        }
    }

    @Test
    fun `envelope classification, schools, oauth and protocol parsers match Android`() {
        val bodies = listOf(
            """{"code":0,"data":{}}""",
            "<html>502 Bad Gateway</html>",
            """{"code":401,"message":"Please Login"}""",
            """{"code":"00001","message":"认证失败"}""",
            """{"code":"1","message":"密码错误"}""",
            """{"code":"2"}""",
            """{}""",
        )
        for (body in bodies) {
            val nativeErr = runCatching { nativeEnsureOk(body) }.exceptionOrNull()
            val gen = genCheckPocketBody(body)
            when {
                nativeErr == null -> assertEquals(PocketOkCheck.Ok, gen)
                nativeErr is PocketAuthException -> {
                    assertTrue(gen is PocketOkCheck.Failed)
                    val err = (gen as PocketOkCheck.Failed).error
                    assertEquals(PocketErrorKind.Auth, err.kind)
                    assertEquals(nativeErr.message, err.message)
                }
                nativeErr is PocketException -> {
                    assertTrue(gen is PocketOkCheck.Failed)
                    val err = (gen as PocketOkCheck.Failed).error
                    val expectedKind = if (nativeErr.transient) PocketErrorKind.Transient else PocketErrorKind.Message
                    assertEquals(expectedKind, err.kind)
                    assertEquals(nativeErr.message, err.message)
                }
            }
        }

        val schoolsBody = """{"code":0,"data":{"list":[{"id":11,"name":"郑州师范学院附属中学"},{"id":2401,"name":"郑州师范学院"},{"id":12,"name":"郑州大学"}]}}"""
        val legacyBody = """[{"name":"郑州师范学院","school":"88"}]"""
        val nativeMerged = nativeMergeSchoolCodes(nativeParseSchoolList(schoolsBody), nativeParseLegacySchoolCodes(legacyBody))
        val genMerged = genMergeSchoolCodes(genParseSchoolList(schoolsBody), genParseLegacySchoolCodes(legacyBody))
        assertEquals(nativeMerged, genMerged.map { it.toNative() })
        assertEquals(nativeMatchSchool(nativeMerged), genMatchSchool(genMerged)?.toNative())

        val oauthBody = """{"content":{"oauth_token":"tok","oauth_token_secret":"sec"}}"""
        val nOauth = nativeExtractOauth(oauthBody)
        val gOauth = genExtractOauth(oauthBody)
        assertEquals(nOauth?.first, gOauth?.token)
        assertEquals(nOauth?.second, gOauth?.secret)

        val actBody = """{"code":0,"data":{"list":[{"id":7,"name":"志愿","address":"图书馆","startTime":"2026-03-01 09:00:00","statusName":"进行中","credit":"0.5","joinUserCount":1,"allowUserCount":20}],"pageInfo":{"count":1,"page":1}}}"""
        val nPage = nativeParseActivities(actBody)
        val gPage = genParseActivities(actBody)
        assertEquals(nPage.items, gPage.items.map { it.toNative() })
        assertEquals(nPage.count, gPage.count)
        assertEquals(nPage.page, gPage.page)
        assertEquals(nPage.total, gPage.total)
        assertEquals(nativeHasMoreItems(1, nPage, 1, 20), genHasMoreItems(1, gPage.count, 1, 20))

        val detailBodies = listOf(
            """{"code":0,"data":{"baseInfo":{"id":7,"name":"志愿","content":"你好<br>世界"},"buttonInfo":[{"name":"已收藏","event":"cancelCollect"},{"name":"我要报名","event":"join"}],"joinStatus":{"ruleName":"开始前可取消"}}}""",
            """{"code":0,"data":{"baseInfo":{"id":8,"name":"茶话"},"buttonInfo":{"0":{"name":"收藏","event":"collect"},"1":{"name":"我要报名","event":"join"}}}}""",
            """{"code":0,"data":{"baseInfo":{"id":9,"name":"读书角","logo":"https://img.pocketuni.net//lzlg/cover.png","statusName":"未开始","categoryName":"学术科技","credit":2,"puAmount":3,"joinStartTime":"2024-04-01 00:00:00","joinEndTime":"2024-04-07 21:00:00","startTime":"2024-04-01 19:30:00","endTime":"2024-04-07 21:00:00","address":"图书馆211","allowUserCount":100,"joinUserCount":1,"signInUserCount":1,"signOutUserCount":1,"description":"现场签到<img src='https://img.pocketuni.net/a.png'>","joinType":2,"signType":2,"signPlace":"图书馆门口","signRadius":100,"needSignOut":1,"contact":"时慧","contactPhone":"13800001111","signStartTime":"2024-04-01 18:30:00","signOutStartTime":"2024-04-07 20:30:00","allowCollege":[{"name":"文学院"}],"allowYear":["2023","2024"]},"newsInfo":{"title":"集合","content":"门口见"},"evaluateInfo":{"averageStar":4.5}}}""",
        )
        for (body in detailBodies) {
            assertEquals(nativeParseActivityDetail(body, 0L), genParseActivityDetail(body, 0L)?.toNative())
        }

        assertEquals(nativePlainPocketText("<p>a</p><br>b"), genPlainPocketText("<p>a</p><br>b"))
        assertEquals(nativePocketMediaUrl("https://img.pocketuni.net//a.png"), genPocketMediaUrl("https://img.pocketuni.net//a.png"))
        assertEquals(nativePocketImageUrls("<img src='https://img.pocketuni.net/a.png'>"), genPocketImageUrls("<img src='https://img.pocketuni.net/a.png'>"))
        assertEquals(nativePocketAmount("0.00"), genPocketAmount("0.00"))
        assertEquals(nativePocketAmount("4.5"), genPocketAmount("4.5"))
        assertEquals(nativePocketPhone("***********"), genPocketPhone("***********"))
        assertEquals(nativePocketSignTypeName(1), genPocketSignTypeName(1))
        assertEquals(nativeActivityDuration("2026-11-09 13:00:00", "2026-11-09 14:30:00"), genActivityDuration("2026-11-09 13:00:00", "2026-11-09 14:30:00"))
        assertEquals(nativeParsePocketTime("2026-12-23 12:00:00"), genParsePocketTime("2026-12-23 12:00:00"))
        assertEquals(nativeCountdownText(2_000_000_000_000L, 1_998_883_160_000L), genCountdownText(2_000_000_000_000L, 1_998_883_160_000L))
    }

    @Test
    fun `notices, members, sign record, tribes, stats, messages, entries and calendar match Android`() {
        val noticesBody = """{"code":0,"data":{"list":[{"id":3,"title":"集合","content":"门口<br>见","createdAt":"2026-12-18 12:00:00","creater":{"realname":"主办"}},{"title":"回退","content":"正文","createdAt":"2026-12-19 10:00:00","creater":{},"realname":"作者"}],"pageInfo":{"count":2,"page":1,"total":1}}}"""
        assertEquals(nativeParseNotices(noticesBody).items, genParseNotices(noticesBody).items.map { it.toNative() })

        val membersBody = """{"code":0,"data":{"list":[{"uid":8,"realname":"李四","level":"管理员","class":"软工1班","college":"计算机","signName":"已签到"}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        assertEquals(nativeParseMembers(membersBody).items, genParseMembers(membersBody).items.map { it.toNative() })

        val signBody = """{"code":0,"data":{"isSignIn":1,"signInTime":"12:10","signInAddress":"图书馆","isSignOut":"0","isMidSign":1,"midSignList":[{"name":"中场","createdAt":"12:30"}],"multiSign":true,"multiSignOkCount":1,"multiSignCount":3}}"""
        assertEquals(nativeParseSignRecord(signBody), genParseSignRecord(signBody)?.toNative())

        val tribesBody = """{"code":0,"data":{"list":[{"id":2,"name":"读书会","typeName":"文体","college":"文学院","activeNum":"99"}],"pageInfo":{"count":1,"page":1,"total":1}}}"""
        assertEquals(nativeParseTribes(tribesBody).items, genParseTribes(tribesBody).items.map { it.toNative() })

        val tribeInfo = """{"code":0,"data":{"id":2,"name":"读书会","typeName":"文体","college":"文学院","intro":"<p>读书</p>","joinStatus":0}}"""
        val tribeJoin = """{"code":0,"data":{"id":5}}"""
        assertEquals(nativeParseTribeDetail(tribeInfo, tribeJoin), genParseTribeDetail(tribeInfo, tribeJoin)?.toNative())

        val statsBody = """{"code":0,"data":{"credit":"1.5","cx":"99","puAmount":"2"}}"""
        val todoBody = """{"code":0,"data":{"pageInfo":{"count":8}}}"""
        assertEquals(nativeParseStats(statsBody), genParseStats(statsBody).toNative())
        assertEquals(nativeParseTodoCount(todoBody), genParseTodoCount(todoBody))

        val sysBody = """{"code":0,"data":{"list":[{"code":"n1","title":"系统","content":"甲","createdAt":"2026-03-01 10:00:00","isRead":1}],"pageInfo":{"page":1,"total":2}}}"""
        val schBody = """{"code":0,"data":{"msgList":[{"id":9,"title":"校内","content":"乙","updatedAt":"2026-03-02 10:00:00"}],"pageInfo":{"page":1,"total":1}}}"""
        val nativeFeed = nativeMergeMessages(sysBody, schBody)
        val genFeedRes = genMergeMessages(sysBody, schBody)
        assertTrue(genFeedRes is PocketFeedResult.Ok)
        val genFeed = (genFeedRes as PocketFeedResult.Ok).feed
        assertEquals(nativeFeed.items, genFeed.items.map { it.toNative() })
        assertEquals(nativeFeed.more, genFeed.more)

        val entriesBody = """{"content":[{"name":"二课部落","code":"pu_organization","url":"https://class.pocketuni.net/#/tribe"},{"name":"校园生活","code":"CampusLife","url":"https://class.pocketuni.net/#/service"}]}"""
        assertEquals(nativeParseEntries(entriesBody), genParseEntries(entriesBody).map { it.toNative() })

        val (nStart, nEnd) = nativeMonthEpochRange(2026, 3)
        val gRange = genMonthEpochRange(2026, 3)
        assertEquals(nStart, gRange.startSec)
        assertEquals(nEnd, gRange.endSec)

        val items = listOf(
            NativeActivity(1, "甲", "", "2026-03-02 09:00:00", "", "", "", "", "", ""),
            NativeActivity(2, "乙", "", "2026-03-03 09:00:00", "", "", "", "", "", ""),
            NativeActivity(3, "跨月", "", "2026-02-28 23:00:00", "", "", "", "", "", ""),
        )
        val gItems = items.map { GenActivity(it.id, it.name, it.address, it.startTime, it.endTime, it.statusName, it.credit, it.puAmount, it.joinUserCount, it.allowUserCount) }
        assertEquals(nativeMarkedDaysInMonth(items, 2026, 3), genMarkedDaysInMonth(gItems, 2026, 3).toSet())
        assertEquals(nativeActivitiesOnDay(items, LocalDate.of(2026, 3, 2)), genActivitiesOnDay(gItems, 2026, 3, 2).map { it.toNative() })
    }

    @Test
    fun `generated credit recognition module works cleanly on Android`() {
        assertTrue(isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/form?formId=101"))
        assertFalse(isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/questionnaire"))
        assertEquals(14, creditAuditorModuleCode(1))
        assertEquals("https://img.pocketuni.net/pu/2026/cert.jpg", normalizeCreditUrl("pu/2026/cert.jpg"))

        val ov = parseCreditOverview(
            """{"code":0,"data":{"creditName":"素拓学分","laborCreditName":"劳动学分","laborNameShort":"劳动"}}""",
            """{"code":0,"data":{"list":[{"short":"labor","status":1},{"short":"young_marx","status":1}]}}""",
        )
        assertEquals(listOf(0, 1, 3), creditTabs(ov).map { it.code })
        assertEquals("劳动学分", creditLabel(ov, 1))

        val cats = parseCreditCategories("""{"code":0,"data":{"list":[{"id":1,"name":"<b>技能</b>","children":[{"id":12,"name":"组织","formList":[{"id":101,"name":"团学履历"}]}],"formList":[]}]}}""")
        assertEquals(1, filterCreditCategories(cats, "团学").size)
        assertTrue(filterCreditCategories(cats, "不存在").isEmpty())

        val page = parseCreditRecords("""{"code":0,"data":{"list":[{"id":5001,"formId":102,"name":"文明交通","categoryName":"技能","formName":"表彰"}],"pageInfo":{"page":1,"total":2,"count":15}}}""")
        assertEquals("技能-表彰", page.items.single().belongPath)

        val detail = parseCreditRecordDetail("""{"code":0,"data":{"id":5001,"formId":102,"status":0,"name":"文明交通","formOpt":[{"id":1,"name":"等级","type":3,"value":"院级","credit":"5"},{"id":2,"name":"日期","type":6,"value":"","timeRange":1796918400}],"auditInfo":[{"name":"张倩","statusName":"待审核","auditStep":"初审","AuditorTime":"2026-12-11 12:20:00"}]}}""")
        assertNotNull(detail)
        assertEquals(PocketCreditStatusTab.Pending, detail!!.status)
        assertEquals("院级（5）", detail.fields[0].valueText)
        assertEquals("2026-12-11", detail.fields[1].valueText)
        assertEquals("张倩", detail.auditSteps.single().auditorName)
        assertNull(parseCreditRecordDetail("""{"code":401,"message":"Please Login"}"""))
    }
}
