package com.fengkao.timetable.data.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec
import java.util.Base64

class PocketFeaturesTest {
    @Test fun h5PagesLeaveOutCampusLife() {
        val pages = pocketH5Pages()
        assertEquals(listOf("学分认定", "活动案例", "青年资讯", "问卷调查"), pages.map { it.name })
        assertTrue(pages.none { PocketIdentity.isCampusLife(it.name, it.code) })
        assertTrue(pages.all { it.url.startsWith("https://") })
    }

    @Test fun classWebKeepsTheHashAndAddsTheSession() {
        val url = classWebUrl("https://class.pocketuni.net/#/tribe", "tok en", "2040")
        assertTrue(url.startsWith("https://class.pocketuni.net/?token="))
        assertTrue(url.endsWith("#/tribe"))
        assertTrue(url.contains("sid=2040"))
        assertEquals("https://mobile.pocketuni.net/applyNew/#/", classWebUrl("https://mobile.pocketuni.net/applyNew/#/", "", "1"))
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

        val named = parsePocketQr("xyhui://user/9/1/%E6%9D%8E%E5%9B%9B")
        assertEquals("李四", named.name)
        val activity = parsePocketQr("xyhui://activity/42/99")
        assertEquals(42L, activity.activityId)
        assertEquals("url", parsePocketQr("https://mobile.pocketuni.net/a").kind)
        assertFalse(qrFresh(1_700_000_000L, 1_700_000_040L, 30))
        assertTrue(qrFresh(1_700_000_000L, 1_700_000_010L, 30))
    }

    @Test fun lumaRotatesNinetyDegrees() {
        val source = byteArrayOf(1, 2, 3, 4)
        val (out, width, height) = rotateLuma(source, 2, 2, 90)
        assertEquals(2, width)
        assertEquals(2, height)
        assertEquals(3.toByte(), out[0])
        assertEquals(1.toByte(), out[1])
        assertEquals(4.toByte(), out[2])
        assertEquals(2.toByte(), out[3])
    }

    @Test fun dayFilterUsesTheStartDate() {
        val items = listOf(
            PocketActivity(1, "甲", "", "2026-03-02 09:00:00", "", "", "", "", "", ""),
            PocketActivity(2, "乙", "", "2026-03-03 09:00:00", "", "", "", "", "", ""),
        )
        assertEquals(listOf(1L), activitiesOnDay(items, LocalDate.of(2026, 3, 2)).map { it.id })
    }
}
