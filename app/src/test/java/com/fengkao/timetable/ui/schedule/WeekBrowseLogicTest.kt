package com.fengkao.timetable.ui.schedule

import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class WeekBrowseLogicTest {
    @Test fun crossMonthRangeUsesTheCalendarTitle() {
        assertEquals(
            "12月28日—1月3日",
            weekRangeTitle(LocalDate.of(2026, 12, 28), LocalDate.of(2027, 1, 3)),
        )
    }

    @Test fun sameMonthRangeKeepsBothDates() {
        assertEquals(
            "12月7日—12月13日",
            weekRangeTitle(LocalDate.of(2026, 12, 7), LocalDate.of(2026, 12, 13)),
        )
    }

    @Test fun shiftingWeeksKeepsTheWeekday() {
        val thursday = LocalDate.of(2026, 12, 31)
        val nextMonday = LocalDate.of(2027, 1, 4)
        assertEquals(LocalDate.of(2027, 1, 7), shiftWeekday(thursday, nextMonday))
    }

    @Test fun weekIndexReadsOnlyTheRequestedWeek() {
        val early = course("早课", weeks = (1..16).toList())
        val late = course("晚课", day = 5, start = 10, end = 11, weeks = (3..12).toList())
        val index = indexCoursesByWeek(listOf(early, late), emptySet(), 18)
        assertEquals(listOf("早课"), index.courses(1).map { it.name })
        assertEquals(listOf("早课", "晚课"), index.courses(11).map { it.name })
        assertTrue(index.courses(17).isEmpty())
        assertTrue(index.courses(18).isEmpty())
    }

    @Test fun addingACourseShowsUpInAFreshIndex() {
        val before = indexCoursesByWeek(listOf(course("高等数学")), emptySet(), 18)
        val added = course("新增研讨", day = 3)
        val after = indexCoursesByWeek(listOf(course("高等数学"), added), emptySet(), 18)
        assertTrue(before.courses(6).none { it.name == "新增研讨" })
        assertTrue(after.courses(6).any { it.name == "新增研讨" })
    }

    @Test fun hiddenCourseStaysOutOfTheIndex() {
        val hidden = course("隐藏课")
        val index = indexCoursesByWeek(listOf(hidden), setOf(hidden.stableKey), 18)
        assertTrue(index.courses(4).isEmpty())
    }

    @Test fun overlappingCoursesClusterAndSeparateOnesDoNot() {
        val morning = course("高等数学", start = 1, end = 2)
        val clash = course("线性代数", start = 2, end = 3)
        val afternoon = course("数据结构", start = 6, end = 7)
        val groups = clusterDayCourses(listOf(afternoon, clash, morning))
        assertEquals(2, groups.size)
        assertEquals(listOf("高等数学", "线性代数"), groups[0].map { it.name })
        assertEquals(listOf("数据结构"), groups[1].map { it.name })
    }

    @Test fun fiveForwardAndFiveBackKeepTheLastWeek() {
        var week = 11
        repeat(5) { week = TermCalculator.clampWeek(week + 1, 18) }
        assertEquals(16, week)
        repeat(5) { week = TermCalculator.clampWeek(week - 1, 18) }
        assertEquals(11, week)
    }

    private fun course(
        name: String,
        day: Int = 1,
        start: Int = 1,
        end: Int = 2,
        weeks: List<Int> = (1..16).toList(),
    ) = CourseBlock(
        name = name,
        place = "明理楼 A-201",
        teacher = "陈立群",
        campus = "东校区",
        dayOfWeek = day,
        startPeriod = start,
        endPeriod = end,
        weeks = weeks,
        weeksText = "1-16周",
    )
}
