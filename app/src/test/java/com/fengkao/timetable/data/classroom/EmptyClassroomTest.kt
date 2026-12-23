package com.fengkao.timetable.data.classroom

import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.grades.AcademicSessionStore
import com.fengkao.timetable.data.grades.GradeRepository
import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.URLDecoder

class EmptyClassroomTest {

    private lateinit var server: MockWebServer
    private lateinit var sessionStore: FakeAcademicSessionStore
    private lateinit var repository: GradeRepository

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        sessionStore = FakeAcademicSessionStore()
        repository = GradeRepository(
            context = null,
            baseClient = OkHttpClient(),
            sessionStore = sessionStore,
            baseUrlOverride = server.url("/jwglxt/").toString(),
        )
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    // ---------- Bitmask tests ----------

    @Test
    fun `week mask maps week numbers to bits`() {
        assertEquals(1L, query(week = 1).weekMask())
        assertEquals(32768L, query(week = 16).weekMask())
        assertEquals(1L, query(week = 0).weekMask())
        assertEquals(1L, query(week = 31).weekMask())
    }

    @Test
    fun `period mask combines selected periods`() {
        assertEquals(1L, query(periods = setOf(1)).periodMask())
        assertEquals(3L, query(periods = setOf(1, 2)).periodMask())
        assertEquals(12L, query(periods = setOf(3, 4)).periodMask())
        assertEquals(64L, query(periods = setOf(7)).periodMask())
        assertEquals(1L, query(periods = emptySet()).periodMask())
        assertEquals(1L, query(periods = setOf(0, 17)).periodMask())
    }

    @Test
    fun `query converts term to zfsoft xqm code`() {
        assertEquals("3", query(term = 1).xqm)
        assertEquals("12", query(term = 2).xqm)
        assertEquals("16", query(term = 3).xqm)
    }

    // ---------- Friendly building name tests ----------

    @Test
    fun `friendly building names map shorthand codes and preserve unknown names`() {
        assertEquals("崇义楼", friendlyBuildingName("02a", "官方名称"))
        assertEquals("崇智楼", friendlyBuildingName("04", "官方名称"))
        assertEquals("崇信楼", friendlyBuildingName("05", "官方名称"))
        assertEquals("图书馆", friendlyBuildingName("08", "官方名称"))
        assertEquals("10 号楼", friendlyBuildingName("10", "十号楼"))
        assertEquals("西操场", friendlyBuildingName("120", "120"))
        assertEquals("东操场", friendlyBuildingName("220", "220"))
        assertEquals("文质楼", friendlyBuildingName("07", "文质楼"))
        assertEquals("东校区实验楼", friendlyBuildingName("201", "东校区实验楼"))
        assertEquals("99", friendlyBuildingName("99", ""))
        assertEquals("崇义楼", BuildingOption.friendlyBuildingName("02a", "官方名称"))
    }

    // ---------- Parser tests ----------

