package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote

/** Due reminders are acknowledged only after the notification manager accepts the post. */
internal fun acknowledgedReminderTimes(due: List<CourseNote>, posted: Boolean): Map<String, Long> =
    if (posted) {
        due.mapNotNull { note -> note.remindAt?.let { time -> note.id to time } }.toMap()
    } else {
        emptyMap()
    }

/** 通知可用时 15 分钟兜底重试瞬时投递失败；被权限或渠道拦截时拉长到 60 分钟，减少无效唤醒。 */
internal fun reminderRetryDelayMillis(notificationsAvailable: Boolean): Long =
    if (notificationsAvailable) 15 * 60_000L else 60 * 60_000L

/** Keep overdue, unacknowledged notes retryable without postponing earlier future reminders. */
internal fun nextReminderAt(notes: List<CourseNote>, now: Long, retryDelayMillis: Long): Long? {
    require(retryDelayMillis > 0L)
    val remindTimes = notes.asSequence()
        .filter { !it.done && it.notifiedAt == null && it.remindAt != null }
        .mapNotNull { it.remindAt }
        .toList()
    val futureTarget = remindTimes.filter { it > now }.minOrNull()
    val retryTarget = if (remindTimes.any { it <= now }) now + retryDelayMillis else null
    return when {
        futureTarget != null && retryTarget != null -> minOf(futureTarget, retryTarget)
        else -> futureTarget ?: retryTarget
    }
}
