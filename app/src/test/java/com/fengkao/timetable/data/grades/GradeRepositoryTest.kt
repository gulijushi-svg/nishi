package com.fengkao.timetable.data.grades

import com.fengkao.timetable.data.TermSpec
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class GradeRepositoryTest {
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

    @Test
    fun `menu anchor with hash href and clickMenu resolves real grade endpoint instead of root`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/xtgl/index_initMenu.html") -> MockResponse().setBody(
                        """
                        <html><body>
                        <a href="#" onclick="clickMenu('N305005','/cjcx/cjcx_cxXsgrcj.html','学生成绩查询','null'); return false;">学生成绩查询</a>
                        </body></html>
                        """.trimIndent()
                    )
                    path.startsWith("/jwglxt/cjcx/cjcx_cxXsgrcj.html") && path.contains("doType=query") -> {
                        val body = request.body.readUtf8()
                        if (body.contains("xnm=2025") && body.contains("xqm=3")) {
                            MockResponse().setBody(
                                """{"items":[{"kch_id":"CS201","kcmc":"数据结构","jsxm":"张老师","xf":"4.0","cj":"91","jd":"4.1","ksxz":"正常考试"}]}"""
                            )
                        } else {
                            MockResponse().setBody("""{"items":[]}""")
                        }
                    }
                    else -> MockResponse().setResponseCode(403)
                }
            }
        }

        val term1 = repository.fetchGrades(TermSpec(2025, 1))
        assertTrue("Expected Success, got $term1", term1 is GradeRepository.Outcome.Success)
        val snap1 = (term1 as GradeRepository.Outcome.Success).snapshot!!
        assertEquals(1, snap1.records.size)
        assertEquals("数据结构", snap1.records.single().title)

        val term2 = repository.fetchGrades(TermSpec(2025, 2))
        assertTrue("Expected Success for empty semester, got $term2", term2 is GradeRepository.Outcome.Success)
        assertTrue((term2 as GradeRepository.Outcome.Success).snapshot!!.records.isEmpty())
    }

    @Test
    fun `menu anchor with bare hash href and no clickMenu falls back to standard zfn endpoints`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/xtgl/index_initMenu.html") ->
                        MockResponse().setBody("""<html><body><a href="#">成绩查询</a></body></html>""")
                    path.startsWith("/jwglxt/cjcx/cjcx_cxXsgrcj.html") ->
                        MockResponse().setResponseCode(404)
                    path.startsWith("/jwglxt/cjcx/cjcx_cxDgXscj.html") && path.contains("doType=query") ->
                        MockResponse().setBody(
                            """{"items":[{"kch_id":"MA102","kcmc":"高等数学","xf":"5.0","cj":"88","jd":"3.8"}]}"""
                        )
                    else -> MockResponse().setResponseCode(403)
                }
            }
        }

        val outcome = repository.fetchGrades(TermSpec(2024, 2))
        assertTrue("Expected Success via fallback endpoint, got $outcome", outcome is GradeRepository.Outcome.Success)
        assertEquals("高等数学", (outcome as GradeRepository.Outcome.Success).snapshot!!.records.single().title)
        assertTrue(repository.lastConfirmedGradeEndpoint().orEmpty().contains("cjcx_cxDgXscj.html"))
    }

    @Test
    fun `zfsoft http 901 ajax session timeout invalidates session instead of reporting network failure`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=EXPIRED; route=ROUTE456")
        server.enqueue(MockResponse().setResponseCode(901))

        val outcome = repository.fetchGrades(TermSpec(2025, 1))
        assertTrue(outcome is GradeRepository.Outcome.Failure)
        val msg = (outcome as GradeRepository.Outcome.Failure).message
        assertTrue("Expected session expired message, got: $msg", msg.contains("失效") || msg.contains("登录"))
        assertNull(sessionStore.cookieHeader())
    }

    @Test
    fun `login with unquoted mmsfjm zero establishes session and queries grades`() = runBlocking {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/xtgl/login_slogin.html") && request.method == "GET" ->
                        MockResponse()
                            .addHeader("Set-Cookie", "JSESSIONID=NEW_SESS; Path=/jwglxt; HttpOnly")
                            .addHeader("Set-Cookie", "route=NEW_ROUTE; Path=/")
                            .setBody(
                                """
                                <html><body>
                                <input type="hidden" name="mmsfjm" id="mmsfjm" value= 0>
                                <form action="/jwglxt/xtgl/login_slogin.html" method="post">
                                  <input type="hidden" name="csrftoken" value="tok-123"/>
                                  <input type="password" name="mm" id="hidMm" style="display:none">
                                  <input type="text" name="mm" id="mm">
                                </form>
                                </body></html>
                                """.trimIndent()
                            )
                    path.startsWith("/jwglxt/xtgl/login_slogin.html") && request.method == "POST" ->
                        MockResponse()
                            .addHeader("Set-Cookie", "rememberMe=deleteMe; Path=/jwglxt; Max-Age=0")
                            .setBody("<html><body>index_initMenu</body></html>")
                    path.startsWith("/jwglxt/xtgl/index_initMenu.html") ->
                        MockResponse().setBody("<html><body>首页</body></html>")
                    path.startsWith("/jwglxt/cjcx/cjcx_cxXsgrcj.html") ->
                        MockResponse().setBody("""{"items":[{"kcmc":"大学英语","xf":"2.0","cj":"85","jd":"3.5"}]}""")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }

        val ensured = repository.ensureSession("20240001", "secret")
        assertTrue("Expected session ensured, got $ensured", ensured is GradeRepository.ApiResult.Ok)
        val savedCookie = sessionStore.cookieHeader().orEmpty()
        assertTrue(savedCookie.contains("JSESSIONID=NEW_SESS"))
        assertTrue(savedCookie.contains("route=NEW_ROUTE"))
        assertTrue(!savedCookie.contains("deleteMe"))

        val grades = repository.fetchGrades(TermSpec(2025, 1))
        assertTrue(grades is GradeRepository.Outcome.Success)
        assertEquals("大学英语", (grades as GradeRepository.Outcome.Success).snapshot!!.records.single().title)
    }

    @Test
    fun `background sync reuses saved session without logging in again`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=SAVED; route=R1")
        val kb = """{"kcmc":"高等数学","cdmc":"A-201","xm":"陈老师","xqj":"1","jc":"1-2","zcd":"1-16周"}"""
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html") ->
                        MockResponse().setBody("""{"xsxx":{"XH_ID":"20240001"},"kbList":[$kb]}""")
                    path.startsWith("/jwglxt/xtgl/login_slogin.html") ->
                        MockResponse().setResponseCode(500)
                    else -> MockResponse().setBody("""{"items":[]}""")
                }
            }
        }

        val outcome = repository.loginAndFetch("20240001", "secret", includeSchedule = true, reuseSession = true)
        assertTrue("Expected Success, got $outcome", outcome is GradeRepository.Outcome.Success)
        assertEquals("高等数学", (outcome as GradeRepository.Outcome.Success).schedule!!.courses.first().name)
        val paths = (0 until server.requestCount).map { server.takeRequest().path.orEmpty() }
        assertTrue("Should not hit login page: $paths", paths.none { it.contains("login_slogin") })
    }

    @Test
    fun manualScheduleRequestUsesTheSelectedTerm() = runBlocking {
        val requested = TermSpec(2020, 2)
        val course = """{"kcmc":"数学","xqj":"1","jc":"1-2","zcd":"1-16周"}"""
        sessionStore.saveCookieHeader("JSESSIONID=TEST")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                if (request.path.orEmpty().contains("/kbcx/")) {
                    MockResponse().setBody("""{"xsxx":{"XH_ID":"20240001"},"kbList":[$course]}""")
                } else MockResponse().setBody("""{"items":[]}""")
        }

        val result = repository.loginAndFetch(
            "20240001", "test", includeSchedule = true, reuseSession = true, term = requested,
        )
        val schedule = requireNotNull((result as GradeRepository.Outcome.Success).schedule)
        assertEquals(requested, TermSpec(schedule.xnm, schedule.term))
        val request = (0 until server.requestCount).map { server.takeRequest() }
            .single { it.path.orEmpty().contains("/kbcx/") }
        assertEquals(setOf("xnm=2020", "xqm=12"), request.body.readUtf8().split("&").toSet())
    }

    @Test
    fun `background sync falls back to full login when saved session is expired`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=STALE")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html") -> MockResponse().setResponseCode(901)
                    // 登录页不可达：说明确实尝试了完整登录
                    path.startsWith("/jwglxt/xtgl/login_slogin.html") -> MockResponse().setResponseCode(503)
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }

        val outcome = repository.loginAndFetch("20240001", "secret", includeSchedule = true, reuseSession = true)
        assertTrue("Expected Failure, got $outcome", outcome is GradeRepository.Outcome.Failure)
        val paths = (0 until server.requestCount).map { server.takeRequest().path.orEmpty() }
        assertTrue("Should retry with full login: $paths", paths.any { it.contains("login_slogin") })
    }

    @Test
    fun `background sync logs in when the reused timetable belongs to another account`() = runBlocking {
        assertBackgroundSyncLogsIn("""{"XH_ID":"20240002"}""")
    }

    @Test
    fun `background sync logs in when the reused timetable has no student ID`() = runBlocking {
        assertBackgroundSyncLogsIn("""{"XM":"其他账号"}""")
    }

    private suspend fun assertBackgroundSyncLogsIn(reusedStudent: String) {
        sessionStore.saveCookieHeader("JSESSIONID=WEBVIEW")
        val loginPath = "/jwglxt/xtgl/login_slogin.html"
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith(loginPath) && request.method == "GET" -> MockResponse()
                        .addHeader("Set-Cookie", "JSESSIONID=LOGGED_IN; Path=/jwglxt; HttpOnly")
                        .setBody("""<input name="mmsfjm" value="0"><input name="csrftoken" value="test">""")
                    path.startsWith(loginPath) -> MockResponse().setBody("<html>index_initMenu</html>")
                    path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html") -> {
                        val loggedIn = request.getHeader("Cookie").orEmpty().contains("JSESSIONID=LOGGED_IN")
                        val student = if (loggedIn) """{"XH_ID":"20240001"}""" else reusedStudent
                        val course = if (loggedIn) "当前账号课程" else "其他账号课程"
                        MockResponse().setBody(
                            """{"xsxx":$student,"kbList":[{"kcmc":"$course","xqj":"1","jc":"1-2","zcd":"1-16周"}]}""",
                        )
                    }
                    else -> MockResponse().setBody("""{"items":[]}""")
                }
            }
        }

        val outcome = repository.loginAndFetch("20240001", "secret", includeSchedule = true, reuseSession = true)
        assertTrue("Expected Success after logging in, got $outcome", outcome is GradeRepository.Outcome.Success)
        val schedule = (outcome as GradeRepository.Outcome.Success).schedule!!
        assertEquals("20240001", schedule.student.studentId)
        assertEquals("当前账号课程", schedule.courses.single().name)
        val requests = (0 until server.requestCount).map { server.takeRequest() }
        assertTrue(requests.first().getHeader("Cookie").orEmpty().contains("JSESSIONID=WEBVIEW"))
        val login = requests.single { it.method == "POST" && it.path.orEmpty().startsWith(loginPath) }
        assertTrue(login.body.readUtf8().contains("yhm=20240001"))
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
