package com.fengkao.timetable.data.electricity

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.electricity.normalizeAccount as genNormalizeAccount
import kotlinx.serialization.Serializable

object ElectricityAccount {
    private val studentIdPattern = Regex("""\d{4,32}""")

    fun normalize(raw: String): String = NishiRollout.execute(
        domain = NishiDomain.ELECTRICITY,
        native = { raw.trim().takeIf(studentIdPattern::matches).orEmpty() },
        generated = { genNormalizeAccount(raw) },
    )
}

@Serializable
data class ElectricityRoom(
    val roomName: String,
    val usedKwh: Double,
    val remainingKwh: Double,
    val isPoweredOn: Boolean,
    val roomVerify: String = "",
)

@Serializable
data class ElectricitySnapshot(
    val rooms: List<ElectricityRoom> = emptyList(),
    val fetchedAt: Long = 0L,
)

@Serializable
sealed interface ElectricityParseResult {
    @Serializable
    data class Success(val snapshot: ElectricitySnapshot) : ElectricityParseResult

    @Serializable
    data object NotBound : ElectricityParseResult

    @Serializable
    data object RoomNotFound : ElectricityParseResult

    @Serializable
    data object Malformed : ElectricityParseResult

    @Serializable
    data object Unrecognized : ElectricityParseResult
}
