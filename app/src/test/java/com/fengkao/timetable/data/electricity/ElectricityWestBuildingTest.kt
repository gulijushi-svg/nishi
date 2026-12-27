package com.fengkao.timetable.data.electricity

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ElectricityWestBuildingTest {
    @get:Rule
    val temporaryFolder = TemporaryFolder()

    @Test
    fun `matches west campus building 3 across chinese numerals, # notation, and yixin apartment alias`() {
        assertTrue(ElectricityBuildingSearch.matches("西区三号楼", "西校区", "3号楼"))
        assertTrue(ElectricityBuildingSearch.matches("西区三号楼", "西区", "3#公寓"))
        assertTrue(ElectricityBuildingSearch.matches("西区三号楼", "怡馨公寓", "3号楼"))
        assertTrue(ElectricityBuildingSearch.matches("西校区3号楼", "西区", "三号公寓"))
        assertTrue(ElectricityBuildingSearch.matches("3号楼", "怡馨公寓", "三号楼"))
        assertFalse(ElectricityBuildingSearch.matches("西区三号楼", "东校区", "3号楼"))
        assertFalse(ElectricityBuildingSearch.matches("西区三号楼", "怡馨公寓", "2号楼"))

        assertTrue(ElectricityBuildingSearch.isWestBuilding3("西校区", "3号楼"))
        assertTrue(ElectricityBuildingSearch.isWestBuilding3("怡馨公寓", "三号楼"))
    }

    @Test
    fun `matches apartment aliases and bare building numbers returned by the service`() {
        for (query in listOf("西区二号楼", "怡馨2号楼", "怡罄公寓2", "西校区2#", "2")) {
            assertTrue(query, ElectricityBuildingSearch.matches(query, "西校区", "怡罄公寓2"))
            assertFalse(query, ElectricityBuildingSearch.matches(query, "西校区", "怡罄公寓1"))
        }
        assertTrue(ElectricityBuildingSearch.matches("怡馨一号楼", "西校区", "怡罄公寓1"))
        assertTrue(ElectricityBuildingSearch.matches("惠馨1号楼", "东校区", "惠罄公寓1"))
        assertTrue(ElectricityBuildingSearch.matches("静馨十号楼", "东校区", "静馨公寓10"))
        assertFalse(ElectricityBuildingSearch.matches("西区一号楼", "东校区", "惠罄公寓1"))
        assertFalse(ElectricityBuildingSearch.matches("西区三号楼", "西校区", "怡罄公寓2"))
    }

    @Test
    fun `building numbers must match complete digit sequences`() {
        for (query in listOf("1", "1号楼", "静馨1", "东区一号楼")) {
            assertFalse(query, ElectricityBuildingSearch.matches(query, "东校区", "静馨公寓10"))
        }
        assertFalse(ElectricityBuildingSearch.matches("3#", "西校区", "13#"))
        assertFalse(ElectricityBuildingSearch.matches("三号楼", "西校区", "十三号楼"))
    }

    @Test
    fun `parseAreas handles decimal ids, alternative array keys, and roomverify`() {
        val zonesRaw = """{"result":"0","zonelist":[{"zoneid":"1.0","zonename":"东校区"},{"zoneid":2,"zonename":"怡馨公寓"}]}"""
        val zones = ElectricityBindingParser.parseAreas(zonesRaw)
        assertEquals(2, zones.size)
        assertEquals(1, zones[0].id)
        assertEquals("东校区", zones[0].name)
        assertEquals(2, zones[1].id)
        assertEquals("怡馨公寓", zones[1].name)

        val roomsRaw = """{"result":"0","roomnumlist":[{"id":301,"name":"301房间","roomverify":"2-3--3-301"}]}"""
        val rooms = ElectricityBindingParser.parseAreas(roomsRaw)
        assertEquals("2-3--3-301", rooms.single().roomVerify)
    }

    @Test
    fun `parser prefers electricity meter when cold water meter is first and supports h5 modlist`() {
        val multiMeter = """
            {
              "result_":"true",
              "body":{
                "result":"0",
                "roomlist":[
                  {
                    "roomfullname":"西校区_3号楼_2层_205",
                    "roomverify":"2-3--2-205",
                    "detaillist":[
                      {"use":"12.0","odd":"3.5","businesstype":"1","status":"1"},
                      {"use":"156.4","odd":"48.6","businesstype":"0","status":"1"}
                    ]
                  }
                ]
              }
            }
        """.trimIndent()
        val parsed = ElectricityParser.parse(multiMeter, 100L) as ElectricityParseResult.Success
        assertEquals(48.6, parsed.snapshot.rooms.single().remainingKwh, 0.001)
        assertEquals(156.4, parsed.snapshot.rooms.single().usedKwh, 0.001)

        val modlistDetail = """
            {
              "result":"0",
              "roomfullname":"怡馨公寓-3号楼-5层-502",
              "roomverify":"2-3--5-502",
              "modlist":[
                {"devicename":"电控","businesstype":0,"status":1,"odd":31.2,"todayuse":2.4}
              ]
            }
        """.trimIndent()
        val detailParsed = ElectricityParser.parse(modlistDetail, 200L) as ElectricityParseResult.Success
        assertEquals("怡馨公寓-3号楼-5层-502", detailParsed.snapshot.rooms.single().roomName)
        assertEquals(31.2, detailParsed.snapshot.rooms.single().remainingKwh, 0.001)
        assertEquals(2.4, detailParsed.snapshot.rooms.single().usedKwh, 0.001)

        val unboundNoArray = """{"result_":"true","body":{"result":"0","existflag":"0","message":"操作成功"}}"""
        assertEquals(ElectricityParseResult.NotBound, ElectricityParser.parse(unboundNoArray))
    }

    @Test
    fun `bindOrWatchRoom falls back to WMXY h5_getstuindexpage when bindroom fails and refreshes watched room`() = runBlocking {
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val body = request.body.readUtf8()
                return when {
                    body.contains("method=bindroom") ->
                        MockResponse().setBody("""{"result":"-1","message":"人员信息不存在"}""")
                    body.contains("method=h5_getstuindexpage") ->
                        MockResponse().setBody(
                            """{"result":"0","roomfullname":"西校区-3号楼-2层-201","roomverify":"2-3--2-201","modlist":[{"devicename":"电控","businesstype":0,"status":1,"odd":62.5,"todayuse":1.8}]}"""
                        )
                    body.contains("method=getbindroom") ->
                        MockResponse().setBody("""{"result":"0","existflag":"0","roomlist":[]}""")
                    else -> MockResponse().setBody("""{"result":"0","data":[]}""")
                }
            }
        }
        server.start()
        try {
            val store = ElectricityStore(temporaryFolder.newFolder())
            val api = ElectricityApi(OkHttpClient(), server.url("/").toString())
            val repo = ElectricityRepository(null, api, store)

            val outcome = repo.bindOrWatchRoom(
                account = "20240001",
                zone = ElectricityArea(2, "西校区"),
                build = ElectricityArea(3, "3号楼"),
                floor = ElectricityArea(2, "2层"),
                room = ElectricityArea(201, "201"),
            )
            assertTrue("Expected Success via WMXY fallback, got $outcome", outcome is ElectricityBindOutcome.Success)
            assertEquals("西校区-3号楼-2层-201", (outcome as ElectricityBindOutcome.Success).roomName)

            val fetched = repo.fetch("")
            assertTrue("Expected watched room to load even without studentId, got $fetched", fetched is ElectricityResult.Success)
            val room = (fetched as ElectricityResult.Success).snapshot.rooms.single()
            assertEquals("西校区-3号楼-2层-201", room.roomName)
            assertEquals(62.5, room.remainingKwh, 0.001)

            val unbind = repo.unbindRoom("", "2-3--2-201")
            assertTrue(unbind is ElectricityBindOutcome.Success)
            assertTrue(store.loadWatchedRooms().isEmpty())
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun `parseAccountRoom extracts full binding coordinates`() {
        val raw = """{"result":"0","data":{"zoneid":2,"buildid":3,"floorid":4,"room_num":406,"roomfullname":"西校区-3号楼-4层-406","roomverify":"2-3--4-406"}}"""
        val parsed = ElectricityBindingParser.parseAccountRoom(raw)
        assertNotNull(parsed)
        assertEquals(2, parsed!!.zoneId)
        assertEquals(3, parsed.buildId)
        assertEquals(4, parsed.floorId)
        assertEquals(406, parsed.roomNum)
        assertEquals("2-3--4-406", parsed.roomVerify)
    }
}
