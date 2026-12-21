package com.fengkao.timetable.data.pickup

import com.fengkao.timetable.data.pickup.model.WaybillNumbers
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import com.fengkao.timetable.data.pickup.sms.SmsCodeExtractor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PickupParseTest {
    @Test fun sfIdentityCodeUsesCampusEpochAndStaticSegment() {
        assertEquals("150610521ACS2853414300", SfAdapter.build(1_640_010_000L + 150_610_521L, "2853414300"))
    }

    @Test fun extractsPrefixedWaybillFromCopiedMessage() {
        val raw = "您的顺丰包裹已到达，运单号 SF1234567890123，请及时取件。"
        assertEquals("SF1234567890123", WaybillNumbers.extract(raw))
        assertTrue(WaybillNumbers.isSf("SF1234567890123"))
    }

    @Test fun skipsPhoneNumberWhenLookingForWaybill() {
        val raw = "收件人 13800138000 单号 YT1234567890123"
        assertEquals("YT1234567890123", WaybillNumbers.extract(raw))
    }

    @Test fun extractsGuidedPickupCodeAndStation() {
        val body = "【菜鸟驿站】您的圆通包裹已到菜鸟驿站，取件码 5-2-1088，请凭码取件。"
        val parsed = SmsCodeExtractor.extract(body, 1_700_000_000_000)
        assertEquals("5-2-1088", parsed?.code)
        assertEquals("圆通速递", parsed?.carrier)
        assertEquals("菜鸟驿站", parsed?.station)
    }

    @Test fun ignoresVerificationSms() {
        assertNull(SmsCodeExtractor.extract("您的验证码是 382911，请勿泄露。", 1L))
    }

    @Test fun notificationFillsCainiaoStationWhenSmsPatternHasNoPlace() {
        val parsed = SmsCodeExtractor.extractFromNotification(
            packageName = "com.cainiao.wireless",
            title = "包裹到站",
            text = "取件码 A12-3456",
            whenMs = 1_700_000_000_000,
        )
        assertEquals("A12-3456", parsed?.code)
        assertEquals("菜鸟驿站", parsed?.station)
    }
}
