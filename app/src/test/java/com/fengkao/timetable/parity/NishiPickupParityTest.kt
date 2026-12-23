package com.fengkao.timetable.parity

import com.fengkao.timetable.data.pickup.model.CodeType as NativeCodeType
import com.fengkao.timetable.data.pickup.model.ExpressStatus as NativeStatus
import com.fengkao.timetable.data.pickup.model.IdentityCode as NativeIdentityCode
import com.fengkao.timetable.data.pickup.model.PickupCode as NativePickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes as NativePickupCodes
import com.fengkao.timetable.data.pickup.model.Platform as NativePlatform
import com.fengkao.timetable.data.pickup.model.WaybillNumbers as NativeWaybill
import com.fengkao.timetable.data.pickup.platform.api.acceptsLoginUrl as nativeAcceptsLoginUrl
import com.fengkao.timetable.data.pickup.platform.pdd.pddIdentity as nativePddIdentity
import com.fengkao.timetable.data.pickup.platform.pdd.pddPickup as nativePddPickup
import com.fengkao.timetable.data.pickup.platform.pdd.sanitizePddError as nativeSanitizePddError
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter as NativeSfAdapter
import com.fengkao.timetable.data.pickup.platform.sf.sfPickup as nativeSfPickup
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter as NativeTaobaoAdapter
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor as NativeSms
import com.fengkao.timetable.generated.pickup.CodeType as GenCodeType
import com.fengkao.timetable.generated.pickup.ExpressStatus as GenStatus
import com.fengkao.timetable.generated.pickup.IdentityCode as GenIdentityCode
import com.fengkao.timetable.generated.pickup.PickupCode as GenPickupCode
import com.fengkao.timetable.generated.pickup.Platform as GenPlatform
import com.fengkao.timetable.generated.pickup.SmsPickup as GenSmsPickup
import com.fengkao.timetable.generated.pickup.acceptsLoginUrl as genAcceptsLoginUrl
import com.fengkao.timetable.generated.pickup.buildSfIdentityCode as genBuildSfIdentityCode
import com.fengkao.timetable.generated.pickup.containsVerificationCode as genContainsVerificationCode
import com.fengkao.timetable.generated.pickup.extractPickupMessage as genExtractPickupMessage
import com.fengkao.timetable.generated.pickup.extractPickupNotification as genExtractPickupNotification
import com.fengkao.timetable.generated.pickup.extractWaybill as genExtractWaybill
import com.fengkao.timetable.generated.pickup.extractWaybillFromMessage as genExtractWaybillFromMessage
import com.fengkao.timetable.generated.pickup.isCompleteWaybill as genIsCompleteWaybill
import com.fengkao.timetable.generated.pickup.isSfWaybill as genIsSfWaybill
import com.fengkao.timetable.generated.pickup.matchPickupCode as genMatchPickupCode
import com.fengkao.timetable.generated.pickup.matchTaobaoSearch as genMatchTaobaoSearch
import com.fengkao.timetable.generated.pickup.normalizePlatform as genNormalizePlatform
import com.fengkao.timetable.generated.pickup.normalizeStationName as genNormalizeStationName
import com.fengkao.timetable.generated.pickup.parsePddIdentity as genParsePddIdentity
import com.fengkao.timetable.generated.pickup.parsePddPickup as genParsePddPickup
import com.fengkao.timetable.generated.pickup.parseSfPickup as genParseSfPickup
import com.fengkao.timetable.generated.pickup.platformLabel as genPlatformLabel
import com.fengkao.timetable.generated.pickup.sanitizePddError as genSanitizePddError
import com.fengkao.timetable.generated.pickup.usablePickupCode as genUsablePickupCode
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NishiPickupParityTest {
    private fun GenPlatform.toNative(): NativePlatform = when (this) {
        GenPlatform.Pdd -> NativePlatform.PDD
        GenPlatform.Taobao -> NativePlatform.TAOBAO
        GenPlatform.Sf -> NativePlatform.SF
    }

    private fun NativePlatform.toGen(): GenPlatform = when (this) {
        NativePlatform.PDD -> GenPlatform.Pdd
        NativePlatform.TAOBAO -> GenPlatform.Taobao
        NativePlatform.SF -> GenPlatform.Sf
    }

    private fun GenCodeType.toNative(): NativeCodeType = when (this) {
        GenCodeType.Qr -> NativeCodeType.QR
        GenCodeType.Barcode -> NativeCodeType.BARCODE
        GenCodeType.ImageUrl -> NativeCodeType.IMAGE_URL
    }

    private fun GenStatus.toNative(): NativeStatus = when (this) {
        GenStatus.WaitPickup -> NativeStatus.WAIT_PICKUP
        GenStatus.InTransit -> NativeStatus.IN_TRANSIT
        GenStatus.Picked -> NativeStatus.PICKED
        GenStatus.Timeout -> NativeStatus.TIMEOUT
        GenStatus.Unknown -> NativeStatus.UNKNOWN
    }

    private fun GenPickupCode.toNative(): NativePickupCode =
        NativePickupCode(expressId, platform.toNative(), code, qrContent)

    private fun GenIdentityCode.toNative(): NativeIdentityCode =
        NativeIdentityCode(platform.toNative(), type.toNative(), content, expireAt)

    private fun GenSmsPickup.toNative(): NativeSms.SmsPickup =
        NativeSms.SmsPickup(id, code, carrier, station, trackingNo, receivedAt)

    private fun obj(raw: String) = Json.parseToJsonElement(raw).jsonObject

    @Test
    fun `platform labels and normalization match`() {
        for (platform in NativePlatform.entries) {
            assertEquals(platform.label, genPlatformLabel(platform.toGen()))
            assertEquals(platform, genNormalizePlatform(platform.name)?.toNative())
            assertEquals(platform, genNormalizePlatform("  ${platform.name.lowercase()}  ")?.toNative())
        }
        assertNull(genNormalizePlatform(""))
        assertNull(genNormalizePlatform("cainiao"))
    }

    @Test
    fun `waybill validation and extraction match`() {
        val completeSamples = listOf(
            "", "12345", "123456", "YT123456789012", "yt123456789012", "SF1234567890123",
            "13800138000", "8613800138000", "ABC12345", "YT1234****9012", "1234567890123456789012345",
        )
        for (sample in completeSamples) {
            assertEquals(sample, NativeWaybill.isComplete(sample), genIsCompleteWaybill(sample))
            assertEquals(sample, NativeWaybill.isSf(sample), genIsSfWaybill(sample))
        }

        val extractSamples = listOf(
            "您的顺丰包裹已到达，运单号 SF1234567890123，请及时取件。",
            "收件人 13800138000 单号 YT1234567890123",
            "包裹sf123456789012已到站",
            "订单 123456789099 运单号：123456789012",
            "13800138000",
            "+86 13800138000",
            "联系 13800138000 取件",
            "取件码 8-2-1234",
            "https://example.com/",
            "1234567890123456789012345",
            "请用验证码 123456 登录",
            "YT123456789012***",
            "单号 YT123456789012＊",
            "****123456789012",
            "YT12345678****9012",
            "123456789012",
        )
        for (sample in extractSamples) {
            assertEquals(sample, NativeWaybill.extract(sample), genExtractWaybill(sample))
            assertEquals(sample, NativeWaybill.extractFromMessage(sample), genExtractWaybillFromMessage(sample))
        }
    }

    @Test
    fun `pickup code usability and matching match`() {
        val no = "YT123456789012"
        val codes = listOf(
            null, "", "12", "0123", "A-12-0304", "12345678", "123456789",
            "12-xx-3344", "12-XX-3344", "***", "123＊456", "12--33", "123-", "13800138000", "ABC", no,
        )
        for (code in codes) {
            assertEquals(code.toString(), NativePickupCodes.usable(code), genUsablePickupCode(code))
            if (code != null) {
                for (platform in NativePlatform.entries) {
                    val nativeRes = NativePickupCodes.match(NativePickupCode(no, NativePlatform.PDD, code), no, platform)
                    val genRes = genMatchPickupCode(GenPickupCode(no, GenPlatform.Pdd, code), no, platform.toGen())?.toNative()
                    assertEquals("$platform:$code", nativeRes, genRes)
                }
            }
        }
        assertNull(genMatchPickupCode(null, no, GenPlatform.Pdd))
    }

    @Test
    fun `sms and notification extraction match`() {
        val messages = listOf(
            "【菜鸟驿站】您的圆通包裹已到菜鸟驿站，取件码 5-2-1088，请凭码取件。",
            "您的验证码是 382911，请勿泄露。",
            "Your OTP is 123456",
            "验证码123456，取件码 1111",
            "凭码 13800138000",
            "取件码 https://example.com",
            "生日为 12-12-2001",
            "安全码 123456，取件码是123",
            "取件码 123456789",
            "请凭1009取件",
            "快递已到凭5-2-1008到店取货",
            "取件码 123***",
            "取件码 ***123",
            "取件码是SF12345678",
            "顺丰快递已到菜鸟驿站，取件码为【5－1－1008】",
            "您的包裹已到妈妈驿站，请凭 A-12-0345 取件",
            "【菜鸟驿站】张三 13900001111，运单号SF123456789012，取件码 5-1-1088，其他私密文字",
            "快递将在12-12-2026送达",
            "菜鸟驿站 4-56-789＊",
            "中通包裹 *4-56-789",
            "取件码 4-xx-789",
            "取件码 12-12-2026",
            "妈妈驿站 12-12-2026，凭442-2-809到店领取",
            "菜鸟驿站 A1-3-0543",
            "取件码 1234" + " ".repeat(500),
        )
        for (body in messages) {
            assertEquals(body, NativeSms.verification.containsMatchIn(body), genContainsVerificationCode(body))
            assertEquals(
                body,
                NativeSms.extract(body, 1_700_000_000_000L),
                genExtractPickupMessage(body, 1_700_000_000_000L)?.toNative(),
            )
        }

        val notifications = listOf(
            Triple("com.cainiao.wireless", "包裹到站", "取件码 A12-3456"),
            Triple("com.taobao.taobao", "菜鸟提醒", "取件码 5-1-1088"),
            Triple("com.xunmeng.pinduoduo", "到站提醒", "取件码 3-2-1009"),
            Triple("com.fcbox.hivebox", "", "取件码 582963"),
            Triple("com.example.other", "快递通知", "取件码 9-8-7654"),
            Triple("com.cainiao.wireless", "", ""),
        )
        for ((pkg, title, text) in notifications) {
            assertEquals(
                "$pkg:$title:$text",
                NativeSms.extractFromNotification(pkg, title, text, 1_700_000_000_000L),
                genExtractPickupNotification(pkg, title, text, 1_700_000_000_000L)?.toNative(),
            )
        }

        for (station in listOf("包裹已到妈妈驿站", "菜鸟驿站", "东门代收点", "丰巢智能柜东区")) {
            val expected = NativeSms.normalizedId("1-2-3|$station|0").split('|')[1]
            assertEquals(station, expected, genNormalizeStationName(station))
        }
    }

    @Test
    fun `sf identity formula and pickup parser match`() {
        assertEquals(
            NativeSfAdapter.build(1_640_010_000L + 150_610_521L, "2853414300"),
            genBuildSfIdentityCode(1_640_010_000L + 150_610_521L, "2853414300"),
        )
        val sfNo = "SF123456789012"
        val payloads = listOf(
            """{"code":"200"}""",
            """{"billCode":"SF123456789013","pickupCode":"4112"}""",
            """{"billCode":"SF123456789012","pickupCode":"4112"}""",
            """{"billCode":null,"pickupCode":"4112"}""",
            """{"state":"already_out_warehouse","pickupCode":"4112"}""",
            """{"outTime":100,"state":"wait_out_warehouse","pickupCode":"4112"}""",
            """{"outTime":0,"pickupCode":"0412"}""",
        )
        for (raw in payloads) {
            assertEquals(raw, nativeSfPickup(obj(raw), sfNo), genParseSfPickup(raw, sfNo)?.toNative())
        }
    }

    @Test
    fun `pdd error sanitizer, identity parser, and pickup parser match`() {
        val errors = listOf(
            "手机号 13800138000 发码过频" to "40012",
            "138****1234" to "40012",
            """{"uid":123456}""" to "40012",
            "见 https://example.com/help" to "40012",
            "账户 123456789 异常" to "40012",
            "操作过于频繁，请稍后再试" to "54001",
            null to "40001",
            "   " to "40002",
        )
        for ((msg, code) in errors) {
            assertEquals("$msg/$code", nativeSanitizePddError(msg, code), genSanitizePddError(msg, code))
        }

        val now = 1_850_000_000_000L
        val identityPayloads = listOf(
            """{"identification_code":"DD-SAMPLE-01","expire_mills":603000}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":"603000"}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":${now + 603_000}}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":0}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":-1}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":1}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":null}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":"wrong"}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":${now - 1}}""",
            """{"identification_code":"DD-SAMPLE-01","expire_mills":${Long.MAX_VALUE}}""",
            """{"identification_code":"DD-****-01","expire_mills":603000}""",
            """{"identification_code":12345678,"expire_mills":603000}""",
        )
        for (raw in identityPayloads) {
            val nativeRes = runCatching { nativePddIdentity(obj(raw), now) }.getOrNull()
            val genRes = genParsePddIdentity(raw, now)?.toNative()
            assertEquals(raw, nativeRes, genRes)
        }

        val no = "YT123456789012"
        val pickupPayloads = listOf(
            """{"status_type":400,"pick_code":"取件码：A-05-0432"}""",
            """{"pick_code":"***","track_desc":"已放入驿站，取货码 4-12-0801"}""",
            """{"track_desc":"取件码 123***","verify_code":"663344"}""",
            """{"tracking_number":"$no","pickup_code":"$no"}""",
            """{"status_type":"500","pick_code":"1111"}""",
            """{"track_desc":"已取件，取件码 1111"}""",
            """{"status_type_desc":"已过期","pick_code":"1111"}""",
            """{"status_type":200,"status_type_desc":"待签收"}""",
            """{"track_desc":"已到达[妈妈驿站]东门门店，取件码 9-1-2026"}""",
        )
        for (raw in pickupPayloads) {
            val (nativeStatus, nativeCode) = nativePddPickup(obj(raw))
            val parsed = requireNotNull(genParsePddPickup(raw))
            assertEquals(raw, nativeStatus, parsed.status.toNative())
            assertEquals(raw, nativeCode, parsed.code)
        }
    }

    @Test
    fun `taobao search matching matches`() {
        val adapter = NativeTaobaoAdapter()
        val no = "YT123456789012"
        fun wrap(items: String) =
            """{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[$items]}]}}}"""

        val cases = listOf(
            wrap("""{"pickupCode":"1111"},{"waybillNo":"YT1234****9012","pickupCode":"2222"},{"waybillNo":"YT123456789013","pickupCode":"3333"}"""),
            wrap("""{"pickupCode":"1111"},{"waybillNo":"yt123456789012","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}"""),
            wrap("""{"waybillNo":"$no","status":"3","pickupCode":"A-12-0304"},{"waybillNo":"$no","status":"4","pickupCode":"A-12-0304"}"""),
            wrap("""{"waybillNo":"$no","pickedWaybill":true,"pickupCode":"A-12-0304"},{"waybillNo":"$no","status":"3","pickupCode":"A-12-0304"}"""),
            wrap("""{"waybillNo":"$no","status":"3","pickupCode":"A-12-0304"},{"waybillNo":"$no","signTime":1234,"pickupCode":"A-12-0304"}"""),
            wrap("""{"waybillNo":"$no","status":"3","stationType":"other","pickupCode":"1-**-1234"}"""),
        )
        for (raw in cases) {
            val nativeMatch = adapter.matchSearch(obj(raw), no)
            val genMatch = genMatchTaobaoSearch(raw, no)
            if (nativeMatch == null) {
                assertNull(raw, genMatch)
            } else {
                val (item, stationType) = nativeMatch
                val actual = requireNotNull(genMatch)
                assertEquals(raw, item.station, actual.station)
                assertEquals(raw, stationType, actual.stationType)
                assertEquals(raw, item.pickupCode, actual.pickupCode)
                assertEquals(raw, item.status, actual.status.toNative())
            }
        }
    }

    @Test
    fun `login url verification matches`() {
        val urls = listOf(
            "https://login.m.taobao.com/login.htm",
            "https://passport.taobao.com/iv/",
            "https://taobao.com:443/",
            "https://mobile.yangkeduo.com/psnl_verification.html",
            "https://appassets.androidplatform.net/assets/sf_geetest.html",
            "https://appassets.androidplatform.net/assets/other.html",
            "http://login.m.taobao.com/",
            "https://taobao.com.example.org/",
            "https://x@taobao.com/",
            "https://taobao.com:444/",
            "https://faketaobao.com/",
            "file:///android_asset/index.html",
            "data:text/plain,taobao.com",
            "intent://taobao.com",
            "https://example.org/?url=https://mobile.yangkeduo.com/",
        )
        for (platform in NativePlatform.entries) {
            for (url in urls) {
                assertEquals(
                    "$platform:$url",
                    platform.nativeAcceptsLoginUrl(url),
                    genAcceptsLoginUrl(platform.toGen(), url),
                )
            }
        }
    }
}
