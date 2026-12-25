package com.fengkao.timetable.data

import com.fengkao.timetable.data.electricity.ElectricityBuildingSearch
import com.fengkao.timetable.data.grades.GradeParser
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.schedule.WebScheduleParser
import com.fengkao.timetable.data.update.UpdateChecker
import com.fengkao.timetable.data.xuexitong.ChangeKind
import com.fengkao.timetable.data.xuexitong.NoticeCategory
import com.fengkao.timetable.data.xuexitong.NoticeExtract
import com.fengkao.timetable.data.xuexitong.NoticeFormat
import com.fengkao.timetable.data.xuexitong.XuexitongNotice
import com.fengkao.timetable.widget.WidgetText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class Phase1CoreFixesTest {

    @Test fun updateCheckerNormalizesBothVersions() {
        assertTrue(UpdateChecker.isNewer("v1.3.4", "1.3.3-test"))
        assertTrue(UpdateChecker.isNewer("1.4.0-rc1", "1.3.3-pickup-test"))
        assertFalse(UpdateChecker.isNewer("1.3.3", "1.3.3-test"))
        assertFalse(UpdateChecker.isNewer("1.3.2", "1.3.3-test"))
    }

    @Test fun electricityChineseNumerals21To99NormalizeProperly() {
        assertEquals("21#", ElectricityBuildingSearch.normalize("二十一号楼"))
        assertEquals("23#", ElectricityBuildingSearch.normalize("二十三号楼"))
        assertEquals("35#", ElectricityBuildingSearch.normalize("三十五号楼"))
        assertEquals("99#", ElectricityBuildingSearch.normalize("九十九号楼"))
        assertEquals("20#", ElectricityBuildingSearch.normalize("二十号楼"))
        assertEquals("13#", ElectricityBuildingSearch.normalize("十三号楼"))
        assertEquals("10#", ElectricityBuildingSearch.normalize("十号楼"))
        assertTrue(ElectricityBuildingSearch.matches("西区二十一号楼", "西校区", "21号楼"))
    }

    @Test fun gradeParserHtmlPreservesSummerTerm3() {
        val html = """
            <table>
              <tr><th>课程名称</th><th>成绩</th><th>学分</th></tr>
              <tr><td>暑期实践</td><td>95</td><td>2.0</td></tr>
            </table>
        """.trimIndent()
        val snap = GradeParser.parseHtml(html, 2025, 3)
        assertEquals(3, snap?.term)
    }

    @Test fun noticeExtractFixesNextWeekAndPeriod11To13() {
        val zone = ZoneId.of("Asia/Shanghai")
        // Friday 2026-12-25: "下周一" must be 2026-12-28 (+3 days), not 2027-01-04 (+10 days).
        val friday = ZonedDateTime.of(2026, 12, 25, 10, 0, 0, 0, zone)
        val notice = XuexitongNotice(
            id = "n1",
            title = "调课通知",
            content = "课程名称：编译原理\n调整到下周一11节，地点明科楼101",
            timeMillis = friday.toInstant().toEpochMilli(),
            category = NoticeCategory.ANNOUNCEMENT,
        )
        val changes = NoticeExtract.buildChanges(listOf(notice), friday)
        assertEquals(1, changes.size)
        val change = changes.single()
        assertEquals(ChangeKind.MOVE, change.kind)
        assertEquals(LocalDate.of(2026, 12, 28), change.toDate)
        assertEquals(11, change.toStartPeriod)
        assertEquals(11, change.toEndPeriod)
    }

    @Test fun noticeFormatParsesDateOnlyPatterns() {
        val zone = ZoneId.of("Asia/Shanghai")
        val now = ZonedDateTime.of(2026, 12, 25, 10, 0, 0, 0, zone)
        assertTrue(NoticeFormat.parseTime("2026-12-20", now) > 0L)
        assertTrue(NoticeFormat.parseTime("2026/12/20", now) > 0L)
        assertTrue(NoticeFormat.parseTime("12-20", now) > 0L)
        assertTrue(NoticeFormat.parseTime("12/20", now) > 0L)
        assertTrue(NoticeFormat.parseTime("12月20日", now) > 0L)
    }

    @Test fun widgetTextStripsLenticularBrackets() {
        assertEquals("高等数学", WidgetText.cleanName("高等数学【A班】"))
        assertEquals("大学英语", WidgetText.cleanName("大学英语（听说）"))
    }

    @Test fun webScheduleParserHandlesSingleZeroPaddedAndFullWidthOddEven() {
        val json = org.json.JSONObject(
            """{"xnm":2026,"xqm":"3","data":{"kbList":[{"kcmc":"算法","xqj":"1","jcs":"01","zcd":"1-5周（单）","cdmc":"A101","xm":"王"}]}}"""
        )
        val parsed = WebScheduleParser.parse(json)
        val block = parsed?.courses?.single()
        assertEquals(1, block?.startPeriod)
        assertEquals(1, block?.endPeriod)
        assertEquals(listOf(1, 3, 5), block?.weeks)
    }
}
