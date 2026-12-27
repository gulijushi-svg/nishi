package com.fengkao.timetable.data.local

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

internal fun writeAtomically(target: File, text: String) {
    val parent = target.parentFile
    parent?.mkdirs()
    val tmp = File.createTempFile("${target.name}.", ".tmp", parent)
    try {
        tmp.writeText(text)
        try {
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (_: java.nio.file.AtomicMoveNotSupportedException) {
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    } catch (e: Exception) {
        tmp.delete()
        throw e
    }
}
