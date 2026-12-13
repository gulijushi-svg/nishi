package com.fengkao.timetable.data.local

import java.io.File
import java.io.IOException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

internal fun writeAtomically(target: File, text: String) {
    val parent = target.parentFile ?: throw IOException("无效的存储目录")
    if (!parent.isDirectory && !parent.mkdirs() && !parent.isDirectory) {
        throw IOException("无法创建存储目录")
    }
    val temporary = File.createTempFile(target.name, ".tmp", parent)
    try {
        temporary.writeText(text, Charsets.UTF_8)
        try {
            Files.move(temporary.toPath(), target.toPath(),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(temporary.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    } finally {
        temporary.delete()
    }
}
