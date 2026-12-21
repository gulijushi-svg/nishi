package com.fengkao.timetable.data.pickup

import com.fengkao.timetable.data.pickup.model.ExpressStatus
import com.fengkao.timetable.data.pickup.model.PickupCode
import com.fengkao.timetable.data.pickup.model.PickupCodes
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.pdd.pddIdentity
import com.fengkao.timetable.data.pickup.platform.pdd.pddPickup
import com.fengkao.timetable.data.pickup.platform.sf.sfPickup
import com.fengkao.timetable.data.pickup.platform.taobao.TaobaoAdapter
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PickupLookupTest {
    private val no = "YT123456789012"
    private fun obj(raw: String) = Json.parseToJsonElement(raw).jsonObject
    private fun response(items: String) = obj(
        """{"data":{"data":{"pkgResultResps":[{"stationName":"测试驿站","certainPickupWaybillList":[$items]}]}}}""",
    )

    @Test fun taobaoNeverUsesTheFirstAnonymousOrUnrelatedResult() {
        val adapter = TaobaoAdapter()
        val unrelated = """
            {"pickupCode":"1111"},
            {"waybillNo":"YT1234****9012","pickupCode":"2222"},
            {"waybillNo":"YT123456789013","pickupCode":"3333"}
        """
        assertNull(adapter.matchSearch(response(unrelated), no))
        val matching = """{"waybillNo":"yt123456789012","status":"3","stationType":"YZ","pickupCode":"A-12-0304"}"""
        val (item, type) = requireNotNull(adapter.matchSearch(response("$unrelated,$matching"), no))
        assertEquals("YZ", type)
        assertEquals("测试驿站", item.station)
        assertEquals(PickupCode(no, Platform.TAOBAO, "A-12-0304"), adapter.codeFor(item, no))
        assertNull(adapter.codeFor(item, "YT123456789013"))
    }

    @Test fun taobaoClosedStatusWinsEvenIfAnotherStationStillListsTheCode() {
        val adapter = TaobaoAdapter()
        for (state in listOf("\"status\":\"4\"", "\"pickedWaybill\":true", "\"signTime\":1234")) {
            val a = """{"waybillNo":"$no","status":"3","pickupCode":"A-12-0304"}"""
            val b = """{"waybillNo":"$no",$state,"pickupCode":"A-12-0304"}"""
            for (items in listOf("$a,$b", "$b,$a")) {
                val item = requireNotNull(adapter.matchSearch(response(items), no)).first
                assertEquals(ExpressStatus.PICKED, item.status)
                assertNull(item.pickupCode)
                assertNull(adapter.codeFor(item, no))
            }
        }
    }

    @Test fun taobaoMaskedCodeKeepsTheStationButNeverReturnsAShelfNumber() {
        val adapter = TaobaoAdapter()
        val data = response("""{"waybillNo":"$no","status":"3","stationType":"other","pickupCode":"1-**-1234"}""")
        val (item, type) = requireNotNull(adapter.matchSearch(data, no))
        assertEquals(ExpressStatus.WAIT_PICKUP, item.status)
        assertNull(type)
        assertNull(item.pickupCode)
        assertNull(adapter.codeFor(item, no))
    }

    @Test fun pddExpiryUsesMillisecondsAndNeverRevivesExpiredOrMaskedIdentities() {
        val now = 1_850_000_000_000L
        fun parse(expiry: String, code: String = "DD-SAMPLE-01") = pddIdentity(
            obj("""{"identification_code":"$code","expire_mills":$expiry}"""), now,
        )
        val code = parse("603000")
        assertEquals(now + 603_000, code.expireAt)
        assertEquals(code, parse("\"603000\""))
        assertEquals(code, parse((now + 603_000).toString()))
        for (expiry in listOf("0", "-1", "1", "null", "\"wrong\"", (now - 1).toString(), Long.MAX_VALUE.toString())) {
            assertTrue(runCatching { parse(expiry) }.isFailure)
        }
        assertTrue(runCatching { parse("603000", "DD-****-01") }.isFailure)
        assertTrue(runCatching { pddIdentity(null, now) }.isFailure)
    }

    @Test fun pddCombinesExplicitPickupFieldsAndIgnoresBusinessAndMaskedValues() {
        assertEquals(ExpressStatus.WAIT_PICKUP to "A-05-0432",
            pddPickup(obj("""{"status_type":400,"pick_code":"取件码：A-05-0432"}""")))
        assertEquals(ExpressStatus.WAIT_PICKUP to "4-12-0801",
            pddPickup(obj("""{"pick_code":"***","track_desc":"已放入驿站，取货码 4-12-0801"}""")))
        assertNull(pddPickup(obj("""{"track_desc":"取件码 123***","verify_code":"663344"}""")).second)
        assertNull(pddPickup(obj("""{"tracking_number":"$no","pickup_code":"$no"}""")).second)
    }

    @Test fun pddPickedAndExpiredOrdersNeverExposeHistoricCodes() {
        assertEquals(ExpressStatus.PICKED to null, pddPickup(obj("""{"status_type":"500","pick_code":"1111"}""")))
        assertEquals(ExpressStatus.PICKED to null, pddPickup(obj("""{"track_desc":"已取件，取件码 1111"}""")))
        assertEquals(ExpressStatus.TIMEOUT to null, pddPickup(obj("""{"status_type_desc":"已过期","pick_code":"1111"}""")))
        assertEquals(ExpressStatus.IN_TRANSIT to null, pddPickup(obj("""{"status_type":200,"status_type_desc":"待签收"}""")))
    }

    @Test fun sfOnlyAcceptsAnExplicitPickupCodeAndRejectsAlreadyCollectedParcels() {
        val sfNo = "SF123456789012"
        assertNull(sfPickup(obj("""{"code":"200"}"""), sfNo))
        assertNull(sfPickup(obj("""{"billCode":"SF123456789013","pickupCode":"4112"}"""), sfNo))
        assertNull(sfPickup(obj("""{"state":"already_out_warehouse","pickupCode":"4112"}"""), sfNo))
        assertNull(sfPickup(obj("""{"outTime":100,"state":"wait_out_warehouse","pickupCode":"4112"}"""), sfNo))
        assertEquals("0412", sfPickup(obj("""{"outTime":0,"pickupCode":"0412"}"""), sfNo)?.code)
    }

    @Test fun lookupResultIsBoundToThePlatformAndFullWaybill() {
        val code = PickupCode(no, Platform.PDD, "0123")
        assertEquals(code, PickupCodes.match(code, no, Platform.PDD))
        assertNull(PickupCodes.match(code, no, Platform.TAOBAO))
        for (bad in listOf("12-xx-3344", "***", "123＊456", "12--33", "123-", "13800138000", no))
            assertNull(PickupCodes.match(code.copy(code = bad), no, Platform.PDD))
        for (input in listOf("$no***", "单号 $no＊", "****123456789012", "YT12345678****9012"))
            assertEquals(input, "", WaybillNumbers.extract(input))
    }

    @Test fun suppressesDatesAndRedactedFragmentsInNotificationsButKeepsLabeledCodes() {
        for (raw in listOf("快递将在12-12-2026送达", "菜鸟驿站 4-56-789＊", "中通包裹 *4-56-789", "取件码 4-xx-789"))
            assertNull(raw, SmsCodeExtractor.extract(raw, 1))
        assertEquals("12-12-2026", SmsCodeExtractor.extract("取件码 12-12-2026", 1)?.code)
        assertEquals("442-2-809", SmsCodeExtractor.extract("妈妈驿站 12-12-2026，凭442-2-809到店领取", 1)?.code)
        assertEquals("A1-3-0543", SmsCodeExtractor.extract("菜鸟驿站 A1-3-0543", 1)?.code)
    }
}
