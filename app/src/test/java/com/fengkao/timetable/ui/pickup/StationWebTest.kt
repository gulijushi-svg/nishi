package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.model.StationRequirement
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Test

class StationWebTest {
    @Test fun fixedEntrypointsDoNotPassAccountData() {
        for (page in StationWeb.entries) {
            val parsed = java.net.URI(page.url)
            assertEquals(parsed.host, StationWeb.host(page.url))
            assertNull(parsed.query)
            assertNull(parsed.userInfo)
        }
        assertEquals("https://page.cainiao.com/cn-app-web/identity-code/index.html#/", StationWeb.CAINIAO.url)
        assertEquals("login.m.taobao.com", StationWeb.host("https://LOGIN.M.TAOBAO.COM:443/login.htm?returnURL=a%2Fb"))
        assertEquals("page.cainiao.com", StationWeb.host("https://page.cainiao.com/#/"))
    }

    @Test fun browserNeverHandsOffUntrustedNavigationOrOpensAppSchemes() {
        for (bad in listOf(
            "http://page.cainiao.com", "httpS://example.org", "https://page.cainiao.com.example.org/",
            "https://attacker@page.cainiao.com/", "https://page.cainiao.com@other.example/",
            "https://@page.cainiao.com", "https://nottaobao.com", "https://notcainiao.com",
            "https://page.cainiao.com:444/", "https://page.cainiao.com:/", "https://%74aobao.com/",
            "https://page.cainiao.com\\@other.example/", "https://taobao.com%2f@other.example/",
            "https://taobao.com./", "https://taobao.com\n", "javascript:void(0)", "file:///something",
            "content://page.cainiao.com", "data:text/html,hello", "taobao://m.taobao.com/",
            "guoguo://go/station_code", "intent://page.cainiao.com/", "//page.cainiao.com", "",
        )) assertNull(bad, StationWeb.host(bad))
    }

    @Test fun stationStatusNamesTheChannelAndDoesNotImplyAnotherAccountNeedsBinding() {
        val taobao = IdCodeUiState(IdentityEntry.TAOBAO, loggedIn = true, requirement = StationRequirement.PROFILE)
        val cainiao = taobao.copy(entry = IdentityEntry.CAINIAO)
        assertTrue(taobao.title.startsWith("淘宝"))
        assertTrue(cainiao.title.startsWith("菜鸟"))
        assertNotEquals(taobao.title, cainiao.title)
        assertFalse(StationRequirement.PROFILE.instructions(IdentityEntry.TAOBAO).contains("绑定"))
        val unclear = cainiao.copy(requirement = StationRequirement.CHECK_WEB)
        assertFalse(unclear.title.contains("未认证"))
        assertNotEquals(unclear.stationLabel, cainiao.copy(requirement = StationRequirement.VERIFICATION).stationLabel)
        assertNull(unclear.copy(requirement = null).stationLabel)
    }

    @Test fun cleansWebViewMarkersAndMatchesOnlyExactCainiaoIdentityPage() {
        val raw = "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36"
        val clean = StationWeb.cleanUserAgent(raw)
        assertFalse(clean.contains("; wv"))
        assertFalse(clean.contains("Version/4.0"))
        assertTrue(clean.contains("Chrome/131.0.0.0"))
        assertTrue(clean.contains("Mobile Safari/537.36"))

        assertTrue(StationWeb.isCainiaoIdentityPage("https://page.cainiao.com/cn-app-web/identity-code/index.html#/"))
        assertTrue(StationWeb.isCainiaoIdentityPage("https://page.cainiao.com/cn-app-web/identity-code/index.html#/?bizEntry=TAOBAO_GUOGUO"))
        assertFalse(StationWeb.isCainiaoIdentityPage("https://page.cainiao.com/other/index.html"))
        assertFalse(StationWeb.isCainiaoIdentityPage("https://example.org/cn-app-web/identity-code/index.html#/"))
        assertFalse(StationWeb.isCainiaoIdentityPage("http://page.cainiao.com/cn-app-web/identity-code/index.html#/"))
    }

