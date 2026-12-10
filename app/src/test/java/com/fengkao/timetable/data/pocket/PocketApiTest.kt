package com.fengkao.timetable.data.pocket

import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class PocketApiTest {
    private lateinit var server: MockWebServer
    private lateinit var store: MemoryPocketStore
    private lateinit var repo: PocketRepository

    @Before fun setup() {
        server = MockWebServer()
        server.start()
        val base = server.url("/").toString()
        val api = PocketApi(
            client = OkHttpClient(),
            lutBase = base,
            legacyBase = base.trimEnd('/'),
            clockSeconds = { 1_700_000_000L },
            echo = { "11111111-1111-4111-8111-111111111111" },
            iv = { ByteArray(16) { 7 } },
        )
        store = MemoryPocketStore()
        repo = PocketRepository(api, store)
    }

    @After fun tearDown() {
        server.shutdown()
    }

    @Test fun loginUsesResolvedSchoolIdAndAcademicStudentId() {
        enqueueSchools()
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"token":"lut-token","sid":2401,"oldUserInfo":{"oauth_token":"ot","oauth_token_secret":"os"},"baseUserInfo":{"id":"100","username":"20240101","realname":"林夏"}}}"""
        ))

        assertEquals(null, repo.login("20240101", "pw"))
        assertTrue(repo.loggedIn())
        assertEquals("20240101", repo.boundStudentId())
        assertEquals("林夏", repo.session.realname)
        assertEquals("郑州师范学院", repo.session.schoolName)

        val schoolRequest = server.takeRequest()
        assertEquals("/uc/school/list", schoolRequest.path)
        assertEquals(null, schoolRequest.getHeader("X-Sign"))
        server.takeRequest()
        val login = server.takeRequest()
        assertEquals("/uc/user/login", login.path)
        assertTrue(login.getHeader("X-Sign").orEmpty().isNotBlank())
        assertEquals(
            """{"echo":"11111111-1111-4111-8111-111111111111","client":"android","timestamp":"1700000000"}""",
            PocketSign.open(login.getHeader("X-Sign").orEmpty()),
        )
        val body = JSONObject(login.body.readUtf8())
        assertEquals("20240101", body.getString("userName"))
        assertEquals(2401L, body.getLong("sid"))
        assertEquals("pw", body.getString("password"))
        assertFalse(body.toString().contains("郑州师范学院"))
        assertEquals(null, login.getHeader("Authorization"))
    }

    @Test fun demoModeDoesNotContactPocket() {
        val demo = PocketRepository(
            PocketApi(OkHttpClient(), server.url("/").toString(), server.url("/").toString().trimEnd('/')),
            MemoryPocketStore(),
            demo = true,
        )
        val error = runCatching { demo.login("20240101", "pw") }.exceptionOrNull()
        assertEquals("演示模式不连接 PU 口袋", error?.message)
        assertEquals(0, server.requestCount)
    }

    @Test fun missingSchoolFailsBeforePasswordIsSent() {
        server.enqueue(MockResponse().setBody("""{"code":0,"data":{"list":[{"id":1,"name":"其他学校"}]}}"""))
        server.enqueue(MockResponse().setBody("[]"))
        val error = runCatching { repo.login("20240101", "pw") }.exceptionOrNull()
        assertTrue(error is PocketException)
        assertTrue(error?.message.orEmpty().contains("郑州师范学院"))
        assertFalse(repo.loggedIn())
        assertEquals(2, server.requestCount)
    }

    @Test fun activityRequestCarriesBearerToken() {
        enqueueSchools()
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"token":"lut-token","sid":"2401","baseUserInfo":{"id":"100","username":"20240101"},"oldUserInfo":{"oauth_token":"ot","oauth_token_secret":"os"}}}"""
        ))
        repo.login("20240101", "pw")
        repeat(3) { server.takeRequest() }
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"list":[{"id":3,"name":"讲座"}],"pageInfo":{"count":1}}}"""
        ))
        val page = repo.activities(1, "")
        assertEquals("讲座", page.items.single().name)
        val request = server.takeRequest()
        assertEquals("/apis/activity/list", request.path)
        assertEquals("Bearer lut-token:2401", request.getHeader("Authorization"))
        assertTrue(request.getHeader("X-Sign").orEmpty().isNotBlank())
    }

    @Test fun gateway502DuringSilentReloginPreservesSavedCredentials() {
        enqueueSchools()
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"token":"old-token","sid":"2401","baseUserInfo":{"id":"100","username":"20240101"},"oldUserInfo":{"oauth_token":"ot","oauth_token_secret":"os"}}}"""
        ))
        repo.login("20240101", "pw")
        repeat(3) { server.takeRequest() }

        // Protected call returns 401 -> silent relogin hits 502 HTML gateway page
        server.enqueue(MockResponse().setBody("""{"code":401,"message":"Please Login"}"""))
        server.enqueue(MockResponse().setResponseCode(502).setBody("<html>502 Bad Gateway</html>"))

        val error = runCatching { repo.activities(1, "") }.exceptionOrNull()
        assertTrue(error is PocketException)
        assertTrue((error as PocketException).transient)
        assertTrue(repo.loggedIn())
        assertEquals("20240101", repo.boundStudentId())
        assertEquals("pw", store.load()?.password)
    }

    @Test fun smsLoginFallsBackToLegacyOauthWhenMissing() {
        enqueueSchools()
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"mobileLogin":{"needCheck":1,"phone":"13800138000","username":"u1","sid":"2401"}}}"""
        ))
        val challenge = repo.login("20240101", "pw")
        assertEquals("13800138000", challenge?.phone)
        assertFalse(repo.loggedIn())

        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"token":"sms-token","sid":"2401","baseUserInfo":{"id":"100","username":"20240101"}}}"""
        ))
        server.enqueue(MockResponse().setBody(
            """{"content":{"oauth_token":"legacy-tok","oauth_token_secret":"legacy-sec"}}"""
        ))
        repo.loginSms("13800138000", "123456", "u1", "2401", "20240101", "pw")
        assertTrue(repo.loggedIn())
        assertEquals("legacy-tok", repo.webSession().oauthToken)
        assertEquals("legacy-sec", repo.webSession().oauthSecret)
    }

    @Test fun serverEntriesDropCampusLife() {
        val session = PocketSession().apply {
            oauthToken = "ot"
            oauthSecret = "os"
            lutToken = "t"
            goId = "2401"
            schoolGoId = "2401"
            uid = "1"
        }
        val api = PocketApi(OkHttpClient(), server.url("/").toString(), server.url("/").toString().trimEnd('/'))
        server.enqueue(MockResponse().setBody(
            """{"code":0,"content":[{"name":"校园生活","code":"CampusLife","url":"https://example"},{"name":"二课部落","code":"pu_organization","url":"https://example/tribe"}]}"""
        ))
        val entries = api.entries(session)
        assertEquals(listOf("二课部落"), entries.map { it.name })
        val request = server.takeRequest()
        assertTrue(request.path.orEmpty().startsWith("/api/article/allEntry"))
    }

    private fun enqueueSchools() {
        server.enqueue(MockResponse().setBody(
            """{"code":0,"data":{"list":[{"id":9,"name":"郑州大学"},{"id":2401,"name":"郑州师范学院"}]}}"""
        ))
        server.enqueue(MockResponse().setBody("""[{"name":"郑州师范学院","school":"88"}]"""))
    }
}

private class MemoryPocketStore : PocketSessionStore {
    private var record: PocketRecord? = null

    override fun load(): PocketRecord? = record?.let { saved ->
        saved.copy(session = PocketSession().apply { copyFrom(saved.session) })
    }

    override fun save(record: PocketRecord) {
        this.record = record.copy(session = PocketSession().apply { copyFrom(record.session) })
    }

    override fun clear() {
        record = null
    }
}
