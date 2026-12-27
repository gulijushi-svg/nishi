package com.fengkao.timetable.widget

import com.fengkao.timetable.data.model.resolveCourseKeys

import android.content.Context
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.ScheduleCache
import com.fengkao.timetable.data.local.SettingsStore
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.schedule.expandCourseDates
import com.fengkao.timetable.ui.schedule.shortWeekday
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

internal data class WidgetCourse(
    val key: String,
    val name: String,
    val displayName: String,
    val place: String,
    val start: LocalTime,
    val end: LocalTime,
) {
    val description: String get() = listOf(name, "$start 到 $end", place)
        .filter(String::isNotBlank).joinToString("，")
}

internal enum class WidgetStatus(val label: String) {
    NO_DATA("未设置课表"), BEFORE_TERM("尚未开学"), AFTER_TERM("学期结束"),
    NO_TODAY("今天无课"), DAY_OVER("今日课毕"), NEXT("下一节课"),
    GAP("课间休息"), SOON("即将上课"), ACTIVE("正在上课"),
}

/** 两种尺寸共用同一时刻、同一份日程；date 始终指向右侧真正展示的日期。 */
internal data class WidgetSnapshot(
    val now: LocalDateTime,
    val status: WidgetStatus,
    val date: LocalDate,
    val week: Int?,
    val courses: List<WidgetCourse>,
    val focus: WidgetCourse?,
) {
    val today: Boolean get() = date == now.toLocalDate()
    val dateLabel: String get() = when (date) {
        now.toLocalDate() -> "今天"
        now.toLocalDate().plusDays(1) -> "明天"
        now.toLocalDate().plusDays(2) -> "后天"
        else -> "${date.monthValue}/${date.dayOfMonth}"
    }
    val dayHeading: String get() = "$dateLabel · ${shortWeekday(date)}"
    val active: Boolean get() = status == WidgetStatus.ACTIVE
    val progress: Float get() {
        val course = focus?.takeIf { active } ?: return 0f
        val elapsed = Duration.between(course.start, now.toLocalTime()).seconds
        val duration = Duration.between(course.start, course.end).seconds
        return (elapsed.toFloat() / duration).coerceIn(0f, 1f)
    }
    val clock: LocalTime? get() = if (active) focus?.end else focus?.start
    val minutes: Long? get() = clock?.takeIf { today }?.let {
        // 只要还有不足一分钟，就仍显示 1 分钟。
        Duration.between(now.toLocalTime(), it).minusNanos(1).toMinutes() + 1
    }

    /** 静态时段只约在状态切换点刷新；倒计时按整分钟对齐，不累计漂移。 */
    fun refreshAt(): LocalDateTime? {
        if (status == WidgetStatus.NO_DATA) return null
        val midnight = now.toLocalDate().plusDays(1).atStartOfDay()
        if (!today || focus == null) return midnight
        val minute = now.withSecond(0).withNano(0).plusMinutes(1)
        return if (active || status == WidgetStatus.SOON) minute
        else maxOf(minute, date.atTime(focus.start).minusMinutes(SOON_MINUTES))
    }

    /** 先保住正在上、即将上的课；最后一节结束后不回卷到第一节。 */
    fun visibleCourses(limit: Int): List<WidgetCourse> {
        val count = limit.coerceIn(1, courses.size.coerceAtLeast(1))
        if (courses.size <= count) return courses
        val index = focus?.let { courses.indexOf(it) } ?: courses.lastIndex
        val start = index.coerceIn(0, courses.size - count)
        return courses.subList(start, start + count)
    }
}

private const val SOON_MINUTES = 20L

internal object WidgetData {
    suspend fun load(context: Context): WidgetSnapshot {
        val settings = runCatching { SettingsStore(context).first() }.getOrElse { AppSettings() }
        val cache = (context.applicationContext as? com.fengkao.timetable.TimetableApp)?.container?.cache
            ?: ScheduleCache(context)
        val schedule = cache.load()
        return snapshot(schedule, settings, LocalDateTime.now(com.fengkao.timetable.data.TermCalculator.campusZone))
    }

