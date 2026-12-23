package com.fengkao.timetable.parity

import com.fengkao.timetable.data.classroom.BuildingClassroomGroup as NativeGroup
import com.fengkao.timetable.data.classroom.BuildingOption as NativeBuilding
import com.fengkao.timetable.data.classroom.CampusOption as NativeCampus
import com.fengkao.timetable.data.classroom.EmptyClassroomItem as NativeItem
import com.fengkao.timetable.data.classroom.EmptyClassroomMeta as NativeMeta
import com.fengkao.timetable.data.classroom.EmptyClassroomParser as NativeClassroom
import com.fengkao.timetable.data.classroom.EmptyClassroomQuery as NativeQuery
import com.fengkao.timetable.data.classroom.friendlyBuildingName as nativeFriendly
import com.fengkao.timetable.data.electricity.ElectricityAccount as NativeAccount
import com.fengkao.timetable.data.electricity.ElectricityParseResult as NativeResult
import com.fengkao.timetable.data.electricity.ElectricityParser as NativeElectricity
import com.fengkao.timetable.data.electricity.ElectricityRoom as NativeRoom
import com.fengkao.timetable.data.electricity.ElectricitySnapshot as NativeSnapshot
import com.fengkao.timetable.generated.classroom.BuildingClassroomGroup as GenGroup
import com.fengkao.timetable.generated.classroom.BuildingOption as GenBuilding
import com.fengkao.timetable.generated.classroom.CampusOption as GenCampus
import com.fengkao.timetable.generated.classroom.EmptyClassroomItem as GenItem
import com.fengkao.timetable.generated.classroom.EmptyClassroomMeta as GenMeta
import com.fengkao.timetable.generated.classroom.EmptyClassroomQuery as GenQuery
import com.fengkao.timetable.generated.classroom.friendlyBuildingName as genFriendly
import com.fengkao.timetable.generated.classroom.groupByBuilding as genGroupByBuilding
import com.fengkao.timetable.generated.classroom.groupRoomsByFloor as genGroupRoomsByFloor
import com.fengkao.timetable.generated.classroom.parseClassrooms as genParseClassrooms
import com.fengkao.timetable.generated.classroom.parseMeta as genParseMeta
import com.fengkao.timetable.generated.electricity.ElectricityParseResult as GenResult
import com.fengkao.timetable.generated.electricity.ElectricityRoom as GenRoom
import com.fengkao.timetable.generated.electricity.ElectricitySnapshot as GenSnapshot
import com.fengkao.timetable.generated.electricity.normalizeAccount as genNormalize
import com.fengkao.timetable.generated.electricity.parse as genParseE
import com.fengkao.timetable.generated.electricity.parseRoot as genParseRootE
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class NishiDifferentialTest {
    private fun GenRoom.toNative() =
        NativeRoom(roomName, usedKwh, remainingKwh, isPoweredOn, roomVerify)

    private fun GenSnapshot.toNative() =
        NativeSnapshot(rooms.map { it.toNative() }, fetchedAt)

    private fun GenResult.toNative(): NativeResult = when (this) {
        is GenResult.Success -> NativeResult.Success(snapshot.toNative())
        GenResult.NotBound -> NativeResult.NotBound
        GenResult.RoomNotFound -> NativeResult.RoomNotFound
        GenResult.Malformed -> NativeResult.Malformed
        GenResult.Unrecognized -> NativeResult.Unrecognized
    }

    private fun GenCampus.toNative() = NativeCampus(id, name)

    private fun GenBuilding.toNative() = NativeBuilding(code, name, campusId, displayName)

    private fun GenItem.toNative() = NativeItem(
        id,
        code,
        name,
        buildingCode,
        buildingName,
        campusId,
        campusName,
        category,
        seats,
        floor,
        borrowable,
    )

    private fun GenGroup.toNative() = NativeGroup(
        buildingCode,
        officialName,
        displayName,
        campusId,
        campusName,
        rooms.map { it.toNative() },
    )

    private fun GenMeta.toNative() = NativeMeta(
        campuses.map { it.toNative() },
        buildings.map { it.toNative() },
        currentWeek,
        currentDayOfWeek,
        totalWeeks,
    )

    private fun assertElectricity(raw: String, fetchedAt: Long = 1_700_000_000_123L) =
        assertEquals(
            "parse ${raw.take(120)}",
            NativeElectricity.parse(raw, fetchedAt),
            genParseE(raw, fetchedAt).toNative(),
        )

    private fun assertElectricity(root: JSONObject, fetchedAt: Long = 1_700_000_000_123L) {
        assertEquals(
            NativeElectricity.parse(root, fetchedAt),
            genParseRootE(root, fetchedAt).toNative(),
        )
        assertElectricity(root.toString(), fetchedAt)
    }

    private fun quoted(raw: String, layers: Int) =
        (0 until layers).fold(raw) { s, _ -> JSONObject.quote(s) }

    private fun bodies(raw: String, depth: Int) =
        (0 until depth).fold(raw) { s, _ -> """{"body":$s}""" }

    private fun assertMeta(xqjc: String?, qtlb: String?) =
        assertEquals(
            NativeClassroom.parseMeta(xqjc, qtlb),
            genParseMeta(xqjc, qtlb).toNative(),
        )

    private fun parseBoth(json: String): Pair<List<NativeItem>, List<GenItem>> {
        val native = NativeClassroom.parseClassrooms(json)
        val generated = genParseClassrooms(json)
        assertEquals(native, generated.map { it.toNative() })
        assertEquals(native.map { it.isRegularClassroom }, generated.map { it.isRegularClassroom })
        assertEquals(
            native.map { it.displayBuildingName },
            generated.map { it.displayBuildingName },
        )
        return native to generated
    }

    private fun assertGroups(
        native: List<NativeItem>,
        generated: List<GenItem>,
        campusId: String = "",
        regularOnly: Boolean = true,
        searchQuery: String = "",
    ) {
        val a = NativeClassroom.groupByBuilding(native, campusId, regularOnly, searchQuery)
        val b = genGroupByBuilding(generated, campusId, regularOnly, searchQuery)
        assertEquals(a, b.map { it.toNative() })
        assertEquals(a.map { it.totalSeats }, b.map { it.totalSeats })
        assertEquals(a.map { it.freeCount }, b.map { it.freeCount })
    }

    private fun assertFloors(native: List<NativeItem>, generated: List<GenItem>) {
        val a = NativeClassroom.groupRoomsByFloor(native)
        val b = genGroupRoomsByFloor(generated)
        assertEquals(a.map { it.first }, b.map { it.label })
        assertEquals(
            a.map { it.second },
            b.map { group -> group.rooms.map { it.toNative() } },
        )
    }

    private fun assertQuery(
        term: Int,
        week: Int,
        periods: Set<Int>,
        campusId: String = "1",
        buildingCode: String = "04",
    ) {
        val n = NativeQuery(2025, term, week, 2, periods, campusId, buildingCode)
        val g = GenQuery(2025, term, week, 2, periods, campusId, buildingCode)
        assertEquals(
            listOf(n.xnm, n.term, n.week, n.dayOfWeek, n.periods, n.campusId, n.buildingCode),
            listOf(g.xnm, g.term, g.week, g.dayOfWeek, g.periods, g.campusId, g.buildingCode),
        )
        assertEquals(n.xqm, g.xqm)
        assertEquals(n.weekMask(), g.weekMask)
        assertEquals(n.periodMask(), g.periodMask)
    }

    @Test
    fun `electricity account normalization matches`() {
        val raws = listOf(
            "", " ", "\t\n", "123", "1234", " 1234 ", "\t1234\n", "20240001", "0000",
            "12345678901234567890123456789012",
            "123456789012345678901234567890123",
            "+1234", "-1234", "12 34", "12a4", "1234\n5678",
            "１２３４", "١٢٣٤", "1234\u0000", "\u00A01234\u00A0", "1234\u000B", " 1234\u2003",
        )
        for (raw in raws) assertEquals(NativeAccount.normalize(raw), genNormalize(raw))
        for (length in 0..40) {
            val digits = "7".repeat(length)
            for (raw in listOf(digits, "  $digits  ", "\t$digits\n")) {
                assertEquals(NativeAccount.normalize(raw), genNormalize(raw))
            }
        }
    }

    @Test
    fun `electricity envelopes wrappers and json overloads match`() {
        val payload = JSONObject()
            .put("roomfullname", "R")
            .put("roomverify", "v")
            .put(
                "detaillist",
                JSONArray().put(
                    JSONObject()
                        .put("use", 12.5)
                        .put("odd", 3.5)
                        .put("status", 1),
                ),
            )
        val payloadJson = payload.toString()
        for (ts in listOf(0L, -1L, 1_700_000_000_123L, Long.MAX_VALUE, Long.MIN_VALUE)) {
            assertElectricity(payload, ts)
        }
        for (k in 0..6) assertElectricity(quoted(payloadJson, k))
        for (k in 1..6) assertElectricity("""{"body":${quoted(payloadJson, k)}}""")
        for (d in 0..4) assertElectricity(bodies(payloadJson, d))
        for (d in 1..4) {
            for (k in 1..5) assertElectricity(bodies(quoted(payloadJson, k), d))
        }
        val inner = bodies(payloadJson, 1)
        assertElectricity(JSONObject().put("body", inner))
        assertElectricity(JSONObject().put("body", JSONObject().put("body", inner)))
        val roots = listOf(
            JSONObject().put("body", "{"),
            JSONObject().put("body", ""),
            JSONObject().put("body", "   "),
            JSONObject().put("body", "").put("message_", "学号查不到"),
            JSONObject().put("body", "   ").put("message_", "账号不存在"),
            JSONObject().put("body", JSONObject.NULL),
            JSONObject().put("body", JSONObject.NULL).put("message", "学号查不到"),
            JSONObject().put("body", JSONArray().put(1)),
            JSONObject().put("body", 5),
            JSONObject().put("body", true),
            JSONObject().put("body", payload),
            JSONObject().put("body", JSONObject().put("body", payload)),
            JSONObject().put(
                "body",
                JSONObject().put("body", JSONObject().put("body", payload)),
            ),
            JSONObject().put(
                "body",
                """{"roomfullname":"R","detaillist":[{"use":1,"odd":2}]}""",
            ),
            JSONObject()
                .put("roomfullname", 101)
                .put("roomverify", 202L)
                .put(
                    "detaillist",
                    JSONArray().put(
                        JSONObject()
                            .put("use", 4294967297L)
                            .put("odd", 1.25f)
                            .put("status", 1.0),
                    ),
                ),
            JSONObject()
                .put("roomfullname", true)
                .put(
                    "detaillist",
                    JSONArray().put(
                        JSONObject().put("use", 7).put("odd", 8).put("status", 1),
                    ),
                ),
            JSONObject().put(
                "body",
                JSONObject().put(
                    "roomlist",
                    JSONArray().put(
                        JSONObject()
                            .put("roomfullname", "ListRoom")
                            .put(
                                "detaillist",
                                JSONArray()
                                    .put(JSONObject.NULL)
                                    .put(
                                        JSONObject()
                                            .put("use", 4)
                                            .put("odd", 5)
                                            .put("status", 1),
                                    ),
                            ),
                    ),
                ),
            ),
            JSONObject().put(
                "body",
                JSONObject().put(
                    "roomlist",
                    JSONArray()
                        .put(JSONObject().put("roomfullname", "X"))
                        .put(JSONObject.NULL),
                ),
            ),
        )
        for (root in roots) assertElectricity(root)
        for (k in 1..5) assertElectricity(JSONObject().put("body", quoted(payloadJson, k)))
        val nonObjects = listOf<Pair<Any, String>>(
            JSONArray() to "[]",
            JSONArray().put(1) to "[1]",
            JSONArray().put("x") to "[\"x\"]",
            JSONObject.NULL to "null",
            42 to "42",
            1.5 to "1.5",
            true to "true",
        )
        for ((root, raw) in nonObjects) {
            assertEquals(
                NativeElectricity.parse(raw, 9L),
                genParseRootE(root, 9L).toNative(),
            )
        }
    }

    @Test
    fun `electricity raw branch corpus matches`() {
        val rawCases = listOf(
            "", " ", "\n\t", "{not-json", "{", "}", "[", "]", "\"plain\"", "\"abc\"",
            "\"{not-json}\"", "\u0000{\"a\":1}", "null", "true", "false", "123", "1.5", "[]",
            "[{}]", "\"{}\"", "\"[1]\"", "\"null\"",
            """{"a":}""",
            """{"a":1} trailing""",
            """{"a":1}{"b":2}""",
            """{"a":1},""",
            """{"body":""}""",
            """{"body":"   "}""",
            """{"body":"\n\t"}""",
            """{"body":"{not json"}""",
            """{"body":"\"\""}""",
            """{"body":"\"abc\""}""",
            "{}",
            """{"body":{}}""",
            """{"body":{"body":{}}}""",
            """{"body":null}""",
            """{"body":42}""",
            """{"body":true}""",
            """{"body":[]}""",
            """{"body":"[]"}""",
            """{"body":"null"}""",
            """{"body":"42"}""",
            """{"body":"true"}""",
            """{"unexpected":true}""",
            """{"a":1,}""",
            """{"a":1;}""",
            """{'a':1}""",
            """{a:1}""",
            """{"roomfullname":"R","detaillist":[{"use":1,"odd":2,"status":1}]}  \n\t""",
            """{"roomfullname":"R","detaillist":[{"use":1,"odd":2,"status":1}]}""" + "\u0000junk",
            """{"roomfullname":"\u5357\u6821\u533a","detaillist":[{"use":1,"odd":2,"status":1}]}""",
            """{"roomfullname":"A","roomfullname":"B","detaillist":[{"use":1,"odd":2,"status":1}]}""",
            """{"roomfullname":"R","detaillist":[{"use":1,"odd":2,"status":1}]}/*x*/""",
            """/*x*/{"roomfullname":"R"}""",
            "\uFEFF{\"roomfullname\":\"R\"}",
            """{'roomfullname':'R','detaillist':[{'use':1,'odd':2,'status':1}]}""",
            """{roomfullname:"R",detaillist:[{use:1,odd:2,status:1}]}""",
        )
        rawCases.forEach { assertElectricity(it) }
        val validA = """{"roomfullname":"A","detaillist":[{"use":1,"odd":2,"status":1}]}"""
        val roomlistCases = listOf(
            """{"result_":"true","body":{"result":"0","roomlist":[]}}""",
            """{"message":"学号查不到","body":{"roomlist":[]}}""",
            """{"body":{"roomlist":[],"existflag":"0"}}""",
            """{"body":{"roomlist":[{"roomfullname":"A","detaillist":[{"use":1,"odd":2,"status":1}]},{"roomfullname":"B","detaillist":[{"use":3,"odd":4,"status":0}]},{"roomfullname":"A","detaillist":[{"use":1,"odd":2,"status":1}]}]}}""",
            """{"body":"{\"roomlist\":[]}"}""",
        )
        for (raw in roomlistCases) assertElectricity(raw)
        for (v in listOf("null", "{}", "\"[]\"", "5", "true")) {
            assertElectricity("""{"body":{"roomlist":$v}}""")
            assertElectricity("""{"message":"学号查不到","body":{"roomlist":$v}}""")
        }
        val badMembers = listOf(
            "null",
            "\"x\"",
            "5",
            "[]",
            "{}",
            """{"roomfullname":""}""",
            """{"roomfullname":"X"}""",
            """{"roomfullname":"X","detaillist":[]}""",
            """{"roomfullname":"X","detaillist":[{"use":1,"odd":"bad"}]}""",
        )
        for (bad in badMembers) {
            assertElectricity("""{"body":{"roomlist":[$validA,$bad]}}""")
            assertElectricity("""{"message":"学号查不到","body":{"roomlist":[$validA,$bad]}}""")
        }
        for (v in listOf("\"0\"", "0", "0.0", "\" 0 \"", "\"00\"", "\"\"", "null", "false", "true")) {
            assertElectricity("""{"existflag":$v}""")
        }
        val detailMeters = listOf(
            """{"use":1,"odd":2}""",
            """{"todayuse":3,"odd":2}""",
            """{"todayuse":"bad","odd":2}""",
            """{"todayUse":3,"odd":2}""",
            """{"use":1,"odd":2,"status":1}""",
            """{"use":1,"odd":2,"remaining":5}""",
            """{"use":null,"todayuse":3,"odd":2}""",
            """{"use":"bad","todayuse":3,"odd":2}""",
            """{"use":1,"odd":"bad","remaining":5}""",
            """{"use":1,"odd":null,"remaining":5}""",
            """{"use":1,"remaining":5}""",
            """{"use":1}""",
            "{}",
        )
        detailMeters.forEach { assertElectricity("""{"roomfullname":"R","detaillist":[$it]}""") }
        val modMeters = listOf(
            """{"use":1,"odd":2}""",
            """{"use":2,"odd":3,"status":1}""",
            """{"todayuse":3,"odd":2}""",
            """{"todayUse":4,"odd":2}""",
            """{"todayuse":"bad","todayUse":4,"odd":2}""",
            """{"todayuse":null,"todayUse":4,"odd":2}""",
            """{"todayuse":"bad","todayUse":"bad","odd":2}""",
            """{"todayuse":3,"todayUse":4,"odd":2}""",
            """{"use":1,"todayuse":3,"odd":2}""",
            """{"use":null,"todayuse":3,"odd":2}""",
            """{"odd":2}""",
            """{"odd":"bad","remaining":5}""",
            """{"odd":null,"remaining":5}""",
            """{"odd":2,"remaining":5}""",
            """{"remaining":5}""",
            "{}",
            """{"use":1}""",
        )
        for (m in modMeters) {
            assertElectricity("""{"roomfullname":"R","modlist":[$m]}""")
            assertElectricity("""{"roomfullname":"R","modList":[$m]}""")
        }
        val existflagCases = listOf(
            """{"existflag":"0","roomfullname":"R"}""",
            """{"existflag":"0","roomfullname":"R","modList":[{"odd":5,"status":1}]}""",
            """{"existflag":"0","message":"学号查不到"}""",
            """{"existflag":"0","detaillist":null,"roomfullname":"R","message":"学号查不到"}""",
            """{"existflag":"0","detaillist":[{"use":2,"odd":5,"status":1}],"roomfullname":"R"}""",
            """{"existflag":"0","modlist":[{"odd":5,"status":1}],"roomfullname":"R"}""",
            """{"existflag":"0","detaillist":[{"use":1,"odd":2}],"modlist":[{"use":9,"odd":9}],"roomfullname":"R"}""",
            """{"existflag":"0","detaillist":[{"use":1}],"modlist":[{"use":9,"odd":9}],"roomfullname":"R"}""",
            """{"existflag":"0","detaillist":[],"modList":[{"use":4,"odd":6}],"roomfullname":"R"}""",
            """{"existflag":"0","detaillist":[null,"x",5],"modList":[{"use":4,"odd":6}],"roomfullname":"R"}""",
            """{"existflag":0,"detaillist":null,"modList":[{"use":4,"odd":6}],"roomfullname":"R"}""",
            """{"existflag":"0","roomlist":[],"detaillist":[{"use":2,"odd":5,"status":1}],"roomfullname":"R"}""",
            """{"roomfullname":"R","modlist":[{"use":2,"odd":3}],"modList":[{"use":9,"odd":9}]}""",
            """{"roomfullname":"R","modList":[]}""",
        )
        existflagCases.forEach { assertElectricity(it) }
        for (v in listOf("null", "[]")) {
            assertElectricity("""{"existflag":"0","detaillist":$v}""")
            assertElectricity("""{"existflag":"0","modlist":$v}""")
        }
        for (v in listOf("[]", "[null]")) {
            assertElectricity(
                """{"existflag":"0","modlist":$v,"modList":[{"use":4,"odd":6}],"roomfullname":"R"}""",
            )
        }
        for (v in listOf("null", "\"bad\"", "{}", "5")) {
            assertElectricity(
                """{"existflag":"0","modlist":$v,"modList":[{"use":4,"odd":6}],"roomfullname":"R"}""",
            )
        }
        for (bad in listOf("null", "\"bad\"", "{}", "5")) {
            assertElectricity(
                """{"roomfullname":"R","detaillist":$bad,"modlist":[{"use":9,"odd":9}]}""",
            )
        }
        val nameCases = listOf(
            """{"roomfullname":"  R  ","roomverify":"  v1  ","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"","roomnum":"101","roomverify":"v2","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"null","roomnum":"102","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"   ","roomnum":" 103 ","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomnum":"104","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":null,"roomnum":105,"roomverify":123,"detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":123,"roomverify":null,"detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":true,"roomverify":"null","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"R","roomverify":"   ","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"A","roomnum":"B","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":"","roomnum":null,"detaillist":[{"use":1,"odd":2}]}""",
            """{"roomfullname":" ","roomnum":"null","detaillist":[{"use":1,"odd":2}]}""",
            """{"roomnum":"null","detaillist":[{"use":1,"odd":2}]}""",
        )
        for (raw in nameCases) assertElectricity(raw)
        val weirdValues = listOf(
            "[]",
            "{}",
            "[\"A\"]",
            "{\"k\":1}",
            "null",
            "\"null\"",
            "\" null \"",
            "false",
        )
        for (v in weirdValues) {
            assertElectricity("""{"roomfullname":$v,"detaillist":[{"use":1,"odd":2}]}""")
            assertElectricity("""{"roomfullname":"","roomnum":$v,"detaillist":[{"use":1,"odd":2}]}""")
            assertElectricity("""{"roomfullname":"R","roomverify":$v,"detaillist":[{"use":1,"odd":2}]}""")
            assertElectricity("""{"roomfullname":"R","roomverify":$v,"modlist":[{"odd":2}]}""")
        }
    }

    @Test
    fun `electricity message priority and nesting match`() {
        val rawCases = listOf(
            """{"message_":"学号查不到"}""",
            """{"message":"学号查不到"}""",
            """{"msg":"学号查不到"}""",
            """{"message_":"操作成功","message":"学号查不到"}""",
            """{"message_":"  ","message":"学号查不到"}""",
            """{"message_":"null","message":"学号查不到"}""",
            """{"message_":null,"message":"学号查不到"}""",
            """{"message_":null,"msg":"学号查不到"}""",
            """{"message":"操作成功","msg":"学号查不到"}""",
            """{"message":null,"msg":"学号查不到"}""",
            """{"message_":123,"message":"学号查不到"}""",
            """{"message":404}""",
            """{"message":404,"msg":"学号查不到"}""",
            """{"message_":"","msg":"学号查不到"}""",
            """{"message":"null","msg":"学号查不到"}""",
            """{"message":" null ","msg":"学号查不到"}""",
            """{"message":true}""",
            """{"message":false}""",
            """{"message":"   "}""",
            """{"message":"学号查不到","body":{"unexpected":true}}""",
            """{"message":"学号查不到","body":{"message":"操作成功","unexpected":true}}""",
            """{"message":"操作成功","body":{"message":"学号查不到","unexpected":true}}""",
            """{"message":"学号查不到","body":{"message":"   ","unexpected":true}}""",
            """{"message":"学号查不到","body":{"message":"null","unexpected":true}}""",
            """{"message":"学号查不到","body":{"body":{"unexpected":true}}}""",
            """{"message":"学号查不到","body":{"message":"操作成功","body":{"unexpected":true}}}""",
            """{"message":"学号查不到","body":{"body":{"message":"操作成功","unexpected":true}}}""",
            """{"message":"操作成功","body":{"body":{"message":"学号查不到","unexpected":true}}}""",
            """{"message":"学号查不到","body":{"message":"操作成功","body":{"message":"学号查不到","unexpected":true}}}""",
            """{"message":"学号查不到","body":null}""",
            """{"message":"学号查不到","body":42}""",
            """{"message":"学号查不到","body":[]}""",
            """{"message":"学号查不到","body":true}""",
            """{"body":null}""",
            """{"message":"学号查不到","body":""}""",
            """{"message":"学号查不到","body":"   "}""",
            """{"message":"操作成功","body":""}""",
            """{"body":""}""",
            """{"message":"学号查不到","body":"null"}""",
            """{"message":"学号查不到","body":"[]"}""",
            """{"message":"学号查不到","body":"42"}""",
            """{"message":"学号查不到","body":"\"\""}""",
            """{"message":"学号查不到","body":"{not json"}""",
            """{"message":"学号查不到","body":{"body":{"body":{}}}}""",
            """{"message":"学号查不到","body":{"body":{"body":{"unexpected":true}}}}""",
            """{"message":"学号查不到","body":{"roomlist":[]}}""",
            """{"message":"学号查不到","body":{"existflag":"0"}}""",
            """{"message":"学号查不到","body":{"roomlist":null}}""",
            """{"message":"学号查不到","body":{"roomlist":[{"roomfullname":"R"}]}}""",
            """{"message":"学号查不到","body":{"roomfullname":"R","detaillist":[{"use":1,"odd":2}]}}""",
        )
        rawCases.forEach { assertElectricity(it) }
        val ok = JSONObject.quote("""{"roomfullname":"R","detaillist":[{"use":1,"odd":2}]}""")
        val msg = JSONObject.quote("""{"message":"学号查不到","unexpected":true}""")
        val inner = JSONObject.quote("""{"message":"账号不存在"}""")
        assertElectricity("""{"message":"学号查不到","body":$ok}""")
        assertElectricity("""{"body":$msg}""")
        assertElectricity("""{"message":"操作成功","body":$inner}""")
        assertElectricity("""{"message":"学号查不到","body":$inner}""")
    }

    @Test
    fun `electricity meter selection order and alias fallbacks match`() {
        fun m(use: Double, fields: JSONObject.() -> Unit = {}) =
            JSONObject().put("use", use).put("odd", 1).put("status", 1).apply(fields)

        fun room(a: JSONArray) =
            assertElectricity(JSONObject().put("roomfullname", "R").put("detaillist", a))

        val accs = listOf(
            "999", "51101", "51102", "51102x", " 51101 ", "5110", "511010", "5110101",
            "51100", "151101",
        )
        for (a in accs) {
            for (b in accs) {
                room(
                    JSONArray()
                        .put(
                            m(10.0) {
                                put("businesstype", "1")
                                put("accode", a)
                            },
                        )
                        .put(
                            m(20.0) {
                                put("businesstype", "1")
                                put("accode", b)
                            },
                        ),
                )
            }
        }
        for ((b, bt) in listOf(" " to "0", "null" to 0, "1" to "0")) {
            room(
                JSONArray()
                    .put(
                        m(10.0) {
                            put("businesstype", b)
                            put("businessType", bt)
                        },
                    )
                    .put(
                        m(20.0) {
                            put("businesstype", "1")
                            put("accode", "51101")
                        },
                    ),
            )
        }
        for ((d, dn) in listOf("空调" to "电控", " " to "空调", "null" to "空调")) {
            room(
                JSONArray()
                    .put(
                        m(10.0) {
                            put("businesstype", "0")
                            put("devicename", d)
                            put("deviceName", dn)
                        },
                    )
                    .put(
                        m(20.0) {
                            put("businesstype", "0")
                            put("devicename", "电控")
                        },
                    ),
            )
        }
        for (b in listOf<Any>(0, false, "00")) {
            room(
                JSONArray()
                    .put(m(10.0) { put("businesstype", b) })
                    .put(m(20.0) { put("businesstype", "0") }),
            )
        }
        val arrays = listOf(
            JSONArray()
                .put(m(10.0) { put("businesstype", "1") })
                .put(m(20.0) { put("businesstype", "0") }),
            JSONArray()
                .put(m(10.0) { put("businesstype", "0").put("devicename", "空调") })
                .put(m(20.0) { put("businesstype", "0").put("devicename", "电控") }),
            JSONArray()
                .put(m(10.0) { put("businesstype", "0").put("devicename", "空调") })
                .put(m(20.0) { put("businesstype", "1").put("accode", "5110100") }),
            JSONArray()
                .put(m(10.0) { put("businesstype", "1").put("accode", "5110100") })
                .put(m(20.0) { put("businesstype", "0").put("devicename", "空调") }),
            JSONArray()
                .put(m(10.0) { put("businesstype", "1").put("accode", "999") })
                .put(m(20.0) { put("businesstype", "1").put("accode", "51102") })
                .put(m(30.0) { put("businesstype", "1").put("accode", "51101") }),
            JSONArray()
                .put(
                    m(10.0) {
                        put("businesstype", "1")
                        put("accode", "999")
                        put("ecardacccode", "51101")
                    },
                )
                .put(m(20.0) { put("businesstype", "1").put("accode", "51102") }),
            JSONArray()
                .put(
                    m(10.0) {
                        put("businesstype", "1")
                        put("accode", " ")
                        put("ecardacccode", "51101")
                    },
                )
                .put(m(20.0) { put("businesstype", "1").put("accode", "51102") }),
            JSONArray()
                .put(m(10.0) { put("businesstype", "0").put("devicename", "分体空调A") })
                .put(m(20.0) { put("businesstype", "0").put("devicename", "空调") }),
            JSONArray()
                .put(JSONObject.NULL)
                .put("bad")
                .put(7)
                .put(JSONArray())
                .put(m(10.0) { put("businesstype", "1") })
                .put(m(20.0) { put("businesstype", "0") }),
        )
        arrays.forEach { room(it) }
        val nonObjects = JSONArray().put(JSONObject.NULL).put("x").put(5).put(JSONArray())
        assertElectricity(JSONObject().put("roomfullname", "R").put("detaillist", nonObjects))
        assertElectricity(
            JSONObject()
                .put("roomfullname", "R")
                .put("detaillist", nonObjects)
                .put("modlist", JSONArray().put(m(4.0) { put("status", 0) })),
        )
        assertElectricity(
            JSONObject()
                .put("roomfullname", "R")
                .put(
                    "modlist",
                    JSONArray()
                        .put(m(10.0) { put("businesstype", "1") })
                        .put(
                            m(20.0) {
                                put("businesstype", "0")
                                put("devicename", "空调")
                            },
                        )
                        .put(
                            m(30.0) {
                                put("businesstype", "0")
                                put("devicename", "电控")
                            },
                        ),
                ),
        )
    }

    @Test
    fun `electricity numbers status and message sweeps match`() {
        val useValues = listOf(
            "1", "1.5", "\"1.5\"", "\" 1.5 \"", "\"1e2\"", "\"-4\"", "\"-0.0\"",
            "\"+3\"", "\".5\"", "\"5.\"", "\"abc\"", "\"\"", "\" \"", "\"null\"",
            "\"NaN\"", "\"Infinity\"", "\"-Infinity\"", "\"0x10\"", "\"1_000\"",
            "\"1d\"", "\"1f\"", "null", "true", "false", "[]", "{}", "1e400", "-1e400",
        )
        for (v in useValues) {
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":$v,"odd":2}]}""")
        }
        val oddValues = listOf(
            "2", "\"2.5\"", "\" 2.5 \"", "\"-0.0\"", "\"1e2\"", "\"abc\"", "\"\"",
            "\"NaN\"", "\"Infinity\"", "null", "true", "[]", "{}",
        )
        for (v in oddValues) {
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":1,"odd":$v}]}""")
        }
        val statusValues = listOf(
            "1", "1.0", "1.00", "1e0", "1.5", "0", "-1", "\"1\"", "\" 1 \"",
            "\"\\t1\\n\"", "\" 1\\t\"", "\"1.0\"", "\"01\"", "\"true\"", "true",
            "false", "null", "[]", "{}", "\"NaN\"",
        )
        for (v in statusValues) {
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":1,"odd":2,"status":$v}]}""")
            assertElectricity("""{"roomfullname":"R","modlist":[{"use":1,"odd":2,"status":$v}]}""")
        }
        val numericBoundaries = listOf(
            "9007199254740993", "-9007199254740993", "9223372036854775807",
            "-9223372036854775808", "9223372036854775808",
            "123456789012345678901234567890", "0.1", "1e-7", "1e308", "1e309",
            "-1e309", "1.7976931348623157e308",
        )
        for (v in numericBoundaries) {
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":$v,"odd":2}]}""")
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":1,"odd":$v}]}""")
            assertElectricity("""{"roomfullname":"R","detaillist":[{"use":1,"odd":2,"status":$v}]}""")
        }
        assertElectricity("""{"roomfullname":"R","detaillist":[{"odd":2}]}""")
        assertElectricity("""{"roomfullname":"R","detaillist":[{"todayuse":"bad","odd":2}]}""")
        val accountWords = listOf("学号", "账号", "帐户", "账户")
        val badWords = listOf(
            "查不到", "找不到", "查无", "不存在", "未找到", "没有", "未绑定", "有误",
            "错误", "无效",
        )
        for (a in accountWords) {
            for (b in badWords) {
                for (msg in listOf("$a$b", "$b$a", "提示：${a}123456$b，请联系管理员")) {
                    assertElectricity(JSONObject().put("message", msg))
                }
            }
        }
        for (filler in listOf(0, 1, 19, 20, 21, 25)) {
            val mid = "x".repeat(filler)
            val nl = if (filler == 0) "" else "\n" + "x".repeat(filler - 1)
            for (msg in listOf("学号${mid}查不到", "查不到${mid}学号", "学号${nl}查不到", "查无${nl}账户")) {
                assertElectricity(JSONObject().put("message", msg))
            }
        }
        for (prefix in listOf("未查询到", "没有", "查询不到")) {
            for (suffix in listOf("房间", "宿舍")) {
                for (filler in listOf(0, 1, 11, 12, 13, 20)) {
                    assertElectricity(
                        JSONObject().put("message", "$prefix${"y".repeat(filler)}$suffix"),
                    )
                }
                for (filler in listOf(11, 12)) {
                    assertElectricity(
                        JSONObject().put("message", "$prefix${"\n" + "y".repeat(filler)}$suffix"),
                    )
                }
            }
        }
        val negatives = listOf(
            "", " ", "\t\n", "操作成功", "房间不存在", "宿舍未找到", "学号", "查不到",
            "学号12345", "学号${"x".repeat(21)}查不到", "学号${"x".repeat(21)}错误",
            "账号${"x".repeat(21)}未绑定", "账户${"x".repeat(21)}无效",
            "未查询到${"y".repeat(13)}房间", "没有${"y".repeat(13)}宿舍",
            "查询不到${"y".repeat(13)}房间", "未查询到", "没有", "查询不到", "学号房间",
            "账号12345",
        )
        for (msg in negatives) assertElectricity(JSONObject().put("message", msg))
    }

    @Test
    fun `classroom friendly names and query masks match`() {
        val codes = listOf(
            "02a", "02A", " 02a ", "04", " 04\t", "05", "08", "10", "120", "220", "07",
            "201", "2a", "010", "002a", "", " ", "\t", " 07 ", "04.0", "０４", "İ", "ı", "i",
        )
        val officials = listOf("", " ", "\t\n", "官方名称", "文质楼", "10 号楼", "null", " 官方 ")
        for (c in codes) {
            for (o in officials) assertEquals(nativeFriendly(c, o), genFriendly(c, o))
        }
        for (term in listOf(-2, -1, 0, 1, 2, 3, 4, 5, Int.MIN_VALUE, Int.MAX_VALUE)) {
            assertQuery(term, 1, setOf(1))
        }
        for (week in listOf(Int.MIN_VALUE, -1, 0, 1, 2, 3, 15, 16, 29, 30, 31, 32, Int.MAX_VALUE)) {
            assertQuery(1, week, setOf(1))
        }
        val periodSets = listOf<Set<Int>>(
            emptySet(), setOf(0), setOf(17), setOf(-1, 17), setOf(1), setOf(1, 2),
            setOf(3, 4), setOf(7), setOf(16), (1..16).toSet(), setOf(0, 1), setOf(16, 17),
            setOf(2, 5, 8, 11, 14), setOf(-5, 0, 17, 100),
            setOf(Int.MIN_VALUE, Int.MAX_VALUE), (1..20).toSet(),
            (1..16).reversed().toSet(), setOf(4),
        )
        for (p in periodSets) assertQuery(2, 16, p, "2", "201")
        for (p in -2..18) assertQuery(3, 30, setOf(p))
        for (a in 1..16) {
            for (b in a..16) assertQuery(1, 29, setOf(a, b))
        }
        val n = NativeQuery(2025, 1, 1, 1, setOf(1))
        val g = GenQuery(2025, 1, 1, 1, setOf(1))
        assertEquals(listOf(n.campusId, n.buildingCode), listOf(g.campusId, g.buildingCode))
        assertEquals(n.xqm, g.xqm)
        assertEquals(n.weekMask(), g.weekMask)
        assertEquals(n.periodMask(), g.periodMask)
    }

    @Test
    fun `classroom metadata parsing and integer coercions match`() {
        val xqjc = """{"lhList":[{"XQH_ID":"1","JXLDM":"02a","JXLMC":"崇义楼"},{"XQH_ID":"1","JXLDM":"04","JXLMC":"崇智楼"},{"XQH_ID":"1","JXLDM":" 05 ","JXLMC":" 崇信楼 "},{"XQH_ID":"1","JXLDM":"08","JXLMC":"图书馆"},{"XQH_ID":"1","JXLDM":"07","JXLMC":"文质楼"},{"XQH_ID":"2","JXLDM":"201","JXLMC":"东校区实验楼"},{"XQH_ID":"2","JXLDM":"02a","JXLMC":"重复的崇义楼"},{"XQH_ID":"1","JXLDM":"","JXLMC":"缺少代码"},{"XQH_ID":"1","JXLDM":"null","JXLMC":"空代码"},{"XQH_ID":"1","JXLDM":"   ","JXLMC":"空白代码"},null,"bad",42,[],{"XQH_ID":"3","JXLDM":"10","JXLMC":""},{"XQH_ID":"3","JXLDM":"120","JXLMC":null},{"XQH_ID":"3","JXLDM":"220","JXLMC":"  "},{"XQH_ID":"3","JXLDM":" 04 ","JXLMC":"不同名重复"},{"XQH_ID":1,"JXLDM":123,"JXLMC":456}]}"""
        val qtlb = """{"DQZC":"16","DQXQ":"2","nxqzcList":[{"ZC":1},{"ZC":2},{"ZC":3}]}"""
        assertMeta(xqjc, qtlb)
        val xqjcVariants = listOf(
            null, "", " ", "\n\t", "not json", "[]", "null", "42", "\"x\"", "{}",
            """{"lhList":null}""",
            """{"lhList":{}}""",
            """{"lhList":"[]"}""",
            """{"lhList":[]}""",
            """{"lhList":[null,"x",1,[]]}""",
            """{"lhList":[{"JXLDM":"02a"}]}""",
            """{"lhList":[{"JXLDM":"02A","JXLMC":"官方","XQH_ID":"1"}]}""",
            """{"lhList":[]} trailing""",
            """ {"lhList":[]} """,
        )
        for (x in xqjcVariants) assertMeta(x, qtlb)
        val qtlbVariants = listOf(
            null, "", " ", "\n", "not json", "[]", "null", "42", "\"x\"", "{}",
            """{"DQZC":"16","DQXQ":"2","nxqzcList":[1,2,3]}""",
            """{"DQZC":16,"DQXQ":2,"nxqzcList":[1,2,3]}""",
            """{"DQZC":16.9,"DQXQ":-2.9,"nxqzcList":[]}""",
            """{"DQZC":" 16 ","DQXQ":" 2 ","nxqzcList":[null]}""",
            """{"DQZC":"16.9","DQXQ":"-2.9","nxqzcList":[{}]}""",
            """{"DQZC":"16.0","DQXQ":"+7","nxqzcList":["x","y"]}""",
            """{"DQZC":"","DQXQ":null,"nxqzcList":null}""",
            """{"DQZC":"null","DQXQ":" ","nxqzcList":{}}""",
            """{"DQZC":"2147483648","DQXQ":"-2147483649","nxqzcList":"[1]"}""",
            """{"DQZC":"999999999999999999999","DQXQ":"-999999999999999999999"}""",
            """{"DQZC":"NaN","DQXQ":"Infinity"}""",
            """{"DQZC":"-Infinity","DQXQ":"0x10"}""",
            """{"DQZC":"1e2","DQXQ":"1E-2"}""",
            """{"DQZC":2147483648,"DQXQ":4294967297}""",
            """{"DQZC":1e20,"DQXQ":-1e20}""",
            """{"DQZC":true,"DQXQ":false}""",
            """{"DQZC":[],"DQXQ":{}}""",
            """{"DQZC":1,"DQXQ":2,"nxqzcList":[]} trailing""",
            """ {"DQZC":"5","DQXQ":"6","nxqzcList":[1,2]} """,
        )
        for (q in qtlbVariants) assertMeta(xqjc, q)
        val intValues = listOf(
            "\"16\"", "\" 16 \"", "\"16.9\"", "\"-2.9\"", "\"1e2\"", "\"1E-2\"", "\"+7\"",
            "\"007\"", "\"2147483647\"", "\"2147483648\"", "\"-2147483648\"",
            "\"-2147483649\"", "\"999999999999999999999\"",
            "\"-999999999999999999999\"", "\"NaN\"", "\"Infinity\"", "\"-Infinity\"",
            "\"\"", "\" \"", "\"null\"", "\"0x10\"", "\"1_000\"", "\"4.0\"", "\"4.5\"",
            "\"-0.5\"", "\"-0\"", "16", "16.0", "16.9", "-2.9", "0", "-0", "2147483647",
            "2147483648", "-2147483648", "-2147483649", "4294967297", "-4294967297",
            "9223372036854775807", "9223372036854775808", "-9223372036854775809",
            "true", "false", "null", "[]", "{}", "\"\"", "\"x\"", "0.0", "1e2", "1e-2",
            "1e20", "-1e20",
        )
        for (v in intValues) {
            assertMeta("""{"lhList":[]}""", """{"DQZC":$v,"DQXQ":$v,"nxqzcList":[1]}""")
        }
        assertMeta(null, null)
    }

    @Test
    fun `classroom parsing value sweeps match`() {
        val json = """
            {"items":[null,"malformed",42,[],{},"bad",{"cd_id":"","cdbh":" ","cdmc":"null","lh":"04"},
            {"cd_id":"1","cdbh":"A101","cdmc":"A101","lh":"04","jxlmc":"崇智楼","xqh_id":"1","xqmc":"","cdlbmc":"单班教室","zws":"60","lch":" 1 ","sfkjy":"是"},
            {"cd_id":"2","cdbh":"B203","cdmc":"B203","lh":"201","jxlmc":"东校区实验楼","xqh_id":"2","xqmc":"东校区","cdlbmc":"投影仪","zws":"45","lch":"2","sfkjy":"否"},
            {"cd_id":123,"cdbh":true,"cdmc":["X"],"lh":4,"jxlmc":false,"xqh_id":2,"xqmc":null,"cdlbmc":9,"zws":30,"lch":3,"sfkjy":" 是 "},
            {"cd_id":"only-id"},{"cdbh":"only-code","xqmc":"   ","xqh_id":"1"},{"cdmc":"only-name","xqmc":"null","xqh_id":" 2 "}]}
        """.trimIndent()
        parseBoth(json)
        val invalidRoots = listOf(
            "", " ", "not json", "{}", "[]", "null", "42", "\"x\"",
            """{"items":null}""",
            """{"items":{}}""",
            """{"items":"[]"}""",
            """{"items":[]}""",
            """{"items":[null,"x",1,[],{}]}""",
            """{"items":[]} trailing""",
            """ {"items":[]} """,
            """{"items":[{"cd_id":"x","cdmc":"X","zws":1e20}]}""",
            """{"items":[{"cd_id":"x","cdmc":"X","zws":1e400}]}""",
            """{"items":[{"cd_id":"x","cdmc":"X","zws":-1e400}]}""",
        )
        for (raw in invalidRoots) parseBoth(raw)
        val seatValues = listOf(
            "\"60\"", "\" 60 \"", "60", "60.9", "-60.9", "\"60.9\"", "\"-60.9\"", "\"60.0\"",
            "\"-5\"", "\"1e2\"", "\"1E2\"", "\"1.5e2\"", "\"1.9\"", "\"-1.9\"", "\"+7\"",
            "\"007\"", "\"0x10\"", "\"1_000\"", "\"\"", "\" \"", "\"null\"", "null",
            "\"2147483647\"", "\"2147483648\"", "\"-2147483648\"", "\"-2147483649\"",
            "\"99999999999999999999\"", "\"-99999999999999999999\"", "2147483647",
            "2147483648", "-2147483648", "4294967297", "9223372036854775808",
            "-9223372036854775809", "true", "false", "[]", "{}", "\"NaN\"", "\"Infinity\"",
            "\"-Infinity\"", "1e20", "-1e20", "\"1d\"", "\"1f\"",
        )
        for (v in seatValues) {
            parseBoth("""{"items":[{"cd_id":"x","cdmc":"X","zws":$v}]}""")
        }
        parseBoth("""{"items":[{"cd_id":"x","cdmc":"X"}]}""")
        val xqmcValues = listOf(
            "null", "\"\"", "\"  \"", "\"null\"", "\" 东校区 \"", "\"自定义\"", "5", "true",
            "[]", "{}",
        )
        val xqhValues = listOf(
            "null", "\"\"", "\"1\"", "\"2\"", "\" 1 \"", "\" 2 \"", "\"01\"", "\"3\"", "1",
            "2", "true", "[]",
        )
        parseBoth("""{"items":[{"cd_id":"c","cdmc":"C","xqh_id":"2"}]}""")
        for (x in xqmcValues) {
            for (q in xqhValues) {
                parseBoth("""{"items":[{"cd_id":"c","cdmc":"C","xqmc":$x,"xqh_id":$q}]}""")
            }
        }
        val borrowValues = listOf(
            "\"是\"", "\" 是 \"", "\"\\t是\\n\"", "\"是 \"", "\"否\"", "\"是是\"",
            "\"true\"", "\"1\"", "true", "1", "null", "\"null\"", "\"\"",
        )
        for (v in borrowValues) {
            parseBoth("""{"items":[{"cd_id":"b","cdmc":"B","sfkjy":$v}]}""")
        }
        parseBoth("""{"items":[{"cd_id":"b","cdmc":"B"}]}""")
        val floorValues = listOf(
            "\" 3 \"", "\"null\"", "3", "true", "null", "\"\"", "\"   \"", "[]", "{}",
            "4.5",
        )
        for (v in floorValues) {
            parseBoth("""{"items":[{"cd_id":"f","cdmc":"F","lch":$v}]}""")
        }
        parseBoth("""{"items":[{"cd_id":"f","cdmc":"F"}]}""")
        val textValues = listOf(
            "\" x \"", "\"null\"", "\" null \"", "\"\"", "\"   \"", "0", "12.5", "true",
            "null", "[]", "{}",
        )
        for (v in textValues) {
            parseBoth(
                """{"items":[{"cd_id":$v,"cdbh":"C","cdmc":"N","lh":$v,"jxlmc":$v,"xqh_id":$v,"cdlbmc":$v,"lch":$v}]}""",
            )
        }
    }

    @Test
    fun `classroom item computed properties match separately`() {
        val categories = listOf(
            "单班教室", "合班教室", "投影仪", "阶梯教室", "多媒体教室", "普通教室",
            "琴房", "运动场地", "", "会议室", " 单班教室", "单班教室 ", "普通教室X",
        )
        val names = listOf("A101", "A101会议室", "会议室", "B411会议室东", "会议", "", "a101会议室")
        val items = JSONArray()
        for (c in categories) {
            for (n in names) {
                items.put(JSONObject().put("cd_id", "c").put("cdmc", n).put("cdlbmc", c))
            }
        }
        val codes = listOf(
            "02a", "02A", " 04 ", "05", "08", "10", "120", "220", "07", "201", "", "  ",
            "99",
        )
        val officials = listOf("", " ", "官方名称", "文质楼", "null")
        for (c in codes) {
            for (o in officials) {
                items.put(
                    JSONObject().put("cd_id", "b").put("cdmc", "B").put("lh", c).put("jxlmc", o),
                )
            }
        }
        parseBoth(JSONObject().put("items", items).toString())
    }

    @Test
    fun `classroom grouping keys filters ties and searches match`() {
        fun item(
            name: String,
            lh: String = "04",
            jxlmc: String = "崇智楼",
            xqh: String = "1",
            xqmc: String = "",
            cat: String = "普通教室",
            zws: Int = 50,
            lch: String = "1",
            id: String = name,
        ) = JSONObject()
            .put("cd_id", id)
            .put("cdbh", id)
            .put("cdmc", name)
            .put("lh", lh)
            .put("jxlmc", jxlmc)
            .put("xqh_id", xqh)
            .put("xqmc", xqmc)
            .put("cdlbmc", cat)
            .put("zws", zws)
            .put("lch", lch)
            .toString()

        val fixture = listOf(
            item("FirstOfficial", jxlmc = "FirstOfficial", xqmc = "西一"),
            item("A101", cat = "单班教室", zws = 60),
            item("B203", cat = "投影仪", zws = 45, lch = "2"),
            item(
                "文质楼B411会议室",
                lh = "07",
                jxlmc = "文质楼",
                cat = "多媒体教室",
                zws = 80,
                lch = "4",
            ),
            item("琴房101", lh = "07", jxlmc = "文质楼", cat = "琴房", zws = 10),
            item("西操场", lh = "120", jxlmc = "西操场", cat = "运动场地", zws = 0, lch = ""),
            item("C201", lh = "05", jxlmc = "崇信楼", cat = "合班教室", lch = "2"),
            item("D101", lh = "07", jxlmc = "文质楼", cat = "阶梯教室"),
            item("D102", lh = "07", jxlmc = "文质楼"),
            item("E101", lh = "08", jxlmc = "图书馆", xqh = "2", xqmc = "东校区", zws = 70),
            item(
                "E102",
                lh = "08",
                jxlmc = "图书馆",
                xqh = "2",
                xqmc = "东校区",
                cat = "多媒体教室",
                zws = 70,
                lch = "2",
            ),
            item("OfficialRoom", jxlmc = "Official", cat = "多媒体教室", zws = 30, lch = "3"),
            item("FallbackRoom", lh = "", jxlmc = "文质楼", zws = 40),
            item("FallbackRoom2", lh = "  ", jxlmc = "文质楼", zws = 40),
            item("BlankBuilding", lh = "", jxlmc = "", zws = 40),
            item("SpaceCampus", xqh = "3", xqmc = "自定义", zws = 40, lch = "-2.5"),
            item("σ Room", zws = 40, lch = " 2F "),
            item("TieA", lh = "99", jxlmc = "崇智楼", zws = 10, lch = "- 3"),
            item(
                "TieB",
                lh = "05",
                jxlmc = "SameDisplay",
                xqh = "2",
                zws = 10,
                lch = "2147483647",
            ),
            item(
                "TieC",
                lh = "05",
                jxlmc = "SameDisplay",
                zws = 10,
                lch = "99999999999999999999",
            ),
            item("Dash3", lh = "04", zws = 40, lch = "--3"),
            item(
                "Overflow1",
                lh = "120",
                jxlmc = "西操场",
                zws = Int.MAX_VALUE,
                lch = "abc",
            ),
            item("Overflow2", lh = "120", jxlmc = "西操场", zws = 1, lch = ""),
            item("Z1", zws = 40, lch = "abc"),
        )
        val (native, generated) = parseBoth("""{"items":[${fixture.joinToString(",")}]}""")
        assertGroups(native, generated)
        assertGroups(emptyList(), emptyList())
        val queries = listOf(
            "", " ", "a", "B", "崇智", "崇智楼", "04", "多媒体", "会议室", "10", "不存在",
            "  a101  ", "σ", "Σ", "İ", "i", "Official", "文质楼",
        )
        for (campus in listOf("", " ", "1", "2", "3", " 1 ", "01")) {
            for (regular in listOf(true, false)) {
                for (query in queries) {
                    assertGroups(native, generated, campus, regular, query)
                }
            }
        }
    }

    @Test
    fun `classroom floors ties and natural ordering match`() {
        val ties = listOf(
            "B2", "B02", "b2", "A0", "A00", "A1", "A01", "a1", "A2B", "A2a", "A02C",
            "A10A",
        )
        val tieItems = JSONArray()
        for (name in ties) {
            tieItems.put(
                JSONObject()
                    .put("cd_id", name)
                    .put("cdmc", name)
                    .put("cdlbmc", "普通教室")
                    .put("lch", "1"),
            )
        }
        val (tieNative, tieGen) = parseBoth(JSONObject().put("items", tieItems).toString())
        assertGroups(tieNative, tieGen)
        assertFloors(tieNative, tieGen)
        val floorStrings = listOf(
            "", "   ", "1", " 1 ", "01", "02", "+2", "2F", "B2", "2.5", "-1", "-1.5",
            "-2", "--3", "- 3", "0", "-0", "10", "第3层", "3-4", "2147483647", "2147483648",
            "99999999999999999999", "abc",
        )
        val floorDocs = JSONArray()
        for (f in floorStrings) {
            floorDocs.put(
                JSONObject().put("cd_id", "f").put("cdmc", "F$f").put("lch", f),
            )
        }
        val (floorNative, floorGen) = parseBoth(JSONObject().put("items", floorDocs).toString())
        assertFloors(floorNative, floorGen)
        val names = listOf(
            "", "0", "00", "1", "01", "2", "10", "A", "a", "A1", "a1", "A01", "A2", "A10",
            "A2B", "A2b", "A02B", "B2", "B10", "B02", "A 1", "A-1", "A_1", "东2", "东10",
            "Z9", "z1", "é", "İ", "A２", "A3", "A03",
        )
        for (a in names) {
            for (b in names) {
                val pair = JSONArray()
                    .put(JSONObject().put("cd_id", "x").put("cdmc", a).put("lch", "1"))
                    .put(JSONObject().put("cd_id", "y").put("cdmc", b).put("lch", "1"))
                val (native, generated) = parseBoth(JSONObject().put("items", pair).toString())
                assertFloors(native, generated)
            }
        }
        assertFloors(emptyList(), emptyList())
    }
}
