package com.fengkao.timetable.parity

import com.fengkao.timetable.generated.classroom.BuildingClassroomGroup
import com.fengkao.timetable.generated.classroom.EmptyClassroomItem
import com.fengkao.timetable.generated.classroom.EmptyClassroomQuery
import com.fengkao.timetable.generated.electricity.ElectricityParseResult
import com.fengkao.timetable.generated.electricity.ElectricityRoom
import com.fengkao.timetable.generated.electricity.ElectricityService
import com.fengkao.timetable.generated.electricity.ElectricitySnapshot
import com.fengkao.timetable.generated.electricity.Host
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NishiBoundaryTest {
    private class FakeHost(
        private val encrypted: String,
        private val decrypted: String,
    ) : Host {
        var args: List<String>? = null
        val decryptedBodies = mutableListOf<String>()

        override fun encryptRoomQuery(account: String, timestamp: String, randomStr: String): String {
            args = listOf(account, timestamp, randomStr)
            return encrypted
        }

        override fun decryptResponse(raw: String): String {
            decryptedBodies += raw
            return decrypted
        }
    }

    private fun <T> roundTrip(serializer: KSerializer<T>, value: T): T =
        Json.decodeFromString(serializer, Json.encodeToString(serializer, value))

    @Test
    fun `fetchRooms builds opaque request and decrypts response`() {
        val host = FakeHost("opaque-ciphertext", """{"roomlist":[]}""")
        val request = ElectricityService.fetchRooms(host, "acct-1", "1700000000", "nonce-1")
        assertEquals("POST", request.method)
        assertEquals(
            "https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet",
            request.url,
        )
        assertEquals(emptyMap<String, String>(), request.query)
        assertEquals(listOf("acct-1", "1700000000", "nonce-1"), host.args)
        assertEquals(
            mapOf(
                "encryptData" to "opaque-ciphertext",
                "randomStr" to "nonce-1",
                "timestamp" to "1700000000",
                "method" to "getbindroom",
            ),
            request.form,
        )
        assertTrue(
            request.headers.getValue("Content-Type")
                .startsWith("application/x-www-form-urlencoded"),
        )
        assertTrue(request.expired(302, ""))
        assertTrue(request.expired(401, "ignored"))
        assertFalse(request.expired(200, ""))
        assertFalse(request.expired(500, "302"))
        val result = request.parse("opaque-response")
        assertEquals(listOf("opaque-response"), host.decryptedBodies)
        assertEquals(ElectricityParseResult.NotBound, result)
    }

    @Test
    fun `generated electricity results roundtrip through Json`() {
        val success = ElectricityParseResult.Success(
            ElectricitySnapshot(
                listOf(ElectricityRoom("Room A", 1.5, 2.5, true, "v1")),
                123L,
            ),
        )
        assertEquals(success, roundTrip(ElectricityParseResult.serializer(), success))
        val emptySnapshot = ElectricityParseResult.Success(ElectricitySnapshot())
        assertEquals(emptySnapshot, roundTrip(ElectricityParseResult.serializer(), emptySnapshot))
        val emptyCases = listOf<ElectricityParseResult>(
            ElectricityParseResult.NotBound,
            ElectricityParseResult.RoomNotFound,
            ElectricityParseResult.Malformed,
            ElectricityParseResult.Unrecognized,
        )
        for (value in emptyCases) {
            assertEquals(value, roundTrip(ElectricityParseResult.serializer(), value))
        }
    }

    @Test
    fun `generated classroom sample omits computed properties from Json`() {
        val item = EmptyClassroomItem(
            id = "r1",
            code = "A101",
            name = "A101",
            buildingCode = "04",
            buildingName = "Building 4",
            campusId = "1",
            campusName = "Campus 1",
            category = "单班教室",
            seats = 60,
            floor = "1",
            borrowable = true,
        )
        val group = BuildingClassroomGroup(
            buildingCode = "04",
            officialName = "Building 4",
            displayName = "Building 4",
            campusId = "1",
            campusName = "Campus 1",
            rooms = listOf(item),
        )
        val encoded = Json.encodeToString(BuildingClassroomGroup.serializer(), group)
        val computed = listOf(
            "isRegularClassroom",
            "displayBuildingName",
            "totalSeats",
            "freeCount",
        )
        for (key in computed) {
            assertFalse(encoded.contains("\"${key}\""))
        }
        val decoded = Json.decodeFromString(BuildingClassroomGroup.serializer(), encoded)
        assertEquals(group, decoded)
        assertTrue(decoded.rooms.single().isRegularClassroom)
        assertEquals(60, decoded.totalSeats)
        val query = EmptyClassroomQuery(
            xnm = 2025,
            term = 2,
            week = 30,
            dayOfWeek = 2,
            periods = setOf(1, 16),
        )
        val queryJson = Json.encodeToString(EmptyClassroomQuery.serializer(), query)
        val queryComputed = listOf("xqm", "weekMask", "periodMask")
        for (key in queryComputed) {
            assertFalse(queryJson.contains("\"${key}\""))
        }
        assertEquals(query, Json.decodeFromString(EmptyClassroomQuery.serializer(), queryJson))
        assertEquals("12", query.xqm)
        assertEquals(536870912L, query.weekMask)
    }
}
