package com.fengkao.timetable.ui.pickup

import kotlinx.coroutines.delay
import java.net.URI

/** Short platform switches share a page. After a minute away it must load afresh. */
internal const val STATION_IDLE_LIMIT_MS = 60_000L

internal enum class StationLoadStage(val timeoutMessage: String) {
    PAGE("页面加载超时，请稍后重试"),
    CARD("获取菜鸟驿站身份码超时，请稍后重试");

    suspend fun failIfStillWaiting(current: () -> StationLoadStage?, fail: (String) -> Unit) {
        delay(35_000)
        if (current() == this) fail(timeoutMessage)
    }
}

internal fun stationLoadStage(
    loading: Boolean,
    error: String?,
    url: String,
    cardPhase: CainiaoCardPhase,
): StationLoadStage? = when {
    error != null -> null
    loading -> StationLoadStage.PAGE
    cardPhase == CainiaoCardPhase.LOADING && StationWeb.isCainiaoIdentityPage(url) -> StationLoadStage.CARD
    else -> null
}

/** Only these public entry points can be selected from native UI. Never include account data in a URL. */
internal enum class StationWeb(val label: String, val url: String) {
    CAINIAO("菜鸟出库码", StationPage.CAINIAO.webpage),
    TAOBAO("淘宝驿站", "https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home");

    companion object {
        // Do not reuse the HTTP client's login policy. A web navigation must not pass an app
        // intent, a non-HTTPS URL, embedded credentials or an ambiguous authority to Android.
        fun host(raw: String): String? {
            if ('\\' in raw || raw.any { it.isISOControl() }) return null
            val uri = try { URI(raw) } catch (_: java.net.URISyntaxException) { return null }
            if (!uri.scheme.equals("https", ignoreCase = true) || uri.rawUserInfo != null ||
                uri.port !in listOf(-1, 443)) return null
            val host = uri.host?.lowercase() ?: return null
            if (uri.rawAuthority.lowercase() !in setOf(host, "$host:443")) return null
            return host.takeIf {
                it == "taobao.com" || it.endsWith(".taobao.com") ||
                    it == "cainiao.com" || it.endsWith(".cainiao.com")
            }
        }

        /** Strip Android WebView markers so Cainiao/Taobao H5 renders cleanly without app-download nags. */
        fun cleanUserAgent(raw: String): String = raw
            .replace("; wv", "")
            .replace(Regex("""\bVersion/\d+\.\d+\s+"""), "")
            .replace(Regex("""\s{2,}"""), " ")
            .trim()

        /** True only for the exact official Cainiao identity-code page document. */
        fun isCainiaoIdentityPage(raw: String): Boolean {
            if (host(raw) != "page.cainiao.com") return false
            val uri = try { URI(raw) } catch (_: java.net.URISyntaxException) { return false }
            return uri.path == "/cn-app-web/identity-code/index.html"
        }
    }
}
