package com.fengkao.timetable.data.schedule

import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock

object CourseResolver {
    fun merged(schedule: CachedSchedule?, settings: AppSettings): List<CourseBlock> {
        val imported = schedule?.courses.orEmpty()
        if (settings.customCourses.isEmpty()) return imported
        return imported + settings.customCourses.map { it.toCourseBlock() }
    }

    fun visible(schedule: CachedSchedule?, settings: AppSettings): List<CourseBlock> =
        visible(merged(schedule, settings), settings.hiddenCourses)

    fun visible(courses: List<CourseBlock>, hidden: Set<String>): List<CourseBlock> =
        if (hidden.isEmpty()) courses else courses.filterNot { it.stableKey in hidden }
}
