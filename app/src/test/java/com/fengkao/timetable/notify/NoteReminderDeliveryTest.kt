package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class NoteReminderDeliveryTest {
    private val due = CourseNote("due", "数学", remindAt = 100L)
    private val later = CourseNote("later", "物理", remindAt = 500L)

    @Test fun failedNotificationRemainsUnacknowledgedAndGetsRetryTime() {
        val notes = listOf(due, later)
        assertEquals(emptyMap<String, Long>(), acknowledgedReminderTimes(listOf(due), posted = false))
        val retryDelay = reminderRetryDelayMillis(notificationsAvailable = true)
        assertEquals(200L + 15 * 60_000L, nextReminderAt(listOf(due), 200L, retryDelay))
        assertEquals(500L, nextReminderAt(notes, 200L, retryDelay))
    }

    @Test fun successfulNotificationAcknowledgesOnlyTheDueBatch() {
        val noReminder = CourseNote("none", "化学", remindAt = null)
        val notes = listOf(due, later, due.copy(id = "done", done = true))
        val acknowledged = acknowledgedReminderTimes(listOf(due, noReminder), posted = true)
        assertEquals(mapOf("due" to 100L), acknowledged)
        val remaining = notes.filter { it.id !in acknowledged.keys }
        assertEquals(500L, nextReminderAt(remaining, 200L, reminderRetryDelayMillis(true)))
    }

    @Test fun retryDelayBacksOffWhenNotificationsAreBlocked() {
        assertEquals(15 * 60_000L, reminderRetryDelayMillis(notificationsAvailable = true))
        assertEquals(60 * 60_000L, reminderRetryDelayMillis(notificationsAvailable = false))
        assertEquals(
            200L + 60 * 60_000L,
            nextReminderAt(listOf(due), 200L, reminderRetryDelayMillis(false)),
        )
    }

    @Test fun ancientOverdueNoteDoesNotPostponeUpcomingFutureReminder() {
        val now = 1_000_000L
        val ancientOverdue = CourseNote("ancient", "历史", remindAt = 1_000L)
        val upcoming = CourseNote("soon", "英语", remindAt = now + 5 * 60_000L)

        // 未来提醒（5 分钟后）早于逾期重试点（15 / 60 分钟后），不能被推迟
        assertEquals(
            upcoming.remindAt,
            nextReminderAt(listOf(ancientOverdue, upcoming), now, reminderRetryDelayMillis(true)),
        )
        assertEquals(
            upcoming.remindAt,
            nextReminderAt(listOf(ancientOverdue, upcoming), now, reminderRetryDelayMillis(false)),
        )
        // 若重试点本身更早（例如极短重试间隔），取两者中较早的非空值
        assertEquals(now + 1_000L, nextReminderAt(listOf(ancientOverdue, upcoming), now, 1_000L))
    }

    @Test fun nextReminderAtSkipsDoneNotifiedAndNullRemindAt() {
        val ignored = listOf(
            due.copy(id = "done", done = true),
            due.copy(id = "notified", notifiedAt = 50L),
            CourseNote("none", "体育", remindAt = null),
        )
        assertEquals(null, nextReminderAt(ignored, 200L, 15 * 60_000L))
        assertEquals(null, nextReminderAt(emptyList(), 200L, 15 * 60_000L))
        // remindAt == now 视为已到点；单独存在时进入重试，若未来提醒更早则优先触发未来提醒
        val atNow = due.copy(remindAt = 200L)
        assertEquals(200L + 15 * 60_000L, nextReminderAt(listOf(atNow), 200L, 15 * 60_000L))
        assertEquals(500L, nextReminderAt(listOf(atNow, later), 200L, 15 * 60_000L))
        assertThrows(IllegalArgumentException::class.java) {
            nextReminderAt(listOf(due), 200L, 0L)
        }
    }
}
