package com.fengkao.timetable.data.pickup

import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import org.junit.Assert.*
import org.junit.Test

class PickupPrivacyTest {
    @Test fun restrictsLoginToPlatformOriginsAndHttps() {
        assertTrue(Platform.TAOBAO.acceptsLoginUrl("https://login.m.taobao.com/login.htm"))
        assertTrue(Platform.TAOBAO.acceptsLoginUrl("https://passport.taobao.com/iv/"))
        assertTrue(Platform.PDD.acceptsLoginUrl("https://mobile.yangkeduo.com/psnl_verification.html"))
        assertTrue(Platform.SF.acceptsLoginUrl("https://appassets.androidplatform.net/assets/sf_geetest.html"))
        for (invalid in listOf(
            "http://login.m.taobao.com/", "https://taobao.com.example.org/",
            "https://x@taobao.com/", "https://taobao.com:444/", "https://faketaobao.com/",
            "file:///android_asset/index.html", "data:text/plain,taobao.com", "intent://taobao.com",
        )) assertFalse(invalid, Platform.TAOBAO.acceptsLoginUrl(invalid))
        assertFalse(Platform.PDD.acceptsLoginUrl("https://example.org/?url=https://mobile.yangkeduo.com/"))
        assertFalse(Platform.SF.acceptsLoginUrl("https://appassets.androidplatform.net/assets/other.html"))
    }

    @Test fun neverQueriesAnIsolatedPhoneNumberOrTruncatedInput() {
        for (text in listOf(
            "13800138000", "+86 13800138000", "联系 13800138000 取件", "取件码 8-2-1234",
            "https://example.com/", "1234567890123456789012345", "请用验证码 123456 登录",
        )) assertEquals(text, "", WaybillNumbers.extract(text))
        assertEquals("SF123456789012", WaybillNumbers.extract("包裹sf123456789012已到站"))
        assertEquals("123456789012", WaybillNumbers.extract("订单 123456789099 运单号：123456789012"))
    }

    @Test fun avoidsMistakingOtherMessagesForParcels() {
        for (text in listOf(
            "验证码123456，取件码 1111", "凭码 13800138000", "取件码 https://example.com",
            "生日为 12-12-2001", "安全码 123456，取件码是123", "取件码 123456789",
        )) assertNull(text, SmsCodeExtractor.extract(text, 1))
        assertEquals("1009", SmsCodeExtractor.extract("请凭1009取件", 1)?.code)
        assertEquals("5-2-1008", SmsCodeExtractor.extract("快递已到凭5-2-1008到店取货", 1)?.code)
    }

    @Test fun distinguishesMaskedCodesAndNormalizesNotificationText() {
        assertNull(SmsCodeExtractor.extract("取件码 123***", 1))
        assertNull(SmsCodeExtractor.extract("取件码 ***123", 1))
        assertNull(SmsCodeExtractor.extract("取件码是SF12345678", 1))
        val message = requireNotNull(SmsCodeExtractor.extract("顺丰快递已到菜鸟驿站，取件码为【5－1－1008】", 1))
        assertEquals("5-1-1008", message.code)
        assertEquals("菜鸟驿站", message.station)
        val noWaybill = requireNotNull(SmsCodeExtractor.extract("您的包裹已到妈妈驿站，请凭 A-12-0345 取件", 1))
        assertNull(noWaybill.trackingNo)
        assertEquals("妈妈驿站", noWaybill.station)
        assertEquals("A-12-0345", noWaybill.code)
    }

    @Test fun keepsOnlyRecognizedFieldsAndDeduplicatesDefaultStation() {
        val sms = requireNotNull(SmsCodeExtractor.extract(
            "【菜鸟驿站】张三 13900001111，运单号SF123456789012，取件码 5-1-1088，其他私密文字", 1234,
        ))
        val notification = requireNotNull(SmsCodeExtractor.extractFromNotification(
            "com.cainiao.wireless", "快递到站", "取件码 5-1-1088", 1200,
        ))
        assertEquals(sms.id, notification.id)
        val rows = SmsCodeExtractor.retained(listOf(notification, sms), 2000)
        assertEquals(listOf(sms), rows)
        val saved = SmsCodeExtractor.serialize(rows)
        assertTrue(saved.contains("SF123456789012"))
        assertFalse(saved.contains("张三"))
        assertFalse(saved.contains("13900001111"))
        assertFalse(saved.contains("其他私密文字"))
    }

