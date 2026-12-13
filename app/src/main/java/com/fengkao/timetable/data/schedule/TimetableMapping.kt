package com.fengkao.timetable.data.schedule

import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.StudentInfo
import com.fengkao.timetable.data.xuexitong.XuexitongTimetable
import com.fengkao.timetable.data.xuexitong.compressWeeks

internal fun XuexitongTimetable.academicTerm(fallback: TermSpec): TermSpec {
    val year = Regex("""(\d{4})""").find(schoolYear)?.value?.toIntOrNull()
        ?: fallback.xnm
    val termNumber = Regex("""\d+""").find(semester)?.value?.toIntOrNull()
        ?.takeIf { it in 1..3 }
        ?: fallback.term
    return TermSpec(year, termNumber)
}

internal fun XuexitongTimetable.toSchedule(
    studentId: String,
    term: TermSpec,
    now: Long,
): CachedSchedule {
    val courses = lessons.mapNotNull { lesson ->
        val weeks = lesson.weeks.filter { it > 0 }.sorted()
        if (lesson.name.isBlank() || lesson.dayOfWeek !in 1..7 ||
            lesson.beginNumber < 1 || weeks.isEmpty()
        ) return@mapNotNull null
        val end = (lesson.beginNumber + lesson.length - 1).coerceAtLeast(lesson.beginNumber)
        CourseBlock(
            name = lesson.name,
            place = lesson.location,
            teacher = lesson.teacher,
            campus = "",
            dayOfWeek = lesson.dayOfWeek,
            startPeriod = lesson.beginNumber,
            endPeriod = end,
            weeks = weeks,
            weeksText = compressWeeks(weeks),
            className = className,
        )
    }
    return CachedSchedule(
        xnm = term.xnm,
        term = term.term,
        fetchedAt = now,
        student = StudentInfo(
            name = userName,
            studentId = studentId,
            className = className,
        ),
        courses = courses,
    )
}
