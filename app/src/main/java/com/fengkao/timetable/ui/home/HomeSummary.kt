package com.fengkao.timetable.ui.home

import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import java.time.LocalDate
import java.time.LocalTime

/** 不把未取得课表误报成空闲日；手动添加的课也算有效数据。 */
internal fun homeDayTitle(count: Int, hasTimetable: Boolean, syncing: Boolean): String = when {
    count > 0 -> "今天有 $count 堂课"
    hasTimetable -> "今天没有课"
    syncing -> "正在同步课表"
    else -> "暂未添加课表"
}

/** 上课时刻包含在内，下课时刻不包含；两节连排时不重复计算相邻课。 */
internal fun currentHomeCourse(
    courses: List<CourseBlock>,
    periods: List<PeriodTime>,
    now: LocalTime,
): CourseBlock? {
    val minutes = now.hour * 60 + now.minute
    return courses.firstOrNull { course ->
        val first = periods.getOrNull(course.startPeriod - 1) ?: return@firstOrNull false
        val last = periods.getOrNull(course.endPeriod - 1) ?: return@firstOrNull false
        minutes in (first.startHour * 60 + first.startMinute) until (last.endHour * 60 + last.endMinute)
    }
}

internal fun homeCourseDetails(
    course: CourseBlock,
    date: LocalDate,
    today: LocalDate,
    periods: List<PeriodTime>,
): String {
    val first = periods.getOrNull(course.startPeriod - 1)
    val last = periods.getOrNull(course.endPeriod - 1)
    val time = when {
        first != null && last != null -> "${first.startText()}–${last.endText()}"
        course.startPeriod == course.endPeriod -> "第${course.startPeriod}节"
        else -> "第${course.startPeriod}–${course.endPeriod}节"
    }
    val day = when (date) {
        today -> "今天"
        today.plusDays(1) -> "明天"
        else -> "${date.monthValue}月${date.dayOfMonth}日"
    }
    return listOfNotNull(day, time, course.place.trim().takeIf(String::isNotBlank)).joinToString(" · ")
}

/** 每格先保留图标、间隔、箭头和左右边距，再给三个汉字分配随系统字号放大的空间。 */
internal fun homeShortcutColumns(widthDp: Float, fontScale: Float): Int {
    val minCard = 88f + 48f * fontScale.coerceAtLeast(1f)
    return if (fontScale >= 1.5f || widthDp < 2 * minCard + 10f) 1 else 2
}