    @Test fun stationCleanupPreservesOldPickedAndDeletedRecordsAcrossUpgrades() {
        val now = 1_800_000_000_000L
        val fresh = requireNotNull(SmsCodeExtractor.extract("中通包裹已到妈妈驿站，请凭 A-12-0345 取件", now))
        val old = fresh.copy(id = fresh.id.replace("妈妈驿站", "包裹已到妈妈驿站"), station = "包裹已到妈妈驿站")
        assertEquals(fresh.id, SmsCodeExtractor.normalizedId(old.id))
        assertEquals(listOf(fresh), SmsCodeExtractor.retained(listOf(old, fresh), now))
        val oldDeleted = setOf("$now:${old.id.hashCode()}")
        assertTrue(SmsCodeExtractor.retained(listOf(fresh), now, oldDeleted).isEmpty())
        val deleted = setOf("$now:v2:${fresh.code.hashCode()}:${fresh.id.hashCode()}")
        assertTrue(SmsCodeExtractor.retained(listOf(fresh.copy(receivedAt = now - 500)), now, deleted).isEmpty())
        val next = requireNotNull(SmsCodeExtractor.extract("取件码 1-2-3456", now))
        assertEquals(listOf(next), SmsCodeExtractor.retained(listOf(next), now, deleted))
    }

    @Test fun onlyConfirmedPasteRestoresTheDeletedCodeAndKeepsOtherDeletions() {
        val now = 1_800_000_000_000L
        val a = requireNotNull(SmsCodeExtractor.extract("菜鸟驿站取件码 5-1-1088", now - 1000))
        val b = requireNotNull(SmsCodeExtractor.extract("取件码 5-1-1089", now - 2000))
        fun marker(item: SmsCodeExtractor.SmsPickup) =
            "${item.receivedAt}:v2:${item.code.hashCode()}:${item.id.hashCode()}"
        val deleted = setOf(marker(a), marker(b))
        val pasted = a.copy(receivedAt = now)
        assertTrue(SmsCodeExtractor.retained(listOf(a, b, pasted), now, deleted).isEmpty())
        val updated = SmsCodeExtractor.afterExplicitAdd(deleted, pasted)
        assertEquals(setOf(marker(b)), updated)
        assertEquals(listOf(pasted), SmsCodeExtractor.retained(listOf(a, b, pasted), now, updated))
    }

    @Test fun appliesRetentionLimitAndDeletionBeforeMerging() {
        val now = 1_800_000_000_000L
        val sample = requireNotNull(SmsCodeExtractor.extract("取件码 5-1-1088", now))
        val older = sample.copy(id = "old", receivedAt = now - 8 * 86_400_000L)
        val deleted = setOf("${sample.receivedAt}:${sample.id.hashCode()}")
        assertTrue(SmsCodeExtractor.retained(listOf(older, sample), now, deleted).isEmpty())
        val rows = (0..130).map { sample.copy(id = "$it", receivedAt = now - it) }
        assertEquals(rows.take(100), SmsCodeExtractor.retained(rows.reversed(), now))
    }

    @Test fun sanitizesPddErrorMessagesBeforeSurfacing() {
        assertEquals(
            "拼多多请求失败（错误码 40012）",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("手机号 13800138000 发码过频", "40012"),
        )
        assertEquals(
            "拼多多请求失败（错误码 40012）",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("138****1234", "40012"),
        )
        assertEquals(
            "拼多多请求失败（错误码 40012）",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("""{"uid":123456}""", "40012"),
        )
        assertEquals(
            "拼多多请求失败（错误码 40012）",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("见 https://example.com/help", "40012"),
        )
        assertEquals(
            "拼多多请求失败（错误码 40012）",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("账户 123456789 异常", "40012"),
        )
        assertEquals(
            "操作过于频繁，请稍后再试 (54001)",
            com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError("操作过于频繁，请稍后再试", "54001"),
        )
    }

    @Test fun encryptsMigratesAndDropsCorruptSmsStorage() {
        val raw = "id\u00025-1-1088\u0002顺丰速运\u0002菜鸟驿站\u0002no:\u00021000"
        val encoded = SmsCodeExtractor.encodeStoredItems(raw) { "ENC($it)" }
        assertTrue(encoded.startsWith(SmsCodeExtractor.ENC_PREFIX))
        assertEquals(raw to false, SmsCodeExtractor.decodeStoredItems(encoded) { it.removePrefix("ENC(").removeSuffix(")") })

        // Legacy plaintext triggers transparent rewrite.
        assertEquals(raw to true, SmsCodeExtractor.decodeStoredItems(raw) { error("should not decrypt plaintext") })

        // Corrupt ciphertext is discarded and rewritten cleanly.
        assertEquals(null to true, SmsCodeExtractor.decodeStoredItems("${SmsCodeExtractor.ENC_PREFIX}bad") { error("boom") })

        // Broken Keystore during encode degrades without crashing.
        assertEquals(raw, SmsCodeExtractor.encodeStoredItems(raw) { error("no key") })
    }
}