    @Test fun cardGetsItsOwnTimeoutAfterNavigationUntilReadyOrLogin() {
        val page = StationWeb.CAINIAO.url
        val waiting = CainiaoCardPhase.LOADING
        assertEquals(StationLoadStage.PAGE, stationLoadStage(true, null, page, waiting))
        assertEquals(StationLoadStage.CARD, stationLoadStage(false, null, page, waiting))
        assertNull(stationLoadStage(false, null, page, CainiaoCardPhase.READY))
        assertNull(stationLoadStage(false, null, page, CainiaoCardPhase.OFFICIAL))
        assertNull(stationLoadStage(false, null, "https://login.taobao.com/", waiting))
        assertNull(stationLoadStage(false, "加载失败", page, waiting))
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test fun stalledCardTimesOutWithoutLettingThePageTimerFireEarly() = runTest {
        var stage = StationLoadStage.PAGE
        val errors = mutableListOf<String>()
        launch { StationLoadStage.PAGE.failIfStillWaiting({ stage }) { errors += it } }
        advanceTimeBy(10_000)
        stage = StationLoadStage.CARD
        launch { StationLoadStage.CARD.failIfStillWaiting({ stage }) { errors += it } }
        advanceTimeBy(34_999)
        assertTrue(errors.isEmpty())
        advanceTimeBy(1)
        runCurrent()
        assertEquals(listOf("获取菜鸟驿站身份码超时，请稍后重试"), errors)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test fun cardDeadlineDoesNotCoverTheBarcodeOrLoginForm() = runTest {
        for (phase in listOf(CainiaoCardPhase.READY, CainiaoCardPhase.OFFICIAL)) {
            var card = CainiaoCardPhase.LOADING
            val timer = launch {
                StationLoadStage.CARD.failIfStillWaiting(
                    current = { stationLoadStage(false, null, StationWeb.CAINIAO.url, card) },
                    fail = { fail("Timed out while showing $phase") },
                )
            }
            advanceTimeBy(1_000)
            card = phase
            timer.join()
        }
    }

    @Test fun cainiaoCardScriptIsPresentationOnlyAndStrictlyScoped() {
        val dark = CainiaoCardScript.bootstrap(true)
        val light = CainiaoCardScript.bootstrap(false)
        assertTrue(dark.contains("https://page.cainiao.com"))
        assertTrue(dark.contains("/cn-app-web/identity-code/index.html"))
        assertTrue(dark.contains("getElementById('auth-code-id')"))
        assertTrue(dark.contains("正在获取菜鸟驿站身份码"))
        assertTrue(dark.contains("nishi-spinner"))
        assertTrue(dark.contains("#nishi-cainiao-card [hidden]{display:none!important}"))
        assertTrue(dark.contains("data-nishi-card','loading'"))
        assertTrue(dark.contains("data-nishi-card','ready'"))
        assertTrue(dark.endsWith("window.__nishiCainiaoCard(true);"))
        assertTrue(light.endsWith("window.__nishiCainiaoCard(false);"))
        for (forbidden in listOf("document.cookie", "localStorage", "sessionStorage", "fetch(", "XMLHttpRequest", "sendBeacon")) {
            assertFalse(forbidden, dark.contains(forbidden))
        }
        assertFalse(CainiaoCardScript.PHASE_PROBE.contains("cookie"))
        assertEquals(CainiaoCardPhase.READY, parseCainiaoCardPhase("\"ready\""))
        assertEquals(CainiaoCardPhase.OFFICIAL, parseCainiaoCardPhase("\"official\""))
        assertEquals(CainiaoCardPhase.LOADING, parseCainiaoCardPhase("\"loading\""))
        assertEquals(CainiaoCardPhase.LOADING, parseCainiaoCardPhase(null))
        assertEquals("正在获取菜鸟驿站身份码", IdentityEntry.CAINIAO.loadingMessage())
        assertEquals("正在获取拼多多身份码", IdentityEntry.PDD.loadingMessage())
    }
}
