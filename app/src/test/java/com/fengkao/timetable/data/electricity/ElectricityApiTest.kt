package com.fengkao.timetable.data.electricity

import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.URLDecoder

class ElectricityApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: ElectricityApi

    @Before
    fun setup() {
        server = MockWebServer()
        server.start()
        api = ElectricityApi(
            client = OkHttpClient(),
            baseUrl = server.url("/").toString(),
        )
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun sendsExpectedPostForm() {
        val response = """{"body":"{\"roomlist\":[]}"}"""
        server.enqueue(MockResponse().setBody(response))

        assertEquals(response, api.fetch("20260001"))

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/smartWaterAndElectricityService/SWAEEncryptServlet", request.path)
        assertTrue(request.getHeader("Content-Type")!!.startsWith("application/x-www-form-urlencoded"))
        val form = formBody(request.body.readUtf8())
        assertEquals("getbindroom", form["method"])
        assertTrue(form["jmData"].orEmpty().isNotBlank())
        assertFalse(form.containsKey("encryptData"))
        assertTrue(form["randomStr"].orEmpty().isNotBlank())
        assertTrue(form["timestamp"].orEmpty().isNotBlank())
    }

    @Test
    fun bindingReadsCurrentAndLegacyZoneResponses() {
        // Synthetic encrypted {"result_":true,"body":{"result":"0","data":[{"id":1,"name":"西校区"}]}}.
        val payload = "mb2y7DEYZnflu/FbZ2Q+XAzY30kb+GOACbA5o9ee0CedcN/Mmrp7980cu9xJmbZB" +
            "ZNX4N5glKB+wxgV3MyvB2xzJel9WGmi8+XpCo6pDzyM="
        for (field in listOf("jmData", "encryptData")) {
            val response = """{"timestamp":"1234567890123","randomStr":"ABCDEFGHIJ","$field":"$payload"}"""
            server.enqueue(MockResponse().setBody(response))

            val zones = ElectricityBindingParser.parseAreas(api.zones(""))

            assertEquals(field, listOf(ElectricityArea(1, "西校区")), zones)
            val form = formBody(server.takeRequest().body.readUtf8())
            assertEquals("getzonelist", form["method"])
            assertTrue(form["jmData"].orEmpty().isNotBlank())
        }
    }

    @Test
    fun placeholderAccountsAreTreatedAsMissing() {
        assertEquals("", ElectricityAccount.normalize("网页导入"))
        assertEquals("", ElectricityAccount.normalize("123"))
        assertEquals("20260001", ElectricityAccount.normalize(" 20260001 "))
    }

    @Test
    fun httpFailureDoesNotExposeResponseBody() {
        server.enqueue(MockResponse().setResponseCode(503).setBody("server-secret"))

        val error = assertThrows(IOException::class.java) { api.fetch("20260001") }

        assertFalse(error.message.orEmpty().contains("server-secret"))
        assertFalse(error.message.orEmpty().contains("20260001"))
    }

    @Test
    fun blankResponseIsRejected() {
        server.enqueue(MockResponse().setBody(""))

        assertThrows(IOException::class.java) { api.fetch("20260001") }
    }

    private fun formBody(raw: String): Map<String, String> = raw.split('&').associate { part ->
        val pieces = part.split('=', limit = 2)
        URLDecoder.decode(pieces[0], "UTF-8") to
            URLDecoder.decode(pieces.getOrElse(1) { "" }, "UTF-8")
    }

    @Test fun bindingNeedsUnambiguousSuccessCode() {
        for (raw in listOf("{}", """{"result_":true}""", """{"code_":0.3}""",
            """{"result":0,"code_":-1}""", """{"result":0,"result_":false}""")) {
            assertFalse(ElectricityBindingParser.parseBind(raw) is ElectricityBindOutcome.Success)
        }
        assertTrue(ElectricityBindingParser.parseBind("""{"result":"0"}""") is ElectricityBindOutcome.Success)
    }

    @Test fun watchedRoomSurvivesPrimaryFailureButNotSignOut() = kotlinx.coroutines.runBlocking {
        val folder = java.nio.file.Files.createTempDirectory("electricity-synthetic").toFile()
        try {
            val store = ElectricityStore(folder)
            store.addWatchedRoom(WatchedElectricityRoom("演示房间", "A"))
            server.enqueue(MockResponse().setResponseCode(503))
            server.enqueue(MockResponse().setBody("""{"roomfullname":"演示房间","detaillist":[{"use":2,"odd":3,"status":1}]}"""))
            val result = ElectricityRepository(null, api, store).fetch("20260001")
            assertTrue(result is ElectricityResult.Success)
            assertEquals(2, server.requestCount)
            assertEquals(3.0, store.load()!!.rooms.single().remainingKwh, 0.0)
            store.purge()
            assertTrue(ElectricityStore(folder).loadWatchedRooms().isEmpty())
            assertTrue(store.load() == null)
        } finally {
            folder.deleteRecursively()
        }
    }
}
