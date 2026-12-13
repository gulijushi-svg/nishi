package com.fengkao.timetable.data.local

import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import java.io.File
import java.io.IOException
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json

internal class TermFileStore<T : Any>(
    private val latestFile: File,
    private val termsDirectory: File,
    private val serializer: KSerializer<T>,
    private val termOf: (T) -> TermSpec,
    private val fetchedAt: (T) -> Long,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val order = compareBy<T>({ termOf(it).rank }, fetchedAt)

    @Synchronized
    fun save(value: T): Boolean {
        val latest = read(latestFile)
        if (latest != null) migrate(latest)
        val incoming = termOf(value)
        val current = snapshots(latest).maxWithOrNull(order)
        val replaceLatest = TermCalculator.shouldReplaceLatest(current?.let(termOf), incoming)
        val encoded = json.encodeToString(serializer, value)
        writeAtomically(termFile(incoming), encoded)
        if (replaceLatest) writeAtomically(latestFile, encoded)
        return replaceLatest
    }

    @Synchronized
    fun latest(): T? = snapshots(readLegacy()).maxWithOrNull(order)

    @Synchronized
    fun load(term: TermSpec): T? {
        val stored = read(termFile(term))?.takeIf { termOf(it) == term }
        val legacy = readLegacy()?.takeIf { termOf(it) == term }
        return listOfNotNull(stored, legacy).maxByOrNull(fetchedAt)
    }

    @Synchronized
    fun terms(): List<TermSpec> =
        snapshots(readLegacy()).map(termOf).distinct().sortedBy { it.rank }.toList()

    @Synchronized
    fun clear() {
        latestFile.delete()
        File(latestFile.parentFile, "${latestFile.name}.tmp").delete()
        if (termsDirectory.exists()) termsDirectory.deleteRecursively()
    }

    private fun snapshots(latest: T?): Sequence<T> = sequence {
        if (latest != null) yield(latest)
        for (file in termsDirectory.listFiles().orEmpty()) {
            if (!TERM_FILE.matches(file.name)) continue
            val value = read(file) ?: continue
            if (termFile(termOf(value)) == file) yield(value)
        }
    }

    private fun readLegacy(): T? {
        val latest = read(latestFile) ?: return null
        try {
            migrate(latest)
        } catch (_: IOException) {
            return latest
        }
        return latest
    }

    private fun migrate(legacy: T) {
        val target = termFile(termOf(legacy))
        if (!target.exists()) writeAtomically(target, json.encodeToString(serializer, legacy))
    }

    private fun termFile(term: TermSpec) = File(termsDirectory, "${term.xnm}_${term.term}.json")

    private fun read(file: File): T? = try {
        if (file.isFile) json.decodeFromString(serializer, file.readText()) else null
    } catch (_: IOException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    private companion object {
        val TERM_FILE = Regex("""\d+_\d+\.json""")
    }
}
