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
}
