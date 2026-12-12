package com.fengkao.timetable.data.local

import android.content.Context
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.model.CachedSchedule
import java.io.File

/** 课表本地缓存（应用私有目录 JSON 文件），保证离线可看、秒开 */
class ScheduleCache(directory: File) {
    constructor(context: Context) : this(context.filesDir)

    private val files = TermFileStore(
        latestFile = File(directory, "schedule_cache.json"),
        termsDirectory = File(directory, "schedule_terms"),
        serializer = CachedSchedule.serializer(),
        termOf = { TermSpec(it.xnm, it.term) },
        fetchedAt = CachedSchedule::fetchedAt,
    )

    fun save(schedule: CachedSchedule): Boolean = files.save(schedule)
    fun load(): CachedSchedule? = files.latest()
    fun load(term: TermSpec): CachedSchedule? = files.load(term)
    fun clear() = files.clear()
}