    @Test
    fun `parseMeta parses building list and calendar metadata`() {
        val xqjc = """
            {"lhList":[
              {"XQH_ID":"1","JXLDM":"02a","JXLMC":"崇义楼"},
              {"XQH_ID":"1","JXLDM":"04","JXLMC":"崇智楼"},
              {"XQH_ID":"1","JXLDM":"05","JXLMC":"崇信楼"},
              {"XQH_ID":"1","JXLDM":"08","JXLMC":"图书馆"},
              {"XQH_ID":"1","JXLDM":"07","JXLMC":"文质楼"},
              {"XQH_ID":"2","JXLDM":"201","JXLMC":"东校区实验楼"},
              {"XQH_ID":"2","JXLDM":"02a","JXLMC":"重复的崇义楼"},
              {"XQH_ID":"1","JXLDM":"","JXLMC":"缺少代码"}
            ]}
        """.trimIndent()
        val weeks = (1..20).joinToString(",") { """{"ZC":$it}""" }
        val qtlb = """{"DQZC":"16","DQXQ":"2","nxqzcList":[$weeks]}"""

        val meta = EmptyClassroomParser.parseMeta(xqjc, qtlb)

        assertEquals(CampusOption.DEFAULTS, meta.campuses)
        assertEquals(listOf("02a", "04", "05", "08", "07", "201"), meta.buildings.map { it.code })
        val byCode = meta.buildings.associateBy { it.code }
        assertEquals("崇义楼", byCode.getValue("02a").displayName)
        assertEquals("崇智楼", byCode.getValue("04").displayName)
        assertEquals("崇信楼", byCode.getValue("05").displayName)
        assertEquals("图书馆", byCode.getValue("08").displayName)
        assertEquals("文质楼", byCode.getValue("07").displayName)
        assertEquals("东校区实验楼", byCode.getValue("201").displayName)
        assertEquals("1", byCode.getValue("02a").campusId)
        assertEquals("1", byCode.getValue("07").campusId)
        assertEquals("2", byCode.getValue("201").campusId)
        assertEquals("崇义楼", byCode.getValue("02a").name)
        assertEquals(16, meta.currentWeek)
        assertEquals(2, meta.currentDayOfWeek)
        assertEquals(20, meta.totalWeeks)
    }

    @Test
    fun `parseMeta accepts numeric calendar fields and tolerates malformed payloads`() {
        val numeric = EmptyClassroomParser.parseMeta("{}", """{"DQZC":16,"DQXQ":2,"nxqzcList":[1,2,3]}""")
        assertEquals(16, numeric.currentWeek)
        assertEquals(2, numeric.currentDayOfWeek)
        assertEquals(3, numeric.totalWeeks)

        val missing = EmptyClassroomParser.parseMeta(null, null)
        assertEquals(CampusOption.DEFAULTS, missing.campuses)
        assertTrue(missing.buildings.isEmpty())
        assertNull(missing.currentWeek)
        assertNull(missing.currentDayOfWeek)
        assertNull(missing.totalWeeks)

        val malformed = EmptyClassroomParser.parseMeta("not json", "not json")
        assertEquals(CampusOption.DEFAULTS, malformed.campuses)
        assertTrue(malformed.buildings.isEmpty())
        assertNull(malformed.currentWeek)
        assertNull(malformed.currentDayOfWeek)
        assertNull(malformed.totalWeeks)

        val emptyWeeks = EmptyClassroomParser.parseMeta("{}", """{"DQZC":"","DQXQ":null,"nxqzcList":[]}""")
        assertNull(emptyWeeks.currentWeek)
        assertNull(emptyWeeks.currentDayOfWeek)
        assertNull(emptyWeeks.totalWeeks)
    }

