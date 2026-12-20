package com.fengkao.timetable.widget

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.CustomCourse
import com.fengkao.timetable.data.model.PeriodTime
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

class WidgetDataTest {
    private val start = LocalDate.of(2026, 9, 7) // 周一
    private val settings = AppSettings(
        termStartEpochDay = start.toEpochDay(), termStartXnm = 2026, termStartTerm = 1, termWeeks = 18,
    )
    private val first = CourseBlock("数学", "明科楼1309", "", "", 1, 1, 2, listOf(1), "1")
    private fun schedule(vararg courses: CourseBlock) = CachedSchedule(2026, 1, courses = courses.toList())

    @Test fun unconfiguredIsNotAnEmptyDayOrVacation() {
        val now = start.atTime(6, 15)
        val empty = WidgetData.snapshot(null, settings, now)
        assertEquals(WidgetStatus.NO_DATA, empty.status)
        assertNull(empty.refreshAt())
        assertEquals(WidgetStatus.NO_TODAY, WidgetData.snapshot(schedule(), settings, now).status)
        val after = WidgetData.snapshot(schedule(first), settings, now.plusWeeks(18))
        assertEquals(WidgetStatus.AFTER_TERM, after.status)
        assertNull(after.week)
        assertNull(after.focus)
    }

    @Test fun preTermDoesNotInventWeekOneOrMislabelTheNextDate() {
        val snap = WidgetData.snapshot(schedule(first), settings, start.minusDays(8).atTime(7, 0))
        assertEquals(WidgetStatus.BEFORE_TERM, snap.status)
        assertEquals(start, snap.date)
        assertEquals("9/7", snap.dateLabel)
        assertEquals(1, snap.week)
        assertEquals("数学", snap.focus?.displayName)
        assertNull(snap.minutes)
        assertEquals(start.minusDays(7).atStartOfDay(), snap.refreshAt())
    }

    @Test fun customOnlyCourseRespectsOddWeeksAndHiddenKeys() {
        val custom = CustomCourse("物理（实验）", dayOfWeek = 1, startPeriod = 1, endPeriod = 2,
            startWeek = 1, endWeek = 6, oddOnly = true)
        val customSettings = settings.copy(
            customCourses = listOf(custom), nameOverrides = mapOf("物理" to "物实"),
        )
        val now = start.plusWeeks(1).atTime(7, 0)
        val snap = WidgetData.snapshot(null, customSettings, now)
        assertEquals(WidgetStatus.NO_TODAY, snap.status)
        assertEquals(start.plusWeeks(2), snap.date)
        assertEquals("物实", snap.focus?.displayName)
        assertEquals("9/21", snap.dateLabel)
        val hidden = customSettings.copy(hiddenCourses = setOf(custom.toCourseBlock().stableKey))
        assertNull(WidgetData.snapshot(null, hidden, now).focus)
    }

    @Test fun intervalIsStartInclusiveEndExclusiveEvenForAdjacentClasses() {
        val next = first.copy(name = "英语", startPeriod = 3, endPeriod = 3)
        val periods = listOf(
            PeriodTime(1, 8, 15, 8, 45), PeriodTime(2, 8, 55, 9, 30), PeriodTime(3, 9, 30, 10, 15),
        )
        fun at(time: LocalTime) = WidgetData.snapshot(schedule(first, next), settings, start.atTime(time), periods)
        assertEquals(WidgetStatus.ACTIVE, at(LocalTime.of(8, 15)).status)
        assertEquals(1L, at(LocalTime.of(9, 30).minusNanos(1)).minutes)
        val boundary = at(LocalTime.of(9, 30))
        assertEquals("英语", boundary.focus?.name)
        assertEquals(45L, boundary.minutes)
        assertEquals(WidgetStatus.DAY_OVER, at(LocalTime.of(10, 15)).status)
    }

    @Test fun betweenClassesUsesTheNextRoomAndSchedulesTheSoonBoundary() {
        val next = first.copy(name = "写作", place = "C305", startPeriod = 7, endPeriod = 8)
        val courses = schedule(first, next)
        val snap = WidgetData.snapshot(courses, settings, start.atTime(9, 50))
        assertEquals(WidgetStatus.GAP, snap.status)
        assertEquals("C305", snap.focus?.place)
        assertEquals(start.atTime(13, 50), snap.refreshAt())
        val soon = WidgetData.snapshot(courses, settings, start.atTime(13, 50, 42))
        assertEquals(WidgetStatus.SOON, soon.status)
        assertEquals(20L, soon.minutes)
        assertEquals(start.atTime(13, 51), soon.refreshAt())
    }

    @Test fun dayOverFindsNextRealDayAndRollsAtMidnight() {
        val future = first.copy(name = "地理", dayOfWeek = 3)
        val courses = schedule(first, future)
        val snap = WidgetData.snapshot(courses, settings, start.atTime(23, 59, 59))
        assertEquals(WidgetStatus.DAY_OVER, snap.status)
        assertEquals("后天", snap.dateLabel)
        assertEquals("地理", snap.focus?.name)
        assertEquals(start.plusDays(1).atStartOfDay(), snap.refreshAt())
        val next = WidgetData.snapshot(courses, settings, snap.refreshAt()!!)
        assertEquals(WidgetStatus.NO_TODAY, next.status)
        assertEquals("明天", next.dateLabel)
        assertEquals(next.date, snap.date)
        assertEquals(WidgetStatus.NEXT, WidgetData.snapshot(courses, settings, next.date.atStartOfDay()).status)
    }

    @Test fun invalidSlotsAndHiddenCoursesCannotDisplaceTheFirstValidCourse() {
        val invalid = first.copy(name = "无效", startPeriod = 0, endPeriod = 1)
        val next = first.copy(name = "英语", dayOfWeek = 5)
        val snap = WidgetData.snapshot(schedule(invalid, first, next), settings.copy(hiddenCourses = setOf(first.stableKey)),
            start.atTime(7, 0))
        assertEquals("英语", snap.focus?.name)
        assertEquals("9/11", snap.dateLabel)
    }

    @Test fun longDaysKeepFocusInTheVisibleWindowEvenOnATinyHost() {
        val all = schedule(*(1..8).map { first.copy(name = "第$it", startPeriod = it, endPeriod = it) }.toTypedArray())
        val snap = WidgetData.snapshot(all, settings, start.atTime(12, 30))
        assertEquals("第5", snap.visibleCourses(1).single().name)
        assertEquals(listOf("第5", "第6", "第7"), snap.visibleCourses(3).map { it.name })
        val over = WidgetData.snapshot(all, settings, start.atTime(21, 0))
        assertNull(over.focus)
        assertEquals("第8", over.visibleCourses(1).single().name)
    }
}
