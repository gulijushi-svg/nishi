package com.fengkao.timetable.ui.schedule

import android.icu.util.ChineseCalendar
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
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
    courses.asSequence()
        .filter { it.stableKey !in hiddenCourses }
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

internal fun deduplicateSearchCourses(courses: List<CourseBlock>): List<CourseBlock> =
    courses.distinctBy { listOf(it.name, it.teacher, it.place, it.dayOfWeek, it.startPeriod) }

internal fun filterSearchCourses(
    distinctCourses: List<CourseBlock>,
    query: String,
): List<CourseBlock> {
    val trimmed = query.trim()
    if (trimmed.isEmpty()) return distinctCourses.take(50)
    return distinctCourses.asSequence()
        .filter {
            it.name.contains(trimmed, ignoreCase = true) ||
                it.teacher.contains(trimmed, ignoreCase = true) ||
                it.place.contains(trimmed, ignoreCase = true)
        }
        .take(50)
        .toList()
}

internal fun indexNextCourseDates(
    occurrences: Map<LocalDate, List<CourseBlock>>,
    today: LocalDate,
): Map<String, LocalDate> {
    val earliestUpcoming = mutableMapOf<String, LocalDate>()
    val earliestOverall = mutableMapOf<String, LocalDate>()
    for ((date, dayCourses) in occurrences) {
        val upcoming = !date.isBefore(today)
        for (course in dayCourses) {
            val key = course.stableKey
            val prevOverall = earliestOverall[key]
            if (prevOverall == null || date.isBefore(prevOverall)) {
                earliestOverall[key] = date
            }
            if (upcoming) {
                val prevUpcoming = earliestUpcoming[key]
                if (prevUpcoming == null || date.isBefore(prevUpcoming)) {
                    earliestUpcoming[key] = date
                }
            }
        }
    }
    return buildMap(earliestOverall.size) {
        for ((key, fallback) in earliestOverall) {
            put(key, earliestUpcoming[key] ?: fallback)
        }
    }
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

internal fun shortWeekday(date: LocalDate): String =
    listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")[date.dayOfWeek.value - 1]

internal fun longWeekday(date: LocalDate): String =
    listOf("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")[date.dayOfWeek.value - 1]
