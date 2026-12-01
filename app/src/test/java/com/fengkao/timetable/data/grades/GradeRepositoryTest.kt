package com.fengkao.timetable.data.grades

import com.fengkao.timetable.data.TermSpec
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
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
            allowCustomHostForTest = true,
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
    fun `fetchSchedule queries requested term with cookie without password`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                val body = request.body.readUtf8()
                return if (path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html") &&
                    body.contains("xnm=2024") && body.contains("xqm=12")
                ) {
                    MockResponse().setBody(
                        """
                        {
                          "xsxx": {"XM":"测试同学","XH_ID":"20240001","BJMC":"1班"},
                          "kbList": [{"kcmc":"编译原理","cdmc":"明理楼 101","xm":"李老师","xqj":"2","jc":"3-4","zcd":"1-16周"}]
                        }
                        """.trimIndent()
                    )
                } else {
                    MockResponse().setResponseCode(404)
                }
            }
        }

        val outcome = repository.fetchSchedule(TermSpec(2024, 2))
        assertTrue("Expected Success, got $outcome", outcome is GradeRepository.Outcome.Success)
        val schedule = (outcome as GradeRepository.Outcome.Success).schedule!!
        assertEquals(2024, schedule.xnm)
        assertEquals(2, schedule.term)
        assertEquals("编译原理", schedule.courses.single().name)
    }

    @Test
    fun `untrusted baseUrlOverride is rejected when allowCustomHostForTest is false`() = runBlocking {
        val evilRepo = GradeRepository(
            context = null,
            baseClient = OkHttpClient(),
            sessionStore = sessionStore,
            baseUrlOverride = server.url("/jwglxt/").toString(),
            allowCustomHostForTest = false,
        )
        evilRepo.ensureSession("20240001", "secret")
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `concurrent fetchGrades and fetchSchedule are serialized by mutex`() = runBlocking {
        sessionStore.saveCookieHeader("JSESSIONID=DEMO123; route=ROUTE456")
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path.orEmpty()
                return when {
                    path.startsWith("/jwglxt/kbcx/xskbcx_cxXsKb.html") -> MockResponse().setBody(
                        """{"kbList":[{"kcmc":"算法","cdmc":"A1","xm":"王老师","xqj":"1","jc":"1-2","zcd":"1-8周"}]}"""
                    )
                    path.startsWith("/jwglxt/xtgl/index_initMenu.html") ->
                        MockResponse().setBody("<html><body></body></html>")
                    path.startsWith("/jwglxt/cjcx/cjcx_cxXsgrcj.html") ->
                        MockResponse().setBody("""{"items":[{"kcmc":"算法","xf":"3.0","cj":"92","jd":"4.2"}]}""")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }

        coroutineScope {
            val s = async { repository.fetchSchedule(TermSpec(2025, 1)) }
            val g = async { repository.fetchGrades(TermSpec(2025, 1)) }
            assertTrue(s.await() is GradeRepository.Outcome.Success)
            assertTrue(g.await() is GradeRepository.Outcome.Success)
        }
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
