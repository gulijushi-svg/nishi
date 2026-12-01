package com.fengkao.timetable

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.local.normalizeAcademicBaseUrl
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.computeNextTabState
import com.fengkao.timetable.ui.schedule.indexNextCourseDates
import com.fengkao.timetable.ui.schedule.nextCourseAfter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

class ReviewFixesTest {

    @Test
    fun academicHostWhitelistRejectsUntrustedHostsAndHttp() {
        assertEquals(DEFAULT_BASE_URL, normalizeAcademicBaseUrl("https://jwgl.zznu.edu.cn"))
        assertEquals(DEFAULT_BASE_URL, normalizeAcademicBaseUrl("https://jwgl.zznu.edu.cn/jwglxt/"))
        assertEquals(DEFAULT_BASE_URL, normalizeAcademicBaseUrl("http://jwgl.zznu.edu.cn"))
        assertEquals(DEFAULT_BASE_URL, normalizeAcademicBaseUrl("https://evil.example.com/jwglxt"))
        assertEquals(DEFAULT_BASE_URL, normalizeAcademicBaseUrl(""))
    }

    @Test
    fun rememberPasswordDefaultsToFalse() {
        assertFalse(AppSettings().rememberPassword)
    }

    @Test
    fun tabResetOnlyIncrementsWhenReselectingActiveTab() {
        val (t1, v1, r1) = computeNextTabState(
            currentTab = 0,
            visitedTabs = setOf(0),
            resetVersions = emptyMap(),
            targetIndex = 1,
        )
        assertEquals(1, t1)
        assertEquals(setOf(0, 1), v1)
        assertEquals(emptyMap<Int, Int>(), r1)

        val (t2, v2, r2) = computeNextTabState(t1, v1, r1, targetIndex = 0)
        assertEquals(0, t2)
        assertEquals(setOf(0, 1), v2)
        assertEquals(emptyMap<Int, Int>(), r2)

        val (t3, v3, r3) = computeNextTabState(t2, v2, r2, targetIndex = 0)
        assertEquals(0, t3)
        assertEquals(setOf(0, 1), v3)
        assertEquals(mapOf(0 to 1), r3)
    }

    @Test
    fun nextCourseAfterAdvancesWhenClassStarts() {
        val today = LocalDate.of(2026, 12, 1)
        val course = CourseBlock(
            name = "离散数学",
            place = "明理楼 201",
            teacher = "张老师",
            campus = "",
            dayOfWeek = 2,
            startPeriod = 1,
            endPeriod = 2,
            weeks = listOf(1),
            weeksText = "1周",
        )
        val occurrences = mapOf(today to listOf(course))
        val periods = listOf(PeriodTime(1, 8, 0, 8, 45), PeriodTime(2, 8, 55, 9, 40))

        val beforeStart = nextCourseAfter(occurrences, periods, LocalDateTime.of(2026, 12, 1, 7, 59))
        assertEquals("离散数学", beforeStart?.course?.name)

        val atStart = nextCourseAfter(occurrences, periods, LocalDateTime.of(2026, 12, 1, 8, 0))
        assertNull(atStart)
    }

    @Test
    fun indexNextCourseDatesPicksEarliestUpcomingOrFallback() {
        val c1 = CourseBlock("高数", "A1", "T1", "", 1, 1, 2, listOf(1, 2), "1-2周")
        val c2 = CourseBlock("英语", "B2", "T2", "", 3, 3, 4, listOf(1), "1周")
        val today = LocalDate.of(2026, 12, 5)
        val occurrences = mapOf(
            LocalDate.of(2026, 12, 1) to listOf(c1, c2),
            LocalDate.of(2026, 12, 8) to listOf(c1),
        )
        val index = indexNextCourseDates(occurrences, today)
        assertEquals(LocalDate.of(2026, 12, 8), index[c1.stableKey])
        assertEquals(LocalDate.of(2026, 12, 1), index[c2.stableKey])
    }
}
