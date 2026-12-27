package com.fengkao.timetable.data.local

import android.content.Context
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.TermCalculator
import kotlinx.serialization.json.Json
import java.io.File

/** 课表本地缓存（应用私有目录 JSON 文件），保证离线可看、秒开 */
class ScheduleCache(directory: File) {
    constructor(context: Context) : this(context.filesDir)

    private val file: File = File(directory, "schedule_cache.json")
    private val changes = CourseChangeStore(directory)
    private val terms = File(directory, "schedule_terms")
    private val json = Json { ignoreUnknownKeys = true }

    @Synchronized fun save(schedule: CachedSchedule): Boolean {
        val previous = load(TermSpec(schedule.xnm, schedule.term))
        if (schedule.courses.isEmpty() && !previous?.courses.isNullOrEmpty()) return false
        val encoded = json.encodeToString(CachedSchedule.serializer(), schedule)
        // Preserve the pre-v1.5 single-file cache before replacing it with a new semester.
        val legacy = read(file)
        if (legacy != null) {
            val previousFile = File(terms, "${legacy.xnm}_${legacy.term}.json")
            if (!previousFile.exists()) writeAtomically(previousFile,
                json.encodeToString(CachedSchedule.serializer(), legacy))
        }
        val latest = load()
        val newerOrSame = TermCalculator.shouldReplaceLatest(
            latest?.let { TermSpec(it.xnm, it.term) }, TermSpec(schedule.xnm, schedule.term))
        writeAtomically(File(terms, "${schedule.xnm}_${schedule.term}.json"), encoded)
        if (newerOrSame) {
            writeAtomically(file, encoded)
            changes.save(scheduleChanges(previous, schedule))
        }
        return newerOrSame
    }

    @Synchronized fun load(): CachedSchedule? =
        (listOfNotNull(read(file)) + terms.listFiles().orEmpty()
            .filter { it.isFile && it.name.endsWith(".json") }
            .mapNotNull(::read))
            .maxWithOrNull(compareBy<CachedSchedule>({ TermSpec(it.xnm, it.term).rank }, { it.fetchedAt }))

    @Synchronized fun load(term: TermSpec): CachedSchedule? =
        read(File(terms, "${term.xnm}_${term.term}.json"))
            ?: load()?.takeIf { it.xnm == term.xnm && it.term == term.term }

    private fun read(target: File): CachedSchedule? = runCatching {
        if (!target.exists()) null else json.decodeFromString(CachedSchedule.serializer(), target.readText())
    }.getOrNull()

    @Synchronized fun clear() {
        changes.clear()
        File(file.parentFile, "${file.name}.tmp").delete()
        runCatching { file.delete() }
        runCatching { terms.deleteRecursively() }
    }
}
