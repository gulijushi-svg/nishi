package com.fengkao.timetable.ui.stats

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CustomCourse
import com.fengkao.timetable.data.schedule.CourseResolver
import com.fengkao.timetable.ui.schedule.indexCoursesByWeek
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class StatsCoursesTest {
    private val lab = CustomCourse(
        name = "实验", dayOfWeek = 2, startPeriod = 3, endPeriod = 4,
        startWeek = 1, endWeek = 4, oddOnly = true,
    )

    @Test fun weeklyTotalsMatchTheGridWithCustomAndHiddenCourses() {
        val hidden = lab.copy(name = "研讨", dayOfWeek = 1, oddOnly = false).toCourseBlock()
        val schedule = CachedSchedule(courses = listOf(hidden))
        val settings = AppSettings(
            customCourses = listOf(lab), hiddenCourses = setOf(hidden.stableKey), termWeeks = 4,
        )
        val index = indexCoursesByWeek(CourseResolver.merged(schedule, settings), settings.hiddenCourses, 4)
        val courses = CourseResolver.visible(schedule, settings)
        val first = StatsCalculator.compute(courses, 1, 4, settings.periodTimes())
        assertEquals(index.courses(1), first.weekCourses)
        assertEquals(listOf(0, 2, 0, 0, 0, 0, 0), first.dailyLessons)
        val second = StatsCalculator.compute(courses, 2, 4, settings.periodTimes())
        assertFalse(second.hasData)
        assertEquals(index.courses(2), second.weekCourses)
        val progress = StatsCalculator.semesterProgress(courses, 2, 4)
        assertEquals(4, progress.totalLessons)
        assertEquals(2, progress.doneLessons)
    }

    @Test fun invalidStoredWeekdaysStayReadableAndDoNotCountAsOccupiedTime() {
        assertEquals("周一", busyDayLabel(1))
        assertEquals("周日", busyDayLabel(7))
        assertEquals("星期无效", busyDayLabel(0))
        assertEquals("星期无效", busyDayLabel(9))
        val periods = AppSettings().periodTimes()
        val invalid = com.fengkao.timetable.data.model.BusyBlock(1, "例会", 10, 600, 720)
        val expected = StatsCalculator.freeBlockAnalysis(emptyList(), 1, periods, 7)
        assertEquals(expected, StatsCalculator.freeBlockAnalysis(emptyList(), 1, periods, 7, listOf(invalid)))
    }
}
