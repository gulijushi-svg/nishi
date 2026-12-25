package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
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

        assertEquals(
            upcoming.remindAt,
            nextReminderAt(listOf(ancientOverdue, upcoming), now, reminderRetryDelayMillis(true)),
        )
        assertEquals(
            upcoming.remindAt,
            nextReminderAt(listOf(ancientOverdue, upcoming), now, reminderRetryDelayMillis(false)),
        )
        assertEquals(now + 1_000L, nextReminderAt(listOf(ancientOverdue, upcoming), now, 1_000L))
    }

    @Test fun nextReminderAtSkipsDoneNotifiedAndNullRemindAt() {
        val ignored = listOf(
            due.copy(id = "done", done = true),
            due.copy(id = "notified", notifiedAt = 50L),
            CourseNote("none", "体育", remindAt = null),
        )
        assertNull(nextReminderAt(ignored, 200L, 15 * 60_000L))
        assertNull(nextReminderAt(emptyList(), 200L, 15 * 60_000L))
        val atNow = due.copy(remindAt = 200L)
        assertEquals(200L + 15 * 60_000L, nextReminderAt(listOf(atNow), 200L, 15 * 60_000L))
        assertEquals(500L, nextReminderAt(listOf(atNow, later), 200L, 15 * 60_000L))
        assertThrows(IllegalArgumentException::class.java) {
            nextReminderAt(listOf(due), 200L, 0L)
        }
    }

    @Test fun nextReminderTargetDistinguishesFutureReminderFromPureRetry() {
        val now = 10_000L
        val futureOnly = listOf(CourseNote("f", "数学", remindAt = now + 20 * 60_000L))
        assertEquals(
            ReminderScheduleTarget(now + 20 * 60_000L, isRetry = false),
            nextReminderTarget(futureOnly, now, 15 * 60_000L),
        )

        val overdueOnly = listOf(CourseNote("o", "数学", remindAt = now - 1_000L))
        assertEquals(
            ReminderScheduleTarget(now + 15 * 60_000L, isRetry = true),
            nextReminderTarget(overdueOnly, now, 15 * 60_000L),
        )

        // 逾期重试点（now+15min）早于未来提醒（now+20min）时，本次唤醒专为重试逾期项。
        val overdueAndFarFuture = overdueOnly + futureOnly
        assertEquals(
            ReminderScheduleTarget(now + 15 * 60_000L, isRetry = true),
            nextReminderTarget(overdueAndFarFuture, now, 15 * 60_000L),
        )

        // 未来提醒早于重试点时，本次唤醒属于未来提醒（isRetry=false）。
        val nearFuture = listOf(CourseNote("near", "英语", remindAt = now + 5 * 60_000L))
        assertEquals(
            ReminderScheduleTarget(now + 5 * 60_000L, isRetry = false),
            nextReminderTarget(overdueOnly + nearFuture, now, 15 * 60_000L),
        )
    }

    @Test fun futureRemindersStayExactEvenWhenNotificationsCurrentlyDisabled() {
        // 通知权限被临时关闭不应把「今晚 20:00」的未来提醒降级成非精确闹钟。
        assertTrue(shouldScheduleExactAlarm(isRetry = false, notificationsAvailable = false, exactAlarmsAllowed = true))
        assertTrue(shouldScheduleExactAlarm(isRetry = false, notificationsAvailable = true, exactAlarmsAllowed = true))

        // 纯逾期重试在通知不可用时退化为非精确，避免频繁唤醒。
        assertFalse(shouldScheduleExactAlarm(isRetry = true, notificationsAvailable = false, exactAlarmsAllowed = true))
        assertTrue(shouldScheduleExactAlarm(isRetry = true, notificationsAvailable = true, exactAlarmsAllowed = true))

        // 系统本身不允许精确闹钟时一律用非精确。
        assertFalse(shouldScheduleExactAlarm(isRetry = false, notificationsAvailable = true, exactAlarmsAllowed = false))
        assertFalse(shouldScheduleExactAlarm(isRetry = true, notificationsAvailable = true, exactAlarmsAllowed = false))
    }

    @Test fun dueRemindersNeverDeliverEarlyAndOrderOldestFirst() {
        val now = 20_000L
        val overdue = CourseNote("a", "数学", remindAt = now - 120_000L)
        val dueNow = CourseNote("b", "英语", remindAt = now)
        val inFutureWithinOneMinute = CourseNote("c", "物理", remindAt = now + 30_000L)
        val done = CourseNote("d", "化学", remindAt = now - 10_000L, done = true)
        val notified = CourseNote("e", "生物", remindAt = now - 5_000L, notifiedAt = now - 4_000L)

        val result = dueReminders(
            listOf(inFutureWithinOneMinute, dueNow, notified, done, overdue),
            now,
        )
        assertEquals(listOf(overdue, dueNow), result)
        // 提前 30 秒的笔记不进 due，投递成功也不会被确认
        assertFalse(acknowledgedReminderTimes(result, posted = true).containsKey("c"))
    }

    @Test fun dueRemindersDoNotConsumeNextMinuteNoteOnMillisecondBoundary() {
        val t = 1_000_000L
        val a = CourseNote("a", "数学", remindAt = t)
        val b = CourseNote("b", "英语", remindAt = t + 60_000L)
        val due = dueReminders(listOf(b, a), now = t + 500L)
        assertEquals(listOf(a), due)
        assertEquals(mapOf("a" to t), acknowledgedReminderTimes(due, posted = true))
        assertEquals(t + 60_000L, nextReminderAt(listOf(b), now = t + 500L, retryDelayMillis = 900_000L))
    }

    @Test fun selectScheduledTargetPreservesFutureExactSlotWhenNotificationsBlocked() {
        val now = 100_000_000L
        val overdue = CourseNote("o", "历史", remindAt = now - 3_600_000L)
        val farFuture = CourseNote("f", "英语", remindAt = now + 3 * 3_600_000L)

        // 通知可用时：存在逾期项，若重试点早于远未来提醒则先排 15 分钟精确重试（此时可以投递）
        val availableTarget = selectScheduledTarget(listOf(overdue, farFuture), now, notificationsAvailable = true)
        assertEquals(ReminderScheduleTarget(now + 15 * 60_000L, isRetry = true), availableTarget)

        // 通知被拦截时：重试点本身投不出去，不应抢占远未来提醒的精确闹钟位
        val blockedTarget = selectScheduledTarget(listOf(overdue, farFuture), now, notificationsAvailable = false)
        assertEquals(ReminderScheduleTarget(farFuture.remindAt!!, isRetry = false), blockedTarget)
        assertTrue(
            shouldScheduleExactAlarm(
                isRetry = blockedTarget!!.isRetry,
                notificationsAvailable = false,
                exactAlarmsAllowed = true,
            ),
        )

        // 没有未来提醒时仍排 60 分钟非精确退避重试，保留恢复投递能力
        val retryOnly = selectScheduledTarget(listOf(overdue), now, notificationsAvailable = false)
        assertEquals(ReminderScheduleTarget(now + 60 * 60_000L, isRetry = true), retryOnly)
        assertFalse(shouldScheduleExactAlarm(retryOnly!!.isRetry, notificationsAvailable = false, exactAlarmsAllowed = true))
    }

    @Test fun nextReminderTargetHandlesTieAndLongOverflowSafely() {
        val now = 1_000_000L
        val overdue = CourseNote("o", "数学", remindAt = now - 1L)
        val tieFuture = CourseNote("t", "英语", remindAt = now + 15 * 60_000L)
        // futureTarget == retryTarget 时取未来提醒分支 isRetry=false，保留精确排程
        assertEquals(
            ReminderScheduleTarget(now + 15 * 60_000L, isRetry = false),
            nextReminderTarget(listOf(overdue, tieFuture), now, 15 * 60_000L),
        )

        // Long 边界不溢出成负数导致立即触发
        val nearMax = Long.MAX_VALUE - 100L
        val saturated = nextReminderTarget(listOf(overdue.copy(remindAt = nearMax - 1L)), nearMax, 15 * 60_000L)
        assertEquals(ReminderScheduleTarget(Long.MAX_VALUE, isRetry = true), saturated)
    }

    @Test fun deletedOrDisabledChannelIsNotNotifiable() {
        // 渠道当前不存在（未创建或已被用户删除）时不可投递
        assertFalse(isChannelNotifiable(channelImportance = null))
        // IMPORTANCE_NONE (0)
        assertFalse(isChannelNotifiable(channelImportance = 0))
        // IMPORTANCE_HIGH (4)
        assertTrue(isChannelNotifiable(channelImportance = 4))
    }
}
