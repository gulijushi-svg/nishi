package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote

/** 投递成功后待确认的提醒：只包含本次真正投递且有提醒时间的笔记 id -> remindAt。 */
internal fun acknowledgedReminderTimes(due: List<CourseNote>, posted: Boolean): Map<String, Long> =
    if (posted) {
        due.distinctBy { it.id }.mapNotNull { note ->
            note.remindAt?.let { time -> note.id to time }
        }.toMap()
    } else {
        emptyMap()
    }

/** 通知可用时 15 分钟兜底重试瞬时投递失败；被权限或渠道拦截时拉长到 60 分钟，减少无效唤醒。 */
internal fun reminderRetryDelayMillis(notificationsAvailable: Boolean): Long =
    if (notificationsAvailable) 15 * 60_000L else 60 * 60_000L

/** 下一次闹钟唤醒目标；isRetry 表示这是专为逾期重试排的唤醒，而非某条未来提醒本身。 */
internal data class ReminderScheduleTarget(
    val triggerAtMillis: Long,
    val isRetry: Boolean,
)

/**
 * 取「最早未来提醒时刻」与「最早逾期重试时刻」中较早者。
 * 远古逾期笔记的重试点不会推迟更近的未来提醒，同时返回 isRetry 供上层决定是否使用精确闹钟。
 */
internal fun nextReminderTarget(
    notes: List<CourseNote>,
    now: Long,
    retryDelayMillis: Long,
): ReminderScheduleTarget? {
    require(retryDelayMillis > 0L)
    val remindTimes = notes.asSequence()
        .filter { !it.done && it.notifiedAt == null && it.remindAt != null }
        .mapNotNull { it.remindAt }
        .toList()
    val futureTarget = remindTimes.filter { it > now }.minOrNull()
    val retryTarget = if (remindTimes.any { it <= now }) {
        now.coerceAtMost(Long.MAX_VALUE - retryDelayMillis) + retryDelayMillis
    } else {
        null
    }
    return when {
        futureTarget == null && retryTarget == null -> null
        futureTarget == null -> retryTarget?.let { ReminderScheduleTarget(it, isRetry = true) }
        retryTarget == null -> ReminderScheduleTarget(futureTarget, isRetry = false)
        futureTarget <= retryTarget -> ReminderScheduleTarget(futureTarget, isRetry = false)
        else -> ReminderScheduleTarget(retryTarget, isRetry = true)
    }
}

internal fun nextReminderAt(notes: List<CourseNote>, now: Long, retryDelayMillis: Long): Long? =
    nextReminderTarget(notes, now, retryDelayMillis)?.triggerAtMillis

/**
 * 结合当前通知可用性选择实际排入 AlarmManager 的目标。
 * 通知被拦截时纯重试本身无法投递：若仍有未来提醒，优先为其保留精确闹钟位，
 * 避免非精确的 60 分钟重试替代它并被 Doze 延迟越过未来时刻（未来提醒触发时本就会顺带投递逾期项）。
 */
internal fun selectScheduledTarget(
    notes: List<CourseNote>,
    now: Long,
    notificationsAvailable: Boolean,
): ReminderScheduleTarget? {
    val target = nextReminderTarget(notes, now, reminderRetryDelayMillis(notificationsAvailable)) ?: return null
    if (!notificationsAvailable && target.isRetry) {
        val earliestFuture = notes.asSequence()
            .filter { !it.done && it.notifiedAt == null && it.remindAt != null && it.remindAt > now }
            .mapNotNull { it.remindAt }
            .minOrNull()
        if (earliestFuture != null) return ReminderScheduleTarget(earliestFuture, isRetry = false)
    }
    return target
}

/**
 * 是否使用精确闹钟：
 * - 未来提醒本身只要系统允许精确闹钟就保持精确，即使当前通知权限被关（用户稍后重开通知即可准时收到）。
 * - 纯逾期重试在通知可用时保持精确以快速兜底；通知被拦截时退化为非精确闹钟以合并唤醒、省配额。
 */
internal fun shouldScheduleExactAlarm(
    isRetry: Boolean,
    notificationsAvailable: Boolean,
    exactAlarmsAllowed: Boolean,
): Boolean = exactAlarmsAllowed && (!isRetry || notificationsAvailable)

/**
 * 已到点（remindAt <= now）且未完成、未通知的笔记，按提醒时间升序排列。
 * 不提前消费未来几十秒后的提醒；升序保证合并通知主展示与摘要取最早/最紧急的提醒。
 */
internal fun dueReminders(notes: List<CourseNote>, now: Long): List<CourseNote> =
    notes.filter { n ->
        val at = n.remindAt
        !n.done && n.notifiedAt == null && at != null && at <= now
    }.sortedBy { it.remindAt ?: Long.MAX_VALUE }

/**
 * 当前通知渠道是否可直接投递：渠道必须已存在（null 表示未创建或已被用户删除），
 * 且 importance 不等于 0（NotificationManager.IMPORTANCE_NONE）。
 */
internal fun isChannelNotifiable(channelImportance: Int?): Boolean =
    channelImportance != null && channelImportance != 0
