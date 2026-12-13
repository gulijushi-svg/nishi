package com.fengkao.timetable.data.schedule

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.CustomCourse
import org.junit.Assert.assertEquals
import org.junit.Test

class CourseResolverTest {
    private val lecture = CourseBlock("数学", "", "", "", 1, 1, 2, listOf(1, 2), "")
    private val lab = CustomCourse("实验", dayOfWeek = 2, startPeriod = 3, endPeriod = 4,
        startWeek = 1, endWeek = 4, oddOnly = true)
    private val schedule = CachedSchedule(courses = listOf(lecture))

    @Test fun visibleCoursesRespectWeekParityAndLeaveSourceUntouched() {
        val settings = AppSettings(customCourses = listOf(lab), hiddenCourses = setOf(lecture.stableKey))
        assertEquals(listOf(lecture, lab.toCourseBlock()), CourseResolver.merged(schedule, settings))
        assertEquals(listOf(1, 3), CourseResolver.visible(schedule, settings).single().weeks)
        assertEquals(listOf(lecture), schedule.courses)
    }

    @Test fun customCoursesCanBeDisplayedAndHiddenWithoutAnImport() {
        val settings = AppSettings(customCourses = listOf(lab))
        val course = CourseResolver.visible(null, settings).single()
        assertEquals(lab.name, course.name)
        val hidden = settings.copy(hiddenCourses = setOf(course.stableKey))
        assertEquals(emptyList<CourseBlock>(), CourseResolver.visible(null, hidden))
    }
}