    @Test
    fun `parseClassrooms parses fields and mixed classroom categories`() {
        val json = """
            {"items":[
              {"cd_id":"1","cdbh":"A101","cdmc":"A101","lh":"04","jxlmc":"崇智楼","xqh_id":"1","xqmc":"","cdlbmc":"单班教室","zws":"60","lch":" 1 ","sfkjy":"是"},
              {"cd_id":"2","cdbh":"B203","cdmc":"B203","lh":"201","jxlmc":"东校区实验楼","xqh_id":"2","xqmc":"东校区","cdlbmc":"投影仪","zws":"45","lch":"2","sfkjy":"否"},
              {"cd_id":"3","cdbh":"B411","cdmc":"文质楼B411会议室","lh":"07","jxlmc":"文质楼","xqh_id":"1","xqmc":"西校区","cdlbmc":"多媒体教室","zws":"80","lch":"4","sfkjy":"是"},
              {"cd_id":"4","cdbh":"Q101","cdmc":"琴房101","lh":"07","jxlmc":"文质楼","xqh_id":"1","xqmc":"西校区","cdlbmc":"琴房","zws":"10","lch":"1","sfkjy":"是"},
              {"cd_id":"5","cdbh":"120","cdmc":"西操场","lh":"120","jxlmc":"西操场","xqh_id":"1","xqmc":"西校区","cdlbmc":"运动场地","zws":"","lch":"","sfkjy":"是"},
              null,
              "malformed",
              42,
              {}
            ]}
        """.trimIndent()

        val items = EmptyClassroomParser.parseClassrooms(json)

        assertEquals(5, items.size)

        val regular = items[0]
        assertEquals("1", regular.id)
        assertEquals("A101", regular.code)
        assertEquals("A101", regular.name)
        assertEquals("04", regular.buildingCode)
        assertEquals("崇智楼", regular.buildingName)
        assertEquals("1", regular.campusId)
        assertEquals("西校区", regular.campusName)
        assertEquals("单班教室", regular.category)
        assertEquals(60, regular.seats)
        assertEquals("1", regular.floor)
        assertTrue(regular.borrowable)
        assertEquals("崇智楼", regular.displayBuildingName)
        assertTrue(regular.isRegularClassroom)

        val projector = items[1]
        assertEquals("东校区", projector.campusName)
        assertEquals(45, projector.seats)
        assertFalse(projector.borrowable)
        assertTrue(projector.isRegularClassroom)
        assertEquals("东校区实验楼", projector.displayBuildingName)

        val meetingRoom = items[2]
        assertEquals("文质楼B411会议室", meetingRoom.name)
        assertEquals("多媒体教室", meetingRoom.category)
        assertFalse(meetingRoom.isRegularClassroom)
        assertEquals("文质楼", meetingRoom.displayBuildingName)
        assertTrue(meetingRoom.borrowable)

        val pianoRoom = items[3]
        assertEquals("琴房", pianoRoom.category)
        assertFalse(pianoRoom.isRegularClassroom)

        val sportsField = items[4]
        assertEquals("运动场地", sportsField.category)
        assertFalse(sportsField.isRegularClassroom)
        assertEquals(0, sportsField.seats)
        assertEquals("", sportsField.floor)
        assertEquals("西操场", sportsField.displayBuildingName)
    }

    @Test
    fun `parseClassrooms safely defaults unsafe fields and invalid payloads`() {
        val json = """
            {"items":[
              {"cd_id":"x","cdbh":"X1","cdmc":"X1","zws":"not-a-number","lch":" 3 ","sfkjy":"否","cdlbmc":"普通教室"},
              {"cd_id":"y","cdbh":"Y1","cdmc":"Y1","zws":" 42 ","cdlbmc":"阶梯教室"}
            ]}
        """.trimIndent()
        val items = EmptyClassroomParser.parseClassrooms(json)
        assertEquals(2, items.size)
        assertEquals(0, items[0].seats)
        assertEquals("3", items[0].floor)
        assertFalse(items[0].borrowable)
        assertEquals("", items[0].campusName)
        assertTrue(items[0].isRegularClassroom)
        assertEquals(42, items[1].seats)
        assertTrue(items[1].isRegularClassroom)

        assertTrue(EmptyClassroomParser.parseClassrooms("not json").isEmpty())
        assertTrue(EmptyClassroomParser.parseClassrooms("{}").isEmpty())
        assertTrue(EmptyClassroomParser.parseClassrooms("""{"items":null}""").isEmpty())
    }

    // ---------- Grouping tests ----------

    @Test
    fun `groupByBuilding regularOnly excludes piano rooms sports fields and meeting rooms`() {
        val rooms = listOf(
            room("1", "A101", "04", "崇智楼", category = "单班教室"),
            room("2", "B203", "04", "崇智楼", category = "投影仪"),
            room("3", "文质楼B411会议室", "07", "文质楼", category = "多媒体教室"),
            room("4", "琴房101", "07", "文质楼", category = "琴房"),
            room("5", "西操场", "120", "西操场", category = "运动场地", floor = ""),
        )

        val regular = EmptyClassroomParser.groupByBuilding(rooms, regularOnly = true)
        assertEquals(2, regular.sumOf { it.freeCount })
        assertEquals(setOf("A101", "B203"), regular.flatMap { it.rooms }.map { it.name }.toSet())

        val all = EmptyClassroomParser.groupByBuilding(rooms, regularOnly = false)
        assertEquals(5, all.sumOf { it.freeCount })
        assertEquals(
            setOf("A101", "B203", "文质楼B411会议室", "琴房101", "西操场"),
            all.flatMap { it.rooms }.map { it.name }.toSet(),
        )
    }

