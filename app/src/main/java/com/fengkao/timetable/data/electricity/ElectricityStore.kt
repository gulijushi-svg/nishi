package com.fengkao.timetable.data.electricity

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

@Serializable
data class WatchedElectricityRoom(
    val roomName: String,
    val roomVerify: String,
    val command: String = DEFAULT_ELECTRICITY_COMMAND,
)

class ElectricityStore(private val directory: File) {
    constructor(context: Context) : this(context.filesDir)

    private val file = File(directory, FILE_NAME)
    private val temporaryFile = File(directory, "$FILE_NAME.tmp")
    private val watchedFile = File(directory, WATCHED_FILE_NAME)
    private val watchedTempFile = File(directory, "$WATCHED_FILE_NAME.tmp")
    private val json = Json { ignoreUnknownKeys = true }

    fun save(snapshot: ElectricitySnapshot) {
        synchronized(lock) {
            val bytes = json.encodeToString(ElectricitySnapshot.serializer(), snapshot)
                .toByteArray(Charsets.UTF_8)
            writeAtomic(bytes, temporaryFile, file)
        }
    }

    fun load(): ElectricitySnapshot? = synchronized(lock) {
        runCatching {
            if (!file.isFile) null
            else json.decodeFromString(ElectricitySnapshot.serializer(), file.readText(Charsets.UTF_8))
        }.getOrNull()
    }

    fun clear() {
        synchronized(lock) {
            runCatching { file.delete() }
            runCatching { temporaryFile.delete() }
        }
    }

    fun purge() = synchronized(lock) {
        listOf(file, temporaryFile, watchedFile, watchedTempFile).forEach { it.delete() }
    }

    fun loadWatchedRooms(): List<WatchedElectricityRoom> = synchronized(lock) {
        runCatching {
            if (!watchedFile.isFile) emptyList()
            else json.decodeFromString(
                ListSerializer(WatchedElectricityRoom.serializer()),
                watchedFile.readText(Charsets.UTF_8),
            )
        }.getOrDefault(emptyList())
    }

    fun addWatchedRoom(room: WatchedElectricityRoom) {
        synchronized(lock) {
            val existing = loadWatchedRooms().filterNot { it.roomVerify == room.roomVerify }
            saveWatchedRoomsInternal(existing + room)
        }
    }

    fun removeWatchedRoom(roomVerify: String): Boolean = synchronized(lock) {
        val existing = loadWatchedRooms()
        val updated = existing.filterNot { it.roomVerify == roomVerify }
        if (updated.size == existing.size) return false
        if (updated.isEmpty()) {
            runCatching { watchedFile.delete() }
            runCatching { watchedTempFile.delete() }
        } else {
            saveWatchedRoomsInternal(updated)
        }
        true
    }

    private fun saveWatchedRoomsInternal(rooms: List<WatchedElectricityRoom>) {
        val bytes = json.encodeToString(
            ListSerializer(WatchedElectricityRoom.serializer()),
            rooms,
        ).toByteArray(Charsets.UTF_8)
        writeAtomic(bytes, watchedTempFile, watchedFile)
    }

    private fun writeAtomic(bytes: ByteArray, temp: File, target: File) {
        if (!directory.exists() && !directory.mkdirs()) throw IOException("宿舍电费缓存目录创建失败")
        try {
            FileOutputStream(temp).use { output ->
                output.write(bytes)
                output.fd.sync()
            }
            try {
                Files.move(
                    temp.toPath(),
                    target.toPath(),
                    StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING,
                )
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(
                    temp.toPath(),
                    target.toPath(),
                    StandardCopyOption.REPLACE_EXISTING,
                )
            }
        } finally {
            if (temp.exists()) temp.delete()
        }
    }

    internal companion object {
        const val FILE_NAME = "electricity_cache.json"
        const val WATCHED_FILE_NAME = "electricity_watched_rooms.json"
        private val lock = Any()
    }
}
