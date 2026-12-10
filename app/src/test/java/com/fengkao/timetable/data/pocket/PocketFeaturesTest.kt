package com.fengkao.timetable.data.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

class PocketFeaturesTest {
    @Test fun h5PagesLeaveOutCampusLife() {
        val pages = pocketH5Pages()
        assertEquals(listOf("学分认定", "活动案例", "青年资讯", "问卷调查"), pages.map { it.name })
        assertTrue(pages.none { PocketIdentity.isCampusLife(it.name, it.code) })
        assertTrue(pages.all { PocketLinks.isTrustedWebUrl(it.url) })
    }

    @Test fun classWebKeepsTheHashAndRejectsSpoofedHosts() {
        val url = classWebUrl("https://class.pocketuni.net/#/tribe", "tok en", "2040")
        assertTrue(url.startsWith("https://class.pocketuni.net/?token="))
        assertTrue(url.endsWith("#/tribe"))
        assertTrue(url.contains("sid=2040"))
        assertEquals("https://mobile.pocketuni.net/applyNew/#/", classWebUrl("https://mobile.pocketuni.net/applyNew/#/", "", "1"))
        val spoofed = "https://evil.com/?q=class.pocketuni.net"
        assertEquals(spoofed, classWebUrl(spoofed, "secret-token", "2040"))
        val cleartext = "http://class.pocketuni.net/#/tribe"
        assertEquals(cleartext, classWebUrl(cleartext, "secret-token", "2040"))
    }

    @Test fun monthRangeCoversThatShanghaiMonth() {
        val (start, end) = monthEpochRange(2026, 3)
        assertEquals(LocalDate.of(2026, 3, 1), epochDay(start))
        assertEquals(LocalDate.of(2026, 3, 31), epochDay(end))
        val body = activityListBody(1, 100, "", start, end, 0)
        assertEquals(start, body.getLong("startTime"))
        assertEquals(end, body.getLong("endTime"))
        assertEquals(0, body.getInt("my"))
    }

    @Test fun desRoundTripAndQrKinds() {
        val cipher = Cipher.getInstance("DES/ECB/PKCS5Padding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(byteArrayOf(0x54, 0x46, 0x31, 0x32, 0x32, 0x20, 0x40, 0x23), "DES"))
        val encoded = Base64.getEncoder().encodeToString(cipher.doFinal("xyhui://user/8/1700000000/Li".toByteArray()))
        assertEquals("xyhui://user/8/1700000000/Li", pocketDesDecrypt(encoded))
        assertNull(pocketDesDecrypt("not-base64"))

        val user = parsePocketQr(encoded)
        assertEquals("user", user.kind)
        assertEquals("8", user.uid)
        assertEquals(1700000000L, user.timestamp)
        assertEquals("Li", user.name)
        assertFalse(user.opensActivity)

        val named = parsePocketQr("xyhui://user/9/1/%E6%9D%8E%E5%9B%9B")
        assertEquals("李四", named.name)
        val activity = parsePocketQr("xyhui://activity/42/99")
        assertEquals(42L, activity.activityId)
        assertTrue(activity.opensActivity)
        val event = parsePocketQr("xyhui://event/88/99")
        assertEquals(88L, event.activityId)
        assertTrue(event.opensActivity)
        assertEquals("url", parsePocketQr("https://mobile.pocketuni.net/a").kind)
        assertFalse(qrFresh(1_700_000_000L, 1_700_000_040L, 30))
        assertTrue(qrFresh(1_700_000_000L, 1_700_000_010L, 30))
    }

    @Test fun dayFilterAndMarkedDaysIgnoreCrossMonthActivities() {
        val items = listOf(
            PocketActivity(1, "甲", "", "2026-03-02 09:00:00", "", "", "", "", "", ""),
            PocketActivity(2, "乙", "", "2026-03-03 09:00:00", "", "", "", "", "", ""),
            PocketActivity(3, "跨月", "", "2026-02-28 23:00:00", "", "", "", "", "", ""),
        )
        assertEquals(listOf(1L), activitiesOnDay(items, LocalDate.of(2026, 3, 2)).map { it.id })
        assertEquals(setOf(2, 3), markedDaysInMonth(items, 2026, 3))
    }
}
