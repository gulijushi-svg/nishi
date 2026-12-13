package com.fengkao.timetable.data.schedule

import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.xuexitong.XuexitongLesson
import com.fengkao.timetable.data.xuexitong.XuexitongTimetable
import org.junit.Assert.assertEquals
import org.junit.Test

class TimetableMappingTest {
    private val fallback = TermSpec(2025, 2)

    @Test fun missingOrUnsupportedSemesterUsesTheCurrentTerm() {
        assertEquals(fallback, XuexitongTimetable().academicTerm(fallback))
        assertEquals(fallback, XuexitongTimetable(semester = "第9学期").academicTerm(fallback))
        val parsed = XuexitongTimetable(schoolYear = "2026-2027", semester = "第1学期")
        assertEquals(TermSpec(2026, 1), parsed.academicTerm(fallback))
    }

    @Test fun convertsOnlyUsableLessonsAndPreservesStudentAndWeekData() {
        val lesson = XuexitongLesson(
            name = "高等数学", location = "教室", teacher = "张老师",
            dayOfWeek = 4, beginNumber = 3, length = 2, weeks = setOf(5, 1, 0, 2, -1),
        )
        val timetable = XuexitongTimetable(
            userName = "测试", className = "一班",
            lessons = listOf(
                lesson, lesson.copy(name = " "), lesson.copy(beginNumber = 0),
                lesson.copy(dayOfWeek = 8), lesson.copy(weeks = setOf(0)),
            ),
        )
        val schedule = timetable.toSchedule("student", fallback, 100L)
        assertEquals(2025, schedule.xnm)
        assertEquals(2, schedule.term)
        assertEquals(100L, schedule.fetchedAt)
        assertEquals("student", schedule.student.studentId)
        assertEquals("测试", schedule.student.name)
        val result = schedule.courses.single()
        assertEquals("一班", result.className)
        assertEquals(3, result.startPeriod)
        assertEquals(4, result.endPeriod)
        assertEquals(listOf(1, 2, 5), result.weeks)
        assertEquals("1-2,5", result.weeksText)
    }
}
