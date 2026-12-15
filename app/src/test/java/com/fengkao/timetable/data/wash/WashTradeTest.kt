package com.fengkao.timetable.data.wash

import com.google.gson.Gson
import com.google.gson.JsonPrimitive
import com.google.gson.reflect.TypeToken
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WashTradeTest {
    @Test fun deviceIdsAndQrTokensUseDifferentPaths() {
        assertEquals(WashDeviceInput.Device(127), parseWashDeviceInput(" 127 ", manual = true))
        assertEquals(WashDeviceInput.Scan("127"), parseWashDeviceInput("127", manual = false))
        assertEquals(WashDeviceInput.Scan("127"), parseWashDeviceInput("NQT=127", manual = true))
        assertEquals(WashDeviceInput.Scan("foo+bar+/="),
            parseWashDeviceInput("https://example.test/?id=7&nqt=foo+bar%2B%2F%3D#data", manual = true))
        assertEquals(WashDeviceInput.Scan("abc/xy="), parseWashDeviceInput("abc/xy=", manual = false))
        for (input in listOf("", "0", "99999999999999999", "x y", "https://example.test/",
            "https://example.test/?nqt=", "?nqt=a&NQT=b", "NQT=a%0Ab", "NQT=x%ZZ")) {
            assertEquals(null, parseWashDeviceInput(input, manual = true))
        }
    }

    @Test fun campusClockDoesNotDependOnDeviceTimeZone() {
        for (text in listOf("2025-01-01 08:00", "2025-01-01T08:00:00", "2025-01-01 08:00:00")) {
            assertEquals(1735689600000L, washCampusTimeMillis(text))
        }
        assertEquals(null, washCampusTimeMillis("2025-02-30 10:00:00"))
    }

    @Test fun addonsStayOutOfUnsupportedModes() {
        assertFalse(WashSku(name = "桶自洁").supportsWashAddons())
        assertFalse(WashSku(name = "单脱水").supportsWashAddons())
        assertTrue(WashSku(name = "标准洗").supportsWashAddons())
    }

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

    @Test fun scanAvailableAndStockStateDistinguishOccupiedPorts() {
        assertFalse(washPortAvailable(1, JsonPrimitive("0")))
        assertFalse(washPortAvailable(1, JsonPrimitive("false")))
        assertFalse(washPortAvailable(1, JsonPrimitive("no")))
        assertTrue(washPortAvailable(1, JsonPrimitive("1")))
        assertTrue(washPortAvailable(1, JsonPrimitive("yes")))
        assertTrue(washPortAvailable(null, null))
        assertFalse(washPortAvailable(0, null))
        assertFalse(washPortAvailable(2, null))
        assertFalse(
            washPortAvailable(
                1,
                null,
                JsonPrimitive("""{"perPrice":[{"time":5,"price":"1","status":"0"}],"scanAvailable":false}"""),
            ),
        )
        assertFalse(
            washPortAvailable(
                null,
                null,
                JsonPrimitive("""{"scanAvailable":"0"}"""),
            ),
        )
        assertTrue(
            washPortAvailable(
                1,
                JsonPrimitive(true),
                JsonPrimitive("""{"scanAvailable":false}"""),
            ),
        )
    }

    @Test fun hairDryerExtAttrAvailabilityAndSummaryReflectPartialOccupancy() {
        val skus: List<WashSku> = Gson().fromJson(
            """
            [
              {
                "skuId": 21,
                "name": "左边1号",
                "price": "0.20",
                "stockState": 0,
                "extAttr": "{\"perPrice\":[{\"time\":5,\"price\":\"1\",\"status\":\"0\"},{\"time\":10,\"price\":\"2\",\"status\":\"no\"},{\"time\":15,\"price\":\"3\",\"status\":\"1\"}]}"
              },
              {
                "skuId": 22,
                "name": "右边2号",
                "price": "0.20",
                "stockState": 1,
                "extAttr": "{\"perPrice\":[{\"time\":5,\"price\":\"1\",\"status\":true}],\"scanAvailable\":\"false\"}"
              },
              {
                "skuId": 23,
                "name": "中间3号",
                "price": "0.20",
                "extAttr": "{\"perPrice\":[{\"time\":5,\"price\":\"1\",\"status\":true}]}"
              }
            ]
            """.trimIndent(),
            object : TypeToken<List<WashSku>>() {}.type,
        )
        assertFalse(skus[0].portAvailable)
        assertEquals(listOf(15), skus[0].timeTiers.filter { it.enabled }.map { it.minutes })
        assertFalse(skus[1].portAvailable)
        assertTrue(skus[2].portAvailable)
        assertEquals("1/3 空闲", washPortSummary(skus))
        assertEquals("全部使用中", washPortSummary(skus.take(2)))
        assertEquals("1/1 空闲", washPortSummary(listOf(skus[2])))
        assertEquals("", washPortSummary(emptyList()))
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