    /** 不把自定义课当成未同步；有有效课表但当天无课也不显示登录提示。 */
    fun snapshot(
        schedule: CachedSchedule?,
        settings: AppSettings,
        now: LocalDateTime,
        periods: List<PeriodTime> = settings.periodTimes(),
    ): WidgetSnapshot {
        val today = now.toLocalDate()
        val blocks = schedule?.courses.orEmpty() + settings.customCourses.map { it.toCourseBlock() }
        if (schedule == null && blocks.isEmpty()) {
            return WidgetSnapshot(now, WidgetStatus.NO_DATA, today, null, emptyList(), null)
        }
        val term = schedule?.let { TermSpec(it.xnm, it.term) } ?: TermCalculator.autoTerm(today)
        val start = settings.termStartFor(term)
        // 与首页、日程共用周次展开规则。weekOf 会把开学前夹到第 1 周，不能反推有课。
        val dates = expandCourseDates(blocks.filter { it.dayOfWeek in 1..7 },
            settings.hiddenCourses.resolveCourseKeys(blocks), start, settings.termWeeks)
        fun coursesOn(day: LocalDate) = dates[day].orEmpty()
            .mapNotNull { it.forWidget(periods, settings.nameOverrides) }
            .sortedBy { it.start }

        val time = now.toLocalTime()
        val courses = coursesOn(today)
        val current = courses.firstOrNull { time >= it.start && time < it.end }
        val next = courses.firstOrNull { time < it.start }
        val status = when {
            today < start -> WidgetStatus.BEFORE_TERM
            TermCalculator.weekOf(start, today) > settings.termWeeks -> WidgetStatus.AFTER_TERM
            current != null -> WidgetStatus.ACTIVE
            next != null && Duration.between(time, next.start) <= Duration.ofMinutes(SOON_MINUTES) -> WidgetStatus.SOON
            next != null -> if (courses.any { time >= it.end }) WidgetStatus.GAP else WidgetStatus.NEXT
            courses.isNotEmpty() -> WidgetStatus.DAY_OVER
            else -> WidgetStatus.NO_TODAY
        }
        // 不回看今天已结束的课，也不把隔周课程误标成“明天”。
        if (current == null && next == null) {
            for (day in dates.keys.filter { it > today }.sorted()) {
                val future = coursesOn(day)
                if (future.isNotEmpty()) {
                    return WidgetSnapshot(now, status, day, TermCalculator.weekOf(start, day), future, future.first())
                }
            }
        }
        val week = TermCalculator.weekOf(start, today).takeIf { today >= start && it in 1..settings.termWeeks }
        return WidgetSnapshot(now, status, today, week, courses, current ?: next)
    }

    private fun CourseBlock.forWidget(periods: List<PeriodTime>, overrides: Map<String, String>): WidgetCourse? {
        if (startPeriod !in 1..endPeriod || endPeriod > periods.size) return null
        val first = periods[startPeriod - 1]
        val last = periods[endPeriod - 1]
        if (first.startHour !in 0..23 || first.startMinute !in 0..59 ||
            last.endHour !in 0..23 || last.endMinute !in 0..59) return null
        val start = LocalTime.of(first.startHour, first.startMinute)
        val end = LocalTime.of(last.endHour, last.endMinute)
        if (end <= start) return null
        val full = WidgetText.cleanName(name).ifBlank { "未命名课程" }
        val display = overrides[name] ?: WidgetText.shortName(full, overrides)
        return WidgetCourse(stableKey, name.ifBlank { full }, display.ifBlank { full }, place, start, end)
    }

    /** 演示也经过实际的周次、状态、倒计时逻辑，不混用用户课表。 */
    fun demoSnapshot(kind: String): WidgetSnapshot {
        val monday = LocalDate.of(2026, 9, 7)
        fun demoCourse(name: String, room: String, period: Int, day: Int = 1) =
            CourseBlock(name, room, "", "", day, period, period + 1, listOf(1), "1")
        val courses = listOf(
            demoCourse("高等数学", "明科楼1309", 1),
            demoCourse("大学英语", "明理楼S-205", 3),
            demoCourse("程序设计基础", "C栋 305", 7),
            demoCourse("马克思主义基本原理", "第3教学楼301", 9),
            demoCourse("体育", "田径场", 3, day = 3),
        )
        val time = when (kind) {
            "active" -> monday.atTime(9, 12)
            "soon", "urgent" -> monday.atTime(8, 2)
            "gap" -> monday.atTime(12, 10)
            "cases" -> monday.atTime(16, 2)
            "over" -> monday.atTime(20, 0)
            "noclass" -> monday.plusDays(1).atTime(8, 0)
            "vacation" -> monday.plusWeeks(19).atStartOfDay()
            else -> monday.atTime(7, 5)
        }
        val schedule = if (kind == "nodata") null else CachedSchedule(2026, 1, courses = courses)
        return snapshot(schedule, AppSettings(), time)
    }
}
