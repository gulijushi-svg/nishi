package com.fengkao.timetable.widget

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CustomCourse
import java.time.LocalDateTime
import org.junit.Assert.*
import org.junit.Test

class WidgetDataTest {
    private val monday = LocalDateTime.of(2026, 9, 7, 8, 20)
    private val lab = CustomCourse(
        name = "实验", dayOfWeek = 1, startPeriod = 1, endPeriod = 2,
        startWeek = 1, endWeek = 3, oddOnly = true,
    )
    private val settings = AppSettings(customCourses = listOf(lab))

    @Test fun customCourseCanBeActiveWithoutAnImportedTimetable() {
        val firstWeek = WidgetData.snapshot(null, settings, monday)
        assertEquals(WidgetStatus.Kind.IN_CLASS, firstWeek.status.kind)
        assertEquals(lab.toCourseBlock().stableKey, firstWeek.today.single().key)
        val secondWeek = WidgetData.snapshot(null, settings, monday.plusWeeks(1))
        assertTrue(secondWeek.today.isEmpty())
        assertEquals(WidgetStatus.Kind.NO_TODAY, secondWeek.status.kind)
    }

    @Test fun hiddenCoursesDoNotPromptForAnotherImport() {
        val course = lab.toCourseBlock()
        val schedule = CachedSchedule(2026, 1, courses = listOf(course))
        val snapshot = WidgetData.snapshot(schedule, AppSettings(hiddenCourses = setOf(course.stableKey)), monday)
        assertTrue(snapshot.today.isEmpty())
        assertEquals("课程已全部隐藏", snapshot.status.title)
        assertEquals("打开 App 同步课表", WidgetData.snapshot(null, AppSettings(), monday).status.title)
    }

    @Test fun vacationDoesNotTreatDatesBeforeTheTermAsWeekOne() {
        val schedule = CachedSchedule(2026, 1, courses = listOf(lab.toCourseBlock()))
        val snapshot = WidgetData.snapshot(schedule, AppSettings(), monday.minusWeeks(2))
        assertEquals(WidgetStatus.Kind.VACATION, snapshot.status.kind)
        assertTrue(snapshot.tomorrow.isEmpty())
        assertNull(snapshot.status.nextText)
    }
}
