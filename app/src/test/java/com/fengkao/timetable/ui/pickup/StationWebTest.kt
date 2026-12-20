package com.fengkao.timetable.ui.pickup

import com.fengkao.timetable.data.pickup.model.StationRequirement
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
}