    @Test
    fun `groupByBuilding filters by campus and keeps campus names`() {
        val rooms = listOf(
            room("1", "A101", "04", "崇智楼", campusId = "1"),
            room("2", "A102", "04", "崇智楼", campusId = "1"),
            room("3", "B101", "201", "东校区实验楼", campusId = "2"),
        )

        val west = EmptyClassroomParser.groupByBuilding(rooms, campusId = "1")
        assertEquals(2, west.sumOf { it.freeCount })
        assertTrue(west.all { it.campusId == "1" && it.campusName == "西校区" })

        val east = EmptyClassroomParser.groupByBuilding(rooms, campusId = "2")
        assertEquals(1, east.single().freeCount)
        assertEquals("东校区", east.single().campusName)
        assertEquals("东校区实验楼", east.single().displayName)

        val all = EmptyClassroomParser.groupByBuilding(rooms, campusId = "")
        assertEquals(3, all.sumOf { it.freeCount })
        assertEquals(2, all.size)
    }

    @Test
    fun `groupByBuilding filters by case insensitive search query`() {
        val rooms = listOf(
            room("1", "A101", "04", "崇智楼", category = "单班教室"),
            room("2", "B203", "04", "崇智楼", category = "投影仪"),
            room("3", "文质楼B411会议室", "07", "文质楼", category = "多媒体教室"),
        )

        fun names(query: String): List<String> =
            EmptyClassroomParser.groupByBuilding(rooms, regularOnly = false, searchQuery = query)
                .flatMap { it.rooms }.map { it.name }

        assertEquals(listOf("B203"), names("b203"))
        assertEquals(listOf("B203"), names("投影"))
        assertEquals(listOf("A101"), names("A101"))
        assertEquals(listOf("A101", "B203"), names("崇智楼"))
        assertEquals(listOf("文质楼B411会议室"), names("文质楼"))
        assertEquals(listOf("文质楼B411会议室"), names("多媒体"))
        assertTrue(names("不存在的教室").isEmpty())
    }

    @Test
    fun `groupByBuilding sorts groups by free count descending then display name`() {
        val rooms = listOf(
            room("1", "A101", "04", "崇智楼"),
            room("2", "C201", "05", "崇信楼"),
            room("3", "D101", "07", "文质楼"),
            room("4", "D102", "07", "文质楼"),
            room("5", "E101", "08", "图书馆"),
            room("6", "E102", "08", "图书馆"),
        )

        val groups = EmptyClassroomParser.groupByBuilding(rooms)

        assertEquals(listOf(2, 2, 1, 1), groups.map { it.freeCount })
        assertEquals(listOf("图书馆", "文质楼", "崇信楼", "崇智楼"), groups.map { it.displayName })
        assertEquals(6, groups.sumOf { it.freeCount })
        assertEquals(6 * 50, groups.sumOf { it.totalSeats })
        val byName = groups.associateBy { it.displayName }
        assertEquals("08", byName.getValue("图书馆").buildingCode)
        assertEquals("图书馆", byName.getValue("图书馆").officialName)
        assertEquals("07", byName.getValue("文质楼").buildingCode)
        assertEquals("西校区", byName.getValue("文质楼").campusName)
    }

    @Test
    fun `groupByBuilding sorts rooms by numeric floor then natural name`() {
        val rooms = listOf(
            room("1", "B10", "04", "崇智楼", floor = "2"),
            room("2", "B2", "04", "崇智楼", floor = "2"),
            room("3", "A2", "04", "崇智楼", floor = "1"),
            room("4", "A10", "04", "崇智楼", floor = "1"),
            room("5", "Z1", "04", "崇智楼", floor = ""),
            room("6", "A1", "04", "崇智楼", floor = "10"),
        )

        val group = EmptyClassroomParser.groupByBuilding(rooms).single()

        assertEquals(listOf("A2", "A10", "B2", "B10", "A1", "Z1"), group.rooms.map { it.name })
        assertEquals(6, group.freeCount)
        assertEquals(6 * 50, group.totalSeats)
    }

