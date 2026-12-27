package com.fengkao.timetable.ui

import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.schedule.ArrangeDragMode
import com.fengkao.timetable.ui.schedule.ArrangeSlot
import com.fengkao.timetable.ui.schedule.ArrangeState
import com.fengkao.timetable.ui.schedule.GridGesture
import com.fengkao.timetable.ui.schedule.computeCourseStatus
import com.fengkao.timetable.ui.stats.StatsCalculator
import com.fengkao.timetable.ui.theme.paletteMapForCourses
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

class Phase2UiFixesTest {

    private fun samplePeriods(): List<PeriodTime> = listOf(
        PeriodTime(1, 8, 0, 8, 45),
        PeriodTime(2, 8, 55, 9, 40),
        PeriodTime(3, 10, 0, 10, 45),
        PeriodTime(4, 10, 55, 11, 40),
        PeriodTime(5, 14, 0, 14, 45),
        PeriodTime(6, 14, 55, 15, 40),
        PeriodTime(7, 16, 0, 16, 45),
        PeriodTime(8, 16, 55, 17, 40),
        PeriodTime(9, 19, 0, 19, 45),
        PeriodTime(10, 19, 55, 20, 40),
        PeriodTime(11, 20, 50, 21, 35),
        PeriodTime(12, 21, 45, 22, 30),
        PeriodTime(13, 22, 35, 23, 20),
    )

    @Test fun statsUsesLessonCountsAndMergesAdjacentConsecutiveClasses() {
        val courses = listOf(
            CourseBlock("高等数学", "A101", "张", "", 1, 1, 2, listOf(1), "1"),
            CourseBlock("高等数学", "A101", "张", "", 1, 3, 4, listOf(1), "1"),
            CourseBlock("大学体育", "操场", "李", "", 2, 5, 6, listOf(1), "1"),
        )
        val bundle = StatsCalculator.compute(courses, week = 1, termWeeks = 18, pts = samplePeriods())
        // 2 early lessons out of 6 total = 33%
        assertEquals(33, bundle.earlyPercent)
        assertEquals("中度受害者", bundle.earlyLevel)
        // Periods 1-2 and 3-4 of same course on same day merge into one 4-period block.
        assertEquals(4, bundle.maxConsecutive)
        assertEquals(2, bundle.consecutiveCount)
    }

    @Test fun statsReportsNoEarlyMorningLevelWhenZero() {
        val courses = listOf(
            CourseBlock("英语", "B202", "王", "", 1, 5, 6, listOf(1), "1"),
        )
        val bundle = StatsCalculator.compute(courses, week = 1, termWeeks = 18, pts = samplePeriods())
        assertEquals(0, bundle.earlyCount)
        assertEquals(0, bundle.earlyPercent)
        assertEquals("无早八", bundle.earlyLevel)
    }

    @Test fun statsHealthIndexHandlesEmptyPeriodsWithoutNegativeClockText() {
        val courses = listOf(
            CourseBlock("未知节次", "", "", "", 1, 20, 21, listOf(1), "1"),
        )
        val health = StatsCalculator.healthIndex(courses, week = 1, pts = emptyList(), weekDays = 5)
        assertFalse(health.advice.contains("-"))
    }

    @Test fun arrangeResizeDoesNotDriftAcrossConsecutiveDragEvents() {
        val state = ArrangeState(
            courses = emptyList(),
            termWeeks = 18,
            prefillSlots = listOf(ArrangeSlot(day = 1, start = 3, end = 6)),
        )
        state.onGesture(GridGesture.Down(day = 1, period = 6, index = 0, mode = ArrangeDragMode.BOTTOM))
        state.onGesture(GridGesture.Drag(day = 1, period = 7))
        state.onGesture(GridGesture.Drag(day = 1, period = 8))
        state.onGesture(GridGesture.Drag(day = 1, period = 13))
        assertEquals(ArrangeSlot(1, 3, 13), state.active)
        state.onGesture(GridGesture.Drag(day = 1, period = 5))
        assertEquals(ArrangeSlot(1, 3, 5), state.active)

        state.onGesture(GridGesture.Down(day = 1, period = 3, index = 0, mode = ArrangeDragMode.TOP))
        state.onGesture(GridGesture.Drag(day = 1, period = 2))
        state.onGesture(GridGesture.Drag(day = 1, period = 1))
        assertEquals(ArrangeSlot(1, 1, 5), state.active)
        state.onGesture(GridGesture.Drag(day = 1, period = 4))
        assertEquals(ArrangeSlot(1, 4, 5), state.active)
    }

    @Test fun computeCourseStatusSkipsPreTermDaysAndUnmappedEndPeriods() {
        val termStart = LocalDate.of(2026, 9, 7)
        val courses = listOf(
            CourseBlock("越界课程", "A101", "", "", 1, 1, 99, listOf(1), "1"),
            CourseBlock("正常课程", "B202", "", "", 2, 1, 2, listOf(1), "1"),
        )
        val beforeTerm = computeCourseStatus(
            courses = courses,
            hidden = emptySet(),
            today = LocalDate.of(2026, 9, 4),
            now = LocalTime.of(10, 0),
            termStart = termStart,
            termWeeks = 18,
            pts = samplePeriods(),
        )
        assertNotNull(beforeTerm)
        assertEquals("正常课程", beforeTerm?.name)
        assertFalse(beforeTerm?.timeText.orEmpty().contains("null"))

        val unmappedOnly = computeCourseStatus(
            courses = listOf(CourseBlock("越界课程", "A101", "", "", 1, 1, 99, listOf(1), "1")),
            hidden = emptySet(),
            today = LocalDate.of(2026, 9, 7),
            now = LocalTime.of(7, 0),
            termStart = termStart,
            termWeeks = 18,
            pts = samplePeriods(),
        )
        assertNotNull(unmappedOnly)
        assertEquals("今日课程已结束", unmappedOnly?.title)
    }

    @Test fun paletteMapForCoursesSeparatesSameWeekCourses() {
        val courses = listOf(
            CourseBlock("A", "", "", "", 1, 1, 2, listOf(1, 2), "1-2"),
            CourseBlock("B", "", "", "", 2, 1, 2, listOf(2, 3), "2-3"),
            CourseBlock("C", "", "", "", 3, 1, 2, listOf(1, 3), "1,3"),
        )
        val map = paletteMapForCourses(courses)
        assertEquals(3, map.values.toSet().size)
        assertNull(map["D"])
        assertTrue(map.containsKey("A"))
    }
}
