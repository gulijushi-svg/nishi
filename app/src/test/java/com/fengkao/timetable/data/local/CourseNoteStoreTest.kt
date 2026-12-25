package com.fengkao.timetable.data.local

import com.fengkao.timetable.data.model.CourseNote
import java.io.File
import java.util.concurrent.Executors
import kotlinx.serialization.SerializationException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class CourseNoteStoreTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun readModifyWritePreservesConcurrentUpdatesAcrossInstances() {
        val directory = folder.root
        val pool = Executors.newFixedThreadPool(4)
        try {
            val writes = (1..30).map { index ->
                pool.submit { CourseNoteStore(directory).upsert(CourseNote(index.toString(), "数学")) }
            }
            writes.forEach { it.get() }
            val store = CourseNoteStore(directory)
            assertEquals(30, store.all().size)
            store.setDone("1", true)
            assertTrue(CourseNoteStore(directory).all().single { it.id == "1" }.done)
        } finally {
            pool.shutdownNow()
        }
    }

    @Test fun unreadableDataIsNotTreatedAsEmptyDuringMutation() {
        val file = folder.newFile("course_notes.json")
        file.writeText("[invalid")
        val store = CourseNoteStore(folder.root)
        assertThrows(SerializationException::class.java) { store.upsert(CourseNote("1", "英语")) }
        assertEquals("[invalid", file.readText())
    }

    @Test fun imagesAreRemovedOnlyWhenNoNoteUsesThem() {
        val store = CourseNoteStore(folder.root)
        val photo = requireNotNull(store.addImageBytes(byteArrayOf(1)))
        val note = CourseNote("1", "实验", images = listOf(photo))
        store.upsert(note)
        store.upsert(note.copy(id = "2"))
        store.delete("1")
        assertTrue(File(photo).exists())
        store.delete("2")
        assertFalse(File(photo).exists())
        assertTrue(store.all().isEmpty())
    }

    @Test fun failedSaveCanBeRetriedWithoutLosingTheDraft() {
        val blocked = folder.newFolder("course_notes.json")
        val store = CourseNoteStore(folder.root)
        val draft = CourseNote("draft", "数学", content = "例题")
        assertThrows(java.io.IOException::class.java) { store.upsert(draft) }
        assertTrue(blocked.delete())
        assertEquals(listOf(draft), store.upsert(draft))
        assertEquals(listOf(draft), store.all())
    }

    @Test fun removingANoteLeavesFilesOutsideTheImageDirectoryAlone() {
        val unrelated = folder.newFile("unrelated.jpg")
        val store = CourseNoteStore(folder.root)
        store.upsert(CourseNote("1", "实验", images = listOf(unrelated.absolutePath)))
        store.delete("1")
        assertTrue(unrelated.exists())
    }

    @Test fun editingDropsUnreferencedPhotosAndLogoutDropsDrafts() {
        val store = CourseNoteStore(folder.root)
        val first = File(requireNotNull(store.addImageBytes(byteArrayOf(1))))
        val draft = File(requireNotNull(store.addImageBytes(byteArrayOf(2))))
        val note = CourseNote("1", "实验", images = listOf(first.path))
        store.upsert(note)
        store.upsert(note.copy(images = emptyList()))
        assertFalse(first.exists())
        assertTrue(draft.exists())
        store.clear()
        assertFalse(draft.exists())
        assertTrue(store.all().isEmpty())
    }

    @Test fun markNotifiedMarksMatchingBatchWithoutBumpingUpdatedAt() {
        val store = CourseNoteStore(folder.root)
        val first = CourseNote("1", "数学", remindAt = 100L, updatedAt = 11L)
        val second = CourseNote("2", "物理", remindAt = 200L, updatedAt = 22L)
        val other = CourseNote("3", "英语", remindAt = 300L, updatedAt = 33L)
        store.upsert(first)
        store.upsert(second)
        store.upsert(other)

        val result = store.markNotified(mapOf("1" to 100L, "2" to 200L, "missing" to 50L), at = 999L)

        assertEquals(999L, result.single { it.id == "1" }.notifiedAt)
        assertEquals(11L, result.single { it.id == "1" }.updatedAt)
        assertEquals(999L, result.single { it.id == "2" }.notifiedAt)
        assertEquals(22L, result.single { it.id == "2" }.updatedAt)
        assertEquals(null, result.single { it.id == "3" }.notifiedAt)
        assertEquals(result, CourseNoteStore(folder.root).all())
    }

    @Test fun markNotifiedSkipsDoneNotifiedChangedOrClearedReminders() {
        val store = CourseNoteStore(folder.root)
        store.upsert(CourseNote("done", "数学", remindAt = 100L, done = true, updatedAt = 1L))
        store.upsert(CourseNote("notified", "数学", remindAt = 100L, notifiedAt = 50L, updatedAt = 2L))
        store.upsert(CourseNote("rescheduled", "数学", remindAt = 400L, updatedAt = 3L))
        store.upsert(CourseNote("cleared", "数学", remindAt = null, updatedAt = 4L))
        store.upsert(CourseNote("pending", "数学", remindAt = 100L, updatedAt = 5L))

        val expected = mapOf(
            "done" to 100L,
            "notified" to 100L,
            "rescheduled" to 100L,
            "cleared" to 100L,
            "pending" to 100L,
        )
        val result = store.markNotified(expected, at = 888L)

        assertEquals(100L, result.single { it.id == "done" }.remindAt)
        assertEquals(null, result.single { it.id == "done" }.notifiedAt)
        assertEquals(1L, result.single { it.id == "done" }.updatedAt)
        assertEquals(50L, result.single { it.id == "notified" }.notifiedAt)
        assertEquals(2L, result.single { it.id == "notified" }.updatedAt)
        assertEquals(null, result.single { it.id == "rescheduled" }.notifiedAt)
        assertEquals(3L, result.single { it.id == "rescheduled" }.updatedAt)
        assertEquals(null, result.single { it.id == "cleared" }.notifiedAt)
        assertEquals(4L, result.single { it.id == "cleared" }.updatedAt)
        assertEquals(888L, result.single { it.id == "pending" }.notifiedAt)
        assertEquals(5L, result.single { it.id == "pending" }.updatedAt)
    }

    @Test fun markNotifiedAfterInterleavedUserRescheduleDoesNotAcknowledgeNewReminder() {
        val store = CourseNoteStore(folder.root)
        val original = CourseNote("n1", "数学", remindAt = 1_000L, updatedAt = 10L)
        store.upsert(original)

        // receiver 读出快照后，用户在 UI 把提醒改期到未来（notifiedAt 重置为 null）
        val snapshot = store.all()
        val expectedFromSnapshot = mapOf("n1" to requireNotNull(snapshot.single().remindAt))
        store.upsert(original.copy(remindAt = 5_000L, notifiedAt = null, updatedAt = 20L))

        val afterMark = store.markNotified(expectedFromSnapshot, at = 2_000L).single()
        assertEquals(5_000L, afterMark.remindAt)
        assertEquals(null, afterMark.notifiedAt)
        assertEquals(20L, afterMark.updatedAt)
        assertEquals(listOf(afterMark), CourseNoteStore(folder.root).all())

        // 用户在发送期间取消提醒（remindAt 改为 null）同样不能被误标
        store.upsert(afterMark.copy(remindAt = null, updatedAt = 30L))
        val afterClear = store.markNotified(expectedFromSnapshot, at = 2_500L).single()
        assertEquals(null, afterClear.remindAt)
        assertEquals(null, afterClear.notifiedAt)
        assertEquals(30L, afterClear.updatedAt)
        assertEquals(listOf(afterClear), CourseNoteStore(folder.root).all())

        // 空 map 不改动任何笔记
        assertEquals(listOf(afterClear), store.markNotified(emptyMap(), at = 3_000L))
    }
}
