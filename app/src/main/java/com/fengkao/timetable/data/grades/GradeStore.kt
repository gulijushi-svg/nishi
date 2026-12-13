package com.fengkao.timetable.data.grades

import android.content.Context
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.TermFileStore
import java.io.File

/** 成绩单本地缓存：按学期保存明细，并保留最近学期单文件缓存以兼容旧调用。 */
class GradeStore(directory: File) {
    constructor(context: Context) : this(context.filesDir)

    private val files = TermFileStore(
        latestFile = File(directory, "grades_cache.json"),
        termsDirectory = File(directory, "grades"),
        serializer = GradeSnapshot.serializer(),
        termOf = { TermSpec(it.xnm, it.term) },
        fetchedAt = GradeSnapshot::fetchedAt,
    )

    /** 返回本次保存是否成为最新学期；旧学期仍会保存，但不会覆盖 latest。 */
    fun save(snapshot: GradeSnapshot): Boolean = files.save(snapshot)
    fun load(): GradeSnapshot? = loadLatest()
    fun loadLatest(): GradeSnapshot? = files.latest()
    fun load(term: TermSpec): GradeSnapshot? = files.load(term)
    fun terms(): List<TermSpec> = files.terms()
    fun clear() = files.clear()
}
