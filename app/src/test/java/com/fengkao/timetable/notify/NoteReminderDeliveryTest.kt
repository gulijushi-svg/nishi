package com.fengkao.timetable.notify

import com.fengkao.timetable.data.model.CourseNote
import org.junit.Assert.assertEquals
import org.junit.Test

class NoteReminderDeliveryTest {
    private val due = CourseNote("due", "数学", remindAt = 100L)
    private val later = CourseNote("later", "物理", remindAt = 500L)

    @Test fun failedNotificationRemainsUnacknowledgedAndGetsRetryTime() {
        val notes = listOf(due, later)
        assertEquals(emptySet<String>(), reminderIdsToAcknowledge(setOf("due"), posted = false))
        assertEquals(200L + 15 * 60_000L, nextReminderAt(notes, 200L, 15 * 60_000L))
    }

    @Test fun successfulNotificationAcknowledgesOnlyTheDueBatch() {
        val notes = listOf(due, later, due.copy(id = "done", done = true))
        val acknowledged = reminderIdsToAcknowledge(setOf("due"), posted = true)
        assertEquals(setOf("due"), acknowledged)
        assertEquals(500L, nextReminderAt(notes.filter { it.id !in acknowledged }, 200L, 15 * 60_000L))
    }
}
