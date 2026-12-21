package com.fengkao.timetable.data.local

import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.ChangeType

import android.content.Context
import com.fengkao.timetable.data.model.CourseChange
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

/**
 * 课程异动记录：每次课表同步时对比新旧课表，
 * 检测「新增 / 取消 / 调整（时间或教室变化）」并覆盖保存为最近一次同步的异动列表。
 */
class CourseChangeStore(directory: File) {
    constructor(context: Context) : this(context.filesDir)

    private val file: File = File(directory, "course_changes.json")
    private val json = Json { ignoreUnknownKeys = true }

    fun save(changes: List<CourseChange>) {
        runCatching {
            writeAtomically(file, json.encodeToString(ListSerializer(CourseChange.serializer()), changes))
        }
    }

    fun load(): List<CourseChange> = runCatching {
        if (!file.exists()) return emptyList()
        json.decodeFromString(ListSerializer(CourseChange.serializer()), file.readText())
    }.getOrDefault(emptyList())

    fun clear() {
        file.delete()
        File(file.parentFile, "${file.name}.tmp").delete()
    }
}

/** Compare a multiset of lesson slots. Match unchanged slots first so reordering a split course is a no-op. */
internal fun scheduleChanges(old: CachedSchedule?, new: CachedSchedule): List<CourseChange> {
    if (old == null || old.xnm != new.xnm || old.term != new.term ||
        old.source != new.source || old.student.studentId.isBlank() ||
        old.student.studentId != new.student.studentId || old.courses.isEmpty() || new.courses.isEmpty()
    ) return emptyList()

    fun CourseBlock.slot(): String = buildString {
        append("周").append("一二三四五六日".getOrNull(dayOfWeek - 1) ?: '?')
        append(" ${startPeriod}-${endPeriod}节")
        if (place.isNotBlank()) append(" · ${place.trim()}")
        if (weeks.isNotEmpty()) append(" · 第${weeks.distinct().sorted().joinToString(",")}周")
    }
    fun grouped(value: CachedSchedule) = value.courses.groupBy { it.name.trim() }
    val previous = grouped(old)
    val current = grouped(new)
    return buildList {
        for (name in previous.keys + current.keys) {
            val left = previous[name].orEmpty().map { it.slot() }.sorted().toMutableList()
            val right = current[name].orEmpty().map { it.slot() }.sorted().filterNot { left.remove(it) }
            for (i in 0 until maxOf(left.size, right.size)) {
                val before = left.getOrNull(i)
                val after = right.getOrNull(i)
                val (type, detail) = when {
                    before == null -> ChangeType.ADDED to after.orEmpty()
                    after == null -> ChangeType.REMOVED to before
                    else -> ChangeType.CHANGED to "$before → $after"
                }
                add(CourseChange(type, name, detail, new.fetchedAt))
            }
        }
    }
}
