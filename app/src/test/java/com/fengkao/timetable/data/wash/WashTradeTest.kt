package com.fengkao.timetable.data.wash

import com.google.gson.Gson
import com.google.gson.JsonPrimitive
import com.google.gson.reflect.TypeToken
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WashTradeTest {
    @Test fun hairDryerSkuExposesTimeTiersInsteadOfTheUnitPrice() {
        val skus: List<WashSku> = Gson().fromJson(
            """
            [
              {
                "skuId": 11,
                "name": "左边1号",
                "price": "0.20",
                "stockState": 1,
                "scanAvailable": true,
                "extAttr": "{\"perPrice\":[{\"time\":5,\"price\":\"1.00\",\"status\":true},{\"time\":15,\"price\":\"3\",\"status\":true},{\"time\":10,\"price\":\"2.00\",\"status\":true},{\"time\":20,\"price\":\"4\",\"status\":false}]}"
              },
              {
                "skuId": 12,
                "name": "右边2号",
                "price": 0.2,
                "scanAvailable": false,
                "extAttr": {"perPrice":[{"time":5,"price":"1","status":true}]}
              }
            ]
            """.trimIndent(),
            object : TypeToken<List<WashSku>>() {}.type,
        )

        val left = skus[0]
        val enabled = left.timeTiers.filter { it.enabled }
        assertEquals(listOf(15, 10, 5), enabled.map { it.minutes })
        assertEquals("3", enabled.first().price)
        assertFalse(left.timeTiers.any { it.minutes == 20 && it.enabled })
        assertTrue(left.portAvailable)
        assertFalse(skus[1].portAvailable)
        assertEquals(5, skus[1].timeTiers.first().minutes)
        assertEquals("15", washPrimaryTradeItem("99", "11", "15")["amount"])
        assertEquals("15", washPrimaryTradeItem("99", "11", "15")["num"])
        assertEquals("1", washPrimaryTradeItem("99", "11", "15")["soldType"])
        assertEquals(
            "支付成功。吹风机会在到账后自动启动，请使用左边1号，约 15 分钟",
            washPaidMessage("03", "左边1号", 15),
        )
        assertTrue(washDeviceIsTimed("3", skus))
        assertEquals("吹风机", washCategoryKind("3"))
        assertEquals("3", washMoney("3.00"))
    }

    @Test fun washerSkuWithoutExtAttrStillDecodes() {
        val skus: List<WashSku> = Gson().fromJson(
            """[{"name":"快洗","price":"2.0","feature":"35分钟"}]""",
            object : TypeToken<List<WashSku>>() {}.type,
        )
        assertEquals("快洗", skus[0].name)
        assertTrue(skus[0].timeTiers.isEmpty())
        assertTrue(skus[0].portAvailable)
        assertFalse(washDeviceIsTimed(null, skus))
    }

    @Test fun scanAvailableRejectsFalseStringEncodings() {
        assertFalse(washPortAvailable(1, JsonPrimitive("0")))
        assertFalse(washPortAvailable(1, JsonPrimitive("false")))
        assertFalse(washPortAvailable(1, JsonPrimitive("no")))
        assertTrue(washPortAvailable(1, JsonPrimitive("1")))
        assertTrue(washPortAvailable(1, JsonPrimitive("yes")))
        assertTrue(washPortAvailable(0, null))
    }

    @Test fun washerOrderStaysOnePiece() {
        val item = washPrimaryTradeItem("8", "2", "1")
        assertEquals("1", item["amount"])
        assertEquals("1", item["num"])
        assertEquals(
            "支付成功，请按洗衣机面板提示开始洗衣",
            washPaidMessage("00", "标准洗", null),
        )
        assertFalse(isTimedWashCategory("00"))
    }
}