    @Test
    fun `groupRoomsByFloor orders floors numerically with other floors last`() {
        val rooms = listOf(
            room("1", "B2", "04", "崇智楼", floor = "2"),
            room("2", "A1", "04", "崇智楼", floor = "1"),
            room("3", "A2", "04", "崇智楼", floor = "1"),
            room("4", "C1", "04", "崇智楼", floor = "10"),
            room("5", "Z9", "04", "崇智楼", floor = ""),
            room("6", "Z1", "04", "崇智楼", floor = "   "),
        )

        val floors = EmptyClassroomParser.groupRoomsByFloor(rooms)

        assertEquals(listOf("1 楼", "2 楼", "10 楼", "其他楼层"), floors.map { it.first })
        assertEquals(listOf("A1", "A2"), floors[0].second.map { it.name })
        assertEquals(listOf("B2"), floors[1].second.map { it.name })
        assertEquals(listOf("C1"), floors[2].second.map { it.name })
        assertEquals(listOf("Z1", "Z9"), floors[3].second.map { it.name })
        assertTrue(EmptyClassroomParser.groupRoomsByFloor(emptyList()).isEmpty())
    }

    // ---------- Repository HTTP tests ----------

    @Test
    fun `fetchEmptyClassrooms posts exact query form and parses items`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.enqueue(
            MockResponse().setBody(
                """{"items":[{"cd_id":"1","cdbh":"A101","cdmc":"A101","lh":"04","jxlmc":"崇智楼","xqh_id":"1","xqmc":"西校区","cdlbmc":"单班教室","zws":"60","lch":"1","sfkjy":"是"}]}"""
            )
        )
        val query = EmptyClassroomQuery(
            xnm = 2025,
            term = 2,
            week = 16,
            dayOfWeek = 2,
            periods = setOf(1, 2),
            campusId = "1",
            buildingCode = "04",
        )

        val result = repository.fetchEmptyClassrooms(query)

