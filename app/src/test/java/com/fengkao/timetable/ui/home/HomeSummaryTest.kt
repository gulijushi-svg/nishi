package com.fengkao.timetable.ui.home

import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.defaultPeriodTimes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

class HomeSummaryTest {
    private val today = LocalDate.of(2026, 12, 31)
    private val periods = defaultPeriodTimes()
    private val course = CourseBlock("高数", "明理楼", "", "", 4, 1, 2, listOf(1), "1")

    @Test fun emptyDataIsNotMistakenForAFreeDay() {
        assertEquals("暂未添加课表", homeDayTitle(0, hasTimetable = false, syncing = false))
        assertEquals("正在同步课表", homeDayTitle(0, hasTimetable = false, syncing = true))
        assertEquals("今天没有课", homeDayTitle(0, hasTimetable = true, syncing = false))
        assertEquals("今天有 1 堂课", homeDayTitle(1, hasTimetable = true, syncing = true))
    }

    @Test fun currentCourseIncludesStartAndExcludesEnd() {
        val courses = listOf(course)
        assertNull(currentHomeCourse(courses, periods, LocalTime.of(8, 9, 59)))
        assertEquals(course, currentHomeCourse(courses, periods, LocalTime.of(8, 10)))
        assertEquals(course, currentHomeCourse(courses, periods, LocalTime.of(9, 49, 59)))
        assertNull(currentHomeCourse(courses, periods, LocalTime.of(9, 50)))
    }

    @Test fun touchingPeriodsSwitchWithoutOverlapping() {
        val earlier = course.copy(startPeriod = 5, endPeriod = 5)
        val later = course.copy(startPeriod = 6, endPeriod = 6)
        assertEquals(later, currentHomeCourse(listOf(earlier, later), periods, LocalTime.of(13, 5)))
    }

    @Test fun tomorrowAcrossNewYearShowsRangeAndRoom() {
        val expected = "明天 · ${periods.first().startText()}–${periods[1].endText()} · 明理楼"
        assertEquals(expected, homeCourseDetails(course, today.plusDays(1), today, periods))
    }

    @Test fun missingTimingsFallBackToPeriodNumbersAndNoDanglingSeparator() {
        val unknown = course.copy(place = "   ", endPeriod = 20)
        assertNull(currentHomeCourse(listOf(unknown), periods, LocalTime.of(8, 20)))
        assertEquals("今天 · 第1–20节", homeCourseDetails(unknown, today, today, periods))
    }

    @Test fun shortcutsRespectAvailableWidthAndTextScaling() {
        assertEquals(2, homeShortcutColumns(320f, 1f))
        assertEquals(1, homeShortcutColumns(275f, 1f))
        assertEquals(1, homeShortcutColumns(300f, 1.3f))
        assertEquals(2, homeShortcutColumns(400f, 1.3f))
        assertEquals(1, homeShortcutColumns(400f, 1.5f))
    }
}
