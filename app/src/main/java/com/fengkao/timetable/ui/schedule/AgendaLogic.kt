package com.fengkao.timetable.ui.schedule

import android.icu.util.ChineseCalendar
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.data.schedule.CourseResolver
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

internal data class DatedCourse(
    val date: LocalDate,
    val course: CourseBlock,
)

/** 首页卡片跳日程时使用的跨页面请求；AgendaScreen 消费后清空。 */
object AgendaNavigation {
    var pendingChange by mutableStateOf<com.fengkao.timetable.data.xuexitong.ScheduleChange?>(null)
    var targetDate: String? by mutableStateOf(null)
    var targetMode: String? by mutableStateOf(null)

    fun open(date: LocalDate? = null, mode: String = "LIST") {
        targetDate = date?.toString()
        targetMode = mode
    }
}

/** 把“周次 + 星期”展开成真实日期，供日程列表、月历和首页共用。 */
internal fun expandCourseDates(
    courses: List<CourseBlock>,
    hiddenCourses: Set<String>,
    termStart: LocalDate,
    termWeeks: Int,
): Map<LocalDate, List<CourseBlock>> {
    val result = mutableMapOf<LocalDate, MutableList<CourseBlock>>()
    CourseResolver.visible(courses, hiddenCourses)
        .forEach { course ->
            course.weeks.asSequence()
                .filter { it in 1..termWeeks }
                .forEach { week ->
                    val date = TermCalculator.weekStart(termStart, week)
                        .plusDays((course.dayOfWeek - 1).coerceIn(0, 6).toLong())
                    result.getOrPut(date) { mutableListOf() }.add(course)
                }
        }
    return result.mapValues { (_, items) ->
        items.sortedWith(compareBy({ it.startPeriod }, { it.endPeriod }, { it.name }))
    }
}

internal fun nextCourseAfter(
    occurrences: Map<LocalDate, List<CourseBlock>>,
    periodTimes: List<PeriodTime>,
    now: LocalDateTime = LocalDateTime.now(),
): DatedCourse? {
    return occurrences.asSequence()
        .filter { it.key >= now.toLocalDate() }
        .flatMap { (date, courses) -> courses.asSequence().map { DatedCourse(date, it) } }
        .filter { item ->
            val period = periodTimes.getOrNull(item.course.startPeriod - 1)
            val start = period?.let { LocalTime.of(it.startHour, it.startMinute) } ?: LocalTime.MIN
            item.date > now.toLocalDate() || start.isAfter(now.toLocalTime())
        }
        .sortedWith(compareBy({ it.date }, { it.course.startPeriod }, { it.course.name }))
        .firstOrNull()
}

internal fun chineseMonth(month: Int): String =
    listOf("一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月")
        .getOrElse(month - 1) { "${month}月" }

internal fun timeChinese(text: String): String {
    val parts = text.split(":").mapNotNull { it.toIntOrNull() }
    if (parts.size < 2) return text
    val hour = parts[0].coerceIn(0, 23)
    val minute = parts[1].coerceIn(0, 59)
    val prefix = when (hour) {
        in 0..5 -> "凌晨"
        in 6..11 -> "上午"
        in 12..17 -> "下午"
        else -> "晚上"
    }
    val displayHour = when {
        hour == 0 -> 12
        hour > 12 -> hour - 12
        else -> hour
    }
    return "$prefix $displayHour:%02d".format(minute)
}

private val lunarMonths = listOf(
    "一月", "二月", "三月", "四月", "五月", "六月",
    "七月", "八月", "九月", "十月", "十一月", "十二月",
)

private fun lunarDay(day: Int): String {
    val names = listOf("一", "二", "三", "四", "五", "六", "七", "八", "九", "十")
    return when (day) {
        in 1..10 -> "初${names[day - 1]}"
        11 -> "十一"
        in 12..19 -> "十${names[day - 11]}"
        20 -> "二十"
        in 21..29 -> "廿${names[day - 21]}"
        30 -> "三十"
        else -> ""
    }
}

/** 使用系统 ICU 农历，离线可用；异常时留空，不影响公历课表。 */
internal fun lunarDateText(date: LocalDate): String = runCatching {
    val calendar = ChineseCalendar()
    calendar.timeInMillis = date.atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    val month = (calendar.get(ChineseCalendar.MONTH) + 1).coerceIn(1, 12)
    val day = calendar.get(ChineseCalendar.DAY_OF_MONTH)
    if (day == 1) lunarMonths[month - 1] else lunarDay(day)
}.getOrDefault("")

/** 日程分组标题使用“月份 + 日期”，和 iOS 日历的农历副标题一致。 */
internal fun lunarDateFullText(date: LocalDate): String = runCatching {
    val calendar = ChineseCalendar()
    calendar.timeInMillis = date.atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    val month = (calendar.get(ChineseCalendar.MONTH) + 1).coerceIn(1, 12)
    val day = calendar.get(ChineseCalendar.DAY_OF_MONTH)
    lunarMonths[month - 1] + lunarDay(day)
}.getOrDefault("")

/** 周课表日期范围，跨月跨年也写成「12月28日—1月3日」。 */
internal fun weekRangeTitle(start: LocalDate, end: LocalDate): String =
    "${start.monthValue}月${start.dayOfMonth}日—${end.monthValue}月${end.dayOfMonth}日"

/** 换周时保住星期几，月历点过的那天会落到新的一周里。 */
internal fun shiftWeekday(date: LocalDate, weekStart: LocalDate): LocalDate =
    weekStart.plusDays((date.dayOfWeek.value - 1).toLong())

/**
 * 按教学周建好的课程索引。切周只做一次下标读取，不再扫描整份课表。
 * 课程、隐藏或学期周数变化时重新构建，因此新增、编辑和调课会立刻出现在对应周。
 */
internal class WeekCourseIndex internal constructor(
    private val byWeek: List<List<CourseBlock>>,
) {
    fun courses(week: Int): List<CourseBlock> =
        if (week in 1 until byWeek.size) byWeek[week] else emptyList()
}

internal fun indexCoursesByWeek(
    courses: List<CourseBlock>,
    hidden: Set<String>,
    termWeeks: Int,
): WeekCourseIndex {
    val weeks = termWeeks.coerceAtLeast(1)
    val buckets = Array(weeks + 1) { mutableListOf<CourseBlock>() }
    for (course in CourseResolver.visible(courses, hidden)) {
        for (week in course.weeks) {
            if (week in 1..weeks) buckets[week].add(course)
        }
    }
    return WeekCourseIndex(buckets.map { day ->
        day.sortedWith(compareBy({ it.dayOfWeek }, { it.startPeriod }, { it.endPeriod }, { it.name }))
    })
}

/** 同一天里时间重叠的课合成一组，方便标出冲突并分别点开。 */
internal fun clusterDayCourses(courses: List<CourseBlock>): List<List<CourseBlock>> {
    if (courses.isEmpty()) return emptyList()
    val sorted = courses.sortedWith(compareBy({ it.startPeriod }, { it.endPeriod }, { it.name }))
    val groups = mutableListOf<MutableList<CourseBlock>>()
    var end = -1
    for (course in sorted) {
        if (groups.isEmpty() || course.startPeriod > end) {
            groups.add(mutableListOf(course))
            end = course.endPeriod
        } else {
            groups.last().add(course)
            end = maxOf(end, course.endPeriod)
        }
    }
    return groups
}

internal fun shortWeekday(date: LocalDate): String =
    listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")[date.dayOfWeek.value - 1]

internal fun longWeekday(date: LocalDate): String =
    listOf("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")[date.dayOfWeek.value - 1]
