package com.fengkao.timetable.data.update

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckerTest {

    @Test
    fun `release source points at the repository that actually publishes releases`() {
        // 回归：此前写成了 f3ngka0/nishi，GitHub 返回 404，Android 端永远收不到更新。
        assertEquals("gulijushi-svg", UpdateChecker.RELEASE_OWNER)
        assertEquals("nishi", UpdateChecker.RELEASE_REPO)
    }

    @Test
    fun `requests latest release of configured repo and picks apk asset`() = runBlocking {
        val server = MockWebServer()
        server.enqueue(
            MockResponse().setBody(
                """
                {"tag_name":"v1.2.2","name":"泥石 1.2.2","body":"修复","html_url":"https://example.com/r",
                 "assets":[{"name":"nishi-ios-1.2.2.ipa","browser_download_url":"https://example.com/a.ipa"},
                           {"name":"nishi-1.2.2-release.apk","browser_download_url":"https://example.com/a.apk"}]}
                """.trimIndent()
            )
        )
        server.start()
        try {
            val info = UpdateChecker(apiBase = server.url("/").toString().trimEnd('/'), currentVersion = "1.2.1")
                .check().getOrThrow()
            val path = server.takeRequest().path
            assertEquals("/repos/gulijushi-svg/nishi/releases/latest", path)
            assertEquals("1.2.2", info.version)
            assertEquals("https://example.com/a.apk", info.apkUrl)
            assertTrue(info.newer)
        } finally {
            server.shutdown()
        }
    }
}