        assertTrue("Expected Ok, got $result", result is GradeRepository.ApiResult.Ok)
        val items = (result as GradeRepository.ApiResult.Ok).value
        assertEquals(1, items.size)
        assertEquals("A101", items.single().name)
        assertEquals("崇智楼", items.single().displayBuildingName)
        assertEquals(60, items.single().seats)

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/jwglxt/cdjy/cdjy_cxKxcdlb.html?doType=query&gnmkdm=N2155", request.path)
        assertEquals("XMLHttpRequest", request.getHeader("X-Requested-With"))
        assertEquals("application/json, text/javascript, */*; q=0.01", request.getHeader("Accept"))
        assertTrue(request.getHeader("User-Agent").orEmpty().startsWith("Mozilla/5.0"))
        assertEquals(
            server.url("/jwglxt/").toString() + "cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default",
            request.getHeader("Referer"),
        )
        val form = formBody(request.body.readUtf8())
        assertEquals("cx", form["fwzt"])
        assertEquals("1", form["xqh_id"])
        assertEquals("2025", form["xnm"])
        assertEquals("12", form["xqm"])
        assertEquals("", form["cdlb_id"])
        assertEquals("", form["cdejlb_id"])
        assertEquals("", form["qszws"])
        assertEquals("", form["jszws"])
        assertEquals("", form["cdmc"])
        assertEquals("04", form["lh"])
        assertEquals("0", form["jyfs"])
        assertEquals("", form["cdjylx"])
        assertEquals("32768", form["zcd"])
        assertEquals("2", form["xqj"])
        assertEquals("3", form["jcd"])
        assertEquals("false", form["_search"])
        assertNotNull(form["nd"])
        assertTrue(form.getValue("nd").toLong() > 0L)
        assertEquals("5000", form["queryModel.showCount"])
        assertEquals("1", form["queryModel.currentPage"])
        assertEquals("cdbh", form["queryModel.sortName"])
        assertEquals("asc", form["queryModel.sortOrder"])
        assertEquals("1", form["time"])
    }

    @Test
    fun `fetchEmptyClassrooms invalidates session on http 901`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=EXPIRED; route=ROUTE456")
        server.enqueue(MockResponse().setResponseCode(901))

        val result = repository.fetchEmptyClassrooms(EmptyClassroomQuery(2025, 1, 1, 1, setOf(1)))

        assertTrue("Expected Err, got $result", result is GradeRepository.ApiResult.Err)
        assertTrue((result as GradeRepository.ApiResult.Err).message.contains("失效"))
        assertNull(sessionStore.cookieHeader())
    }

    @Test
    fun `fetchEmptyClassrooms rejects login page and invalid json`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.enqueue(
            MockResponse().setBody("""<html><form action="login_slogin"><input name="csrftoken"></form></html>""")
        )
        val expired = repository.fetchEmptyClassrooms(EmptyClassroomQuery(2025, 1, 1, 1, setOf(1)))
        assertTrue(expired is GradeRepository.ApiResult.Err)
        assertNull(sessionStore.cookieHeader())

        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.enqueue(MockResponse().setBody("not-json"))
        val invalid = repository.fetchEmptyClassrooms(EmptyClassroomQuery(2025, 1, 1, 1, setOf(1)))
        assertTrue(invalid is GradeRepository.ApiResult.Err)
    }

    @Test
    fun `fetchEmptyClassroomMeta reads xqjc and qtlb endpoints and parses metadata`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        val weeks = (1..20).joinToString(",") { """{"ZC":$it}""" }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    request.method == "GET" && path.startsWith("/jwglxt/cdjy/cdjy_cxXqjc.html") ->
                        MockResponse().setBody(
                            """
                            {"lhList":[
                              {"XQH_ID":"1","JXLDM":"02a","JXLMC":"崇义楼"},
                              {"XQH_ID":"1","JXLDM":"04","JXLMC":"崇智楼"},
                              {"XQH_ID":"1","JXLDM":"05","JXLMC":"崇信楼"},
                              {"XQH_ID":"1","JXLDM":"08","JXLMC":"图书馆"},
                              {"XQH_ID":"1","JXLDM":"07","JXLMC":"文质楼"},
                              {"XQH_ID":"2","JXLDM":"201","JXLMC":"东校区实验楼"}
                            ]}
                            """.trimIndent()
                        )
                    request.method == "POST" && path.startsWith("/jwglxt/cdjy/cdjy_cxQtlb.html") ->
                        MockResponse().setBody("""{"DQZC":"16","DQXQ":"2","nxqzcList":[$weeks]}""")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }

        val result = repository.fetchEmptyClassroomMeta(TermSpec(2025, 1))

        assertTrue("Expected Ok, got $result", result is GradeRepository.ApiResult.Ok)
        val meta = (result as GradeRepository.ApiResult.Ok).value
        assertEquals(CampusOption.DEFAULTS, meta.campuses)
        assertEquals(listOf("02a", "04", "05", "08", "07", "201"), meta.buildings.map { it.code })
        assertEquals("崇义楼", meta.buildings.first().displayName)
        assertEquals("东校区实验楼", meta.buildings.last().displayName)
        assertEquals(16, meta.currentWeek)
        assertEquals(2, meta.currentDayOfWeek)
        assertEquals(20, meta.totalWeeks)

        val referer = server.url("/jwglxt/").toString() +
            "cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default"

        val get = server.takeRequest()
        assertEquals("GET", get.method)
        val getUrl = get.requestUrl!!
        assertEquals("/jwglxt/cdjy/cdjy_cxXqjc.html", getUrl.encodedPath)
        assertEquals("N2155", getUrl.queryParameter("gnmkdm"))
        assertEquals("1", getUrl.queryParameter("xqh_id"))
        assertEquals("2025", getUrl.queryParameter("xnm"))
        assertEquals("3", getUrl.queryParameter("xqm"))
        assertEquals("XMLHttpRequest", get.getHeader("X-Requested-With"))
        assertEquals(referer, get.getHeader("Referer"))

        val post = server.takeRequest()
        assertEquals("POST", post.method)
        assertEquals("/jwglxt/cdjy/cdjy_cxQtlb.html?gnmkdm=N2155", post.path)
        assertEquals("XMLHttpRequest", post.getHeader("X-Requested-With"))
        assertEquals(referer, post.getHeader("Referer"))
        val form = formBody(post.body.readUtf8())
        assertEquals("2025", form["xnm"])
        assertEquals("3", form["xqm"])
        assertEquals("1", form["xqh_id"])
    }

    @Test
    fun `fetchEmptyClassroomMeta invalidates session on http 901`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=EXPIRED; route=ROUTE456")
        server.enqueue(MockResponse().setResponseCode(901))

        val result = repository.fetchEmptyClassroomMeta(TermSpec(2025, 1))

        assertTrue("Expected Err, got $result", result is GradeRepository.ApiResult.Err)
        assertNull(sessionStore.cookieHeader())
        assertFalse(repository.hasSession())
    }

    @Test
    fun `fetchEmptyClassroomMeta invalidates session when second endpoint returns 902`() = runTest {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.enqueue(MockResponse().setBody("""{"lhList":[]}"""))
        server.enqueue(MockResponse().setResponseCode(902))

        val result = repository.fetchEmptyClassroomMeta(TermSpec(2025, 1))

        assertTrue("Expected Err, got $result", result is GradeRepository.ApiResult.Err)
        assertNull(sessionStore.cookieHeader())
    }

    @Test
    fun `empty classroom queries require a saved session before making requests`() = runTest {
        val classrooms = repository.fetchEmptyClassrooms(EmptyClassroomQuery(2025, 1, 1, 1, setOf(1)))
        assertTrue(classrooms is GradeRepository.ApiResult.Err)

        val meta = repository.fetchEmptyClassroomMeta(TermSpec(2025, 1))
        assertTrue(meta is GradeRepository.ApiResult.Err)

        assertEquals(0, server.requestCount)
    }

    // ---------- Helpers ----------

    private fun query(
        week: Int = 1,
        periods: Set<Int> = setOf(1),
        term: Int = 1,
        xnm: Int = 2025,
        dayOfWeek: Int = 1,
        campusId: String = "",
        buildingCode: String = "",
    ) = EmptyClassroomQuery(
        xnm = xnm,
        term = term,
        week = week,
        dayOfWeek = dayOfWeek,
        periods = periods,
        campusId = campusId,
        buildingCode = buildingCode,
    )

    private fun room(
        id: String,
        name: String,
        buildingCode: String,
        buildingName: String,
        campusId: String = "1",
        campusName: String = if (campusId == "1") "西校区" else "东校区",
        category: String = "单班教室",
        seats: Int = 50,
        floor: String = "1",
        code: String = id,
    ) = EmptyClassroomItem(
        id = id,
        code = code,
        name = name,
        buildingCode = buildingCode,
        buildingName = buildingName,
        campusId = campusId,
        campusName = campusName,
        category = category,
        seats = seats,
        floor = floor,
        borrowable = true,
    )

    private fun formBody(raw: String): Map<String, String> = raw.split('&').associate { part ->
        val pieces = part.split('=', limit = 2)
        URLDecoder.decode(pieces[0], "UTF-8") to
            URLDecoder.decode(pieces.getOrElse(1) { "" }, "UTF-8")
    }

    private class FakeAcademicSessionStore : AcademicSessionStore(null, null) {
        private var header: String? = null
        override suspend fun cookieHeader(): String? = header
        override suspend fun saveCookieHeader(raw: String?) {
            header = normalizeCookieHeader(raw)
        }

        override suspend fun clear() {
            header = null
        }
    }
}
