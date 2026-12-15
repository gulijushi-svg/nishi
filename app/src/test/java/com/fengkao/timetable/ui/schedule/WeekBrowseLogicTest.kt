package com.fengkao.timetable.ui.schedule

import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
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

    @Test fun searchDatesAreIndependentOfWeekOrderingAndRefreshAtMidnight() {
        val today = LocalDate.of(2026, 12, 31)
        val recurring = course("算法")
        val past = course("结课")
        val occurrences = linkedMapOf(
            today.minusWeeks(2) to listOf(recurring, past),
            today.plusWeeks(3) to listOf(recurring),
            today.plusWeeks(1) to listOf(recurring),
            today to listOf(recurring),
        )

        assertEquals(
            mapOf(recurring.stableKey to today, past.stableKey to today.minusWeeks(2)),
            agendaSearchDates(occurrences, today),
        )
        assertEquals(today.plusWeeks(1), agendaSearchDates(occurrences, today.plusDays(1))[recurring.stableKey])
        assertTrue(agendaSearchDates(emptyMap(), today).isEmpty())
    }

    @Test fun nextClassSkipsAlreadyStartedAndEmptyDaysWithoutSortingTheTerm() {
        val today = LocalDate.of(2026, 12, 31)
        val periods = listOf(PeriodTime(1, 8, 0, 8, 45), PeriodTime(2, 9, 0, 9, 45))
        val started = course("A")
        val later = course("B", start = 2)
        val next = course("C")
        val occurrences = linkedMapOf(
            today.plusDays(6) to listOf(started),
            today.plusDays(1) to emptyList(),
            today.plusDays(2) to listOf(course("D"), next),
            today to listOf(later, started),
        )

        assertEquals(DatedCourse(today, later), nextCourseAfter(occurrences, periods, today.atTime(8, 0)))
        assertEquals(DatedCourse(today.plusDays(2), next), nextCourseAfter(occurrences, periods, today.atTime(9, 0)))
        assertEquals(null, nextCourseAfter(occurrences, periods, today.plusDays(7).atStartOfDay()))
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
