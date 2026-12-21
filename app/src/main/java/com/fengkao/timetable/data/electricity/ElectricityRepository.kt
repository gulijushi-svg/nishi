package com.fengkao.timetable.data.electricity

import kotlinx.coroutines.ensureActive

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.SocketTimeoutException

sealed interface ElectricityResult {
    data class Success(val snapshot: ElectricitySnapshot) : ElectricityResult
    data object NotBound : ElectricityResult
    data object RoomNotFound : ElectricityResult
    data object Unavailable : ElectricityResult
}

class ElectricityRepository(
    context: Context?,
    private val api: ElectricityApi = ElectricityApi(),
    private val store: ElectricityStore = ElectricityStore(checkNotNull(context) { "context required when store not provided" }),
) {
    suspend fun fetch(account: String): ElectricityResult = withContext(Dispatchers.IO) {
        val studentId = ElectricityAccount.normalize(account)
        val watched = store.loadWatchedRooms()
        if (studentId.isBlank() && watched.isEmpty()) return@withContext ElectricityResult.RoomNotFound
        try {
            val mergedRooms = LinkedHashMap<String, ElectricityRoom>()
            var primaryResult: ElectricityParseResult? = null
            if (studentId.isNotBlank()) {
                val parsed = try {
                    ElectricityParser.parse(api.fetch(studentId, DEFAULT_ELECTRICITY_COMMAND))
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    if (watched.isEmpty()) return@withContext ElectricityResult.Unavailable
                    null
                }
                primaryResult = parsed
                if (parsed is ElectricityParseResult.Success) {
                    for (room in parsed.snapshot.rooms) {
                        mergedRooms[room.roomVerify.ifBlank { room.roomName }] = room
                    }
                }
            }
            for (item in watched) {
                if (item.roomVerify in mergedRooms) continue
                ensureActive()
                val detailRaw = try {
                    api.roomDetail(studentId, item.roomVerify, item.command)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    continue
                }
                val detailParsed = ElectricityParser.parse(detailRaw)
                if (detailParsed is ElectricityParseResult.Success) {
                    for (room in detailParsed.snapshot.rooms) {
                        val normalized = room.copy(
                            roomName = room.roomName.takeUnless { it == item.roomVerify } ?: item.roomName,
                            roomVerify = room.roomVerify.ifBlank { item.roomVerify },
                        )
                        mergedRooms[normalized.roomVerify.ifBlank { normalized.roomName }] = normalized
                    }
                }
            }
            ensureActive()
            if (mergedRooms.isNotEmpty()) {
                val snapshot = ElectricitySnapshot(
                    rooms = mergedRooms.values.toList(),
                    fetchedAt = System.currentTimeMillis(),
                )
                runCatching { store.save(snapshot) }
                return@withContext ElectricityResult.Success(snapshot)
            }
            when (primaryResult) {
                is ElectricityParseResult.Success -> {
                    runCatching { store.save(primaryResult.snapshot) }
                    ElectricityResult.Success(primaryResult.snapshot)
                }
                ElectricityParseResult.NotBound -> {
                    runCatching { store.clear() }
                    ElectricityResult.NotBound
                }
                ElectricityParseResult.RoomNotFound -> {
                    runCatching { store.clear() }
                    ElectricityResult.RoomNotFound
                }
                ElectricityParseResult.Malformed,
                ElectricityParseResult.Unrecognized,
                null,
                -> ElectricityResult.Unavailable
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: SocketTimeoutException) {
            ElectricityResult.Unavailable
        } catch (_: IOException) {
            ElectricityResult.Unavailable
        } catch (_: Exception) {
            ElectricityResult.Unavailable
        }
    }

    suspend fun zones(account: String): List<ElectricityArea> = withContext(Dispatchers.IO) {
        val primary = runCatching {
            ElectricityBindingParser.parseAreas(api.zones(account, DEFAULT_ELECTRICITY_COMMAND), DEFAULT_ELECTRICITY_COMMAND)
        }.getOrDefault(emptyList())
        val secondary = runCatching {
            ElectricityBindingParser.parseAreas(api.zones(account, ALT_ELECTRICITY_COMMAND), ALT_ELECTRICITY_COMMAND)
        }.getOrDefault(emptyList())
        if (secondary.isEmpty()) return@withContext primary
        val seen = primary.map { "${it.id}_${it.name}" }.toHashSet()
        primary + secondary.filter { "${it.id}_${it.name}" !in seen }
    }

    suspend fun builds(
        account: String,
        zoneId: Int,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): List<ElectricityArea> = withContext(Dispatchers.IO) {
        runCatching {
            ElectricityBindingParser.parseAreas(api.builds(account, zoneId, command), command)
        }.getOrDefault(emptyList())
    }

    /** 并行拉取所有校区的楼栋，供跨校区搜索（如直接搜索「西区三号楼」「怡馨」「3号楼」）。 */
    suspend fun allZoneBuildings(
        account: String,
        zones: List<ElectricityArea>,
    ): List<ElectricityZoneBuilding> = withContext(Dispatchers.IO) {
        coroutineScope {
            zones.map { zone ->
                async {
                    builds(account, zone.id, zone.command).map { building ->
                        ElectricityZoneBuilding(zone = zone, building = building)
                    }
                }
            }.awaitAll().flatten()
        }
    }

    suspend fun floors(
        account: String,
        buildId: Int,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): List<ElectricityArea> = withContext(Dispatchers.IO) {
        runCatching {
            ElectricityBindingParser.parseAreas(api.floors(account, buildId, command), command)
        }.getOrDefault(emptyList())
    }

    suspend fun rooms(
        account: String,
        floorId: Int,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): List<ElectricityArea> = withContext(Dispatchers.IO) {
        runCatching {
            ElectricityBindingParser.parseAreas(api.rooms(account, floorId, command), command)
        }.getOrDefault(emptyList())
    }

    suspend fun bindRoom(
        account: String,
        zoneId: Int,
        buildId: Int,
        floorId: Int,
        roomNum: Int,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): ElectricityBindOutcome = withContext(Dispatchers.IO) {
        try {
            ElectricityBindingParser.parseBind(api.bindRoom(account, zoneId, buildId, floorId, roomNum, command))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            ElectricityBindOutcome.Unavailable
        }
    }

    /**
     * 优先走完美校园服务端 `bindroom`；若学号尚未在完美校园开户或该楼栋不支持服务端写入，
     * 按 Mokusei-Hana/WMXY 的 `SWAERoomVerify.candidates` + `h5_getstuindexpage` 直查房间表计并保存到本地关注列表。
     */
    suspend fun bindOrWatchRoom(
        account: String,
        zone: ElectricityArea?,
        build: ElectricityArea?,
        floor: ElectricityArea?,
        room: ElectricityArea,
        preferredVerify: String = "",
    ): ElectricityBindOutcome = withContext(Dispatchers.IO) {
        val command = room.command
        val displayRoomName = listOfNotNull(zone?.name, build?.name, floor?.name, room.name)
            .distinct()
            .joinToString("-")
            .ifBlank { room.name }
        var bindFailure: ElectricityBindOutcome? = null
        if (account.isNotBlank() && zone != null && build != null && floor != null) {
            when (val bound = bindRoom(account, zone.id, build.id, floor.id, room.id, command)) {
                is ElectricityBindOutcome.Success -> return@withContext bound
                else -> bindFailure = bound
            }
        }
        val candidates = ElectricityBuildingSearch.roomVerifyCandidates(
            zoneId = zone?.id,
            buildId = build?.id,
            floorId = floor?.id,
            room = room,
            preferredVerify = preferredVerify,
        )
        for (candidate in candidates) {
            val parsed = runCatching {
                ElectricityParser.parse(api.roomDetail(account, candidate, command))
            }.getOrNull()
            if (parsed is ElectricityParseResult.Success && parsed.snapshot.rooms.isNotEmpty()) {
                val matched = parsed.snapshot.rooms.first()
                val verify = matched.roomVerify.ifBlank { candidate }
                val finalName = matched.roomName.takeUnless { it.isBlank() || it == verify } ?: displayRoomName
                runCatching {
                    store.addWatchedRoom(
                        WatchedElectricityRoom(
                            roomName = finalName,
                            roomVerify = verify,
                            command = command,
                        )
                    )
                }
                return@withContext ElectricityBindOutcome.Success(finalName)
            }
        }
        bindFailure ?: ElectricityBindOutcome.Failed("未能读取该房间电表信息，请确认楼栋与房间号是否正确")
    }

    suspend fun unbindRoom(account: String, roomVerify: String): ElectricityBindOutcome =
        withContext(Dispatchers.IO) {
            val removedLocal = store.removeWatchedRoom(roomVerify)
            if (account.isBlank()) {
                return@withContext if (removedLocal) ElectricityBindOutcome.Success("房间")
                else ElectricityBindOutcome.Failed("请先在电费页补录学号后再解绑")
            }
            try {
                val outcome = ElectricityBindingParser.parseBind(api.unbindRoom(account, roomVerify))
                if (removedLocal && outcome !is ElectricityBindOutcome.Success) {
                    ElectricityBindOutcome.Success("房间")
                } else {
                    outcome
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (removedLocal) ElectricityBindOutcome.Success("房间")
                else ElectricityBindOutcome.Unavailable
            }
        }

    suspend fun roomByAccount(account: String, accountNum: String): ElectricityArea? = withContext(Dispatchers.IO) {
        accountRoom(account, accountNum)?.let {
            ElectricityArea(id = it.roomNum, name = it.roomName, command = it.command, roomVerify = it.roomVerify)
        }
    }

    suspend fun accountRoom(account: String, accountNum: String): ElectricityAccountRoom? = withContext(Dispatchers.IO) {
        val trimmed = accountNum.trim()
        if (trimmed.isBlank()) return@withContext null
        for (cmd in listOf(DEFAULT_ELECTRICITY_COMMAND, ALT_ELECTRICITY_COMMAND)) {
            val found = runCatching {
                ElectricityBindingParser.parseAccountRoom(api.roomByAccount(account, trimmed, cmd), cmd)
            }.getOrNull()
            if (found != null) return@withContext found
        }
        null
    }
}
