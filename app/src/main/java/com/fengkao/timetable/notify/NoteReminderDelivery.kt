package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote

/** Due reminders are acknowledged only after the notification manager accepts the post. */
internal fun reminderIdsToAcknowledge(dueIds: Set<String>, posted: Boolean): Set<String> =
    if (posted) dueIds else emptySet()

/** Keep overdue, unacknowledged notes retryable while notification access is unavailable. */
internal fun nextReminderAt(notes: List<CourseNote>, now: Long, retryDelayMillis: Long): Long? {
    require(retryDelayMillis > 0L)
    return notes.asSequence()
        .filter { !it.done && it.notifiedAt == null && it.remindAt != null }
        .mapNotNull { it.remindAt }
        .minOrNull()
        ?.let { target -> if (target > now) target else now + retryDelayMillis }
}
