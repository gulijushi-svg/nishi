package com.fengkao.timetable.data.local

import android.content.Context
import com.fengkao.timetable.data.model.CourseNote
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

/**
 * 课程笔记（作业 / 笔记 / 考点）与配图。
 *
 * 配图从相册选进来后立刻复制到 `files/notes/`：系统给的是临时 content:// 授权，
 * 进程重启或原图被删就会失效，直接存 URI 会让笔记变成一堆破图。
 */
class CourseNoteStore(private val directory: File) {
    constructor(context: Context) : this(context.applicationContext.filesDir)

    private val file = File(directory, "course_notes.json")
    private val imageDir = File(directory, "notes")
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(CourseNote.serializer())

    fun all(): List<CourseNote> = synchronized(lock) {
        if (!file.exists()) return emptyList()
        json.decodeFromString(serializer, file.readText())
    }

    fun forCourse(course: String): List<CourseNote> =
        all().filter { it.course == course }.sortedWith(
            compareBy<CourseNote>(
                // 有提醒且未完成的排前面：那才是「要办的事」
                { if (!it.done && it.remindAt != null) 0 else 1 },
                { it.remindAt ?: Long.MAX_VALUE },
                { -it.updatedAt },
            )
        )

    fun upsert(note: CourseNote): List<CourseNote> = mutate { current ->
        val index = current.indexOfFirst { it.id == note.id }
        if (index < 0) current.add(note) else current[index] = note
    }

    fun delete(id: String): List<CourseNote> = mutate { notes -> notes.removeAll { it.id == id } }

    fun setDone(id: String, done: Boolean): List<CourseNote> = mutate { current ->
        val index = current.indexOfFirst { it.id == id }
        if (index >= 0) current[index] = current[index].copy(done = done, updatedAt = System.currentTimeMillis())
    }

    /** Persist a notification batch in one atomic file replacement, only for unchanged remindAt. */
    fun markNotified(expectedRemindAt: Map<String, Long>, at: Long): List<CourseNote> = mutate { current ->
        if (expectedRemindAt.isEmpty()) return@mutate
        current.indices.forEach { index ->
            val note = current[index]
            val expected = expectedRemindAt[note.id]
            if (expected != null && note.remindAt == expected && !note.done && note.notifiedAt == null) {
                current[index] = note.copy(notifiedAt = at)
            }
        }
    }

    private fun mutate(change: (MutableList<CourseNote>) -> Unit): List<CourseNote> = synchronized(lock) {
        val current = all().toMutableList()
        val before = current.flatMap { it.images }.toSet()
        change(current)
        writeAtomically(file, json.encodeToString(serializer, current))
        val retained = current.flatMap { it.images }.toSet()
        (before - retained).forEach { path ->
            val image = File(path)
            if (image.parentFile == imageDir && image.name.startsWith("note_")) {
                runCatching { image.delete() }
            }
        }
        current
    }

    fun clear() = synchronized(lock) {
        file.delete()
        File(directory, "${file.name}.tmp").delete()
        imageDir.deleteRecursively()
        Unit
    }

    fun addImageBytes(bytes: ByteArray): String? = synchronized(lock) {
        runCatching {
            imageDir.mkdirs()
            val target = File(imageDir, "note_${UUID.randomUUID()}.jpg")
            target.writeBytes(bytes)
            target.absolutePath
        }.getOrNull()
    }

    private companion object {
        val lock = Any()
    }
}
