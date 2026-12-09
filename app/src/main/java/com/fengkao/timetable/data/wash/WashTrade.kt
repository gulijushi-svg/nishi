package com.fengkao.timetable.data.wash

import com.google.gson.JsonElement
import com.google.gson.JsonParser
import java.math.BigDecimal

/**
 * 吹风机、烘干机的一个时长档。价格是这一档的成交标价，不是单价乘分钟。
 */
data class WashTimeTier(
    val minutes: Int,
    val price: String,
    val enabled: Boolean,
)

/** 品类码。扫码和详情有时给 `"03"`，有时给数字 `3`。 */
fun normalizeWashCategory(code: String?): String {
    val raw = code?.trim().orEmpty()
    if (raw.isEmpty()) return ""
    val number = raw.toIntOrNull() ?: return raw
    return number.toString().padStart(2, '0')
}

fun washCategoryKind(code: String?): String = when (normalizeWashCategory(code)) {
    "00" -> "洗衣机"
    "01" -> "洗鞋机"
    "02" -> "烘干机"
    "03" -> "吹风机"
    else -> "设备"
}

/** 02 烘干机、03 吹风机按分钟卖。其余按次卖。 */
fun isTimedWashCategory(code: String?): Boolean {
    val category = normalizeWashCategory(code)
    return category == "02" || category == "03"
}

fun washDeviceIsTimed(categoryCode: String?, skus: List<WashSku>): Boolean =
    isTimedWashCategory(categoryCode) || skus.any { it.timeTiers.isNotEmpty() }

fun parseWashTimeTiers(extAttr: JsonElement?): List<WashTimeTier> {
    val root = extAttrObject(extAttr) ?: return emptyList()
    val rows = root.get("perPrice")?.takeIf { it.isJsonArray }?.asJsonArray ?: return emptyList()
    return rows.mapNotNull { element ->
        val row = element.takeIf { it.isJsonObject }?.asJsonObject ?: return@mapNotNull null
        val minutes = row.flexInt("time") ?: return@mapNotNull null
        if (minutes <= 0) return@mapNotNull null
        val price = row.flexText("price") ?: return@mapNotNull null
        WashTimeTier(minutes = minutes, price = price, enabled = row.flexEnabled("status"))
    }.sortedByDescending { it.minutes }
}

/**
 * 库存字段缺省时 Gson 会落到 0。官方客户端把缺省当成可售，只有明确不是 1 的库存才不可用。
 * 因此 0 与 1 都视为可售，避免把没带 stockState 的出风口全部藏掉。
 */
fun washPortAvailable(stockState: Int, scanAvailable: JsonElement?): Boolean {
    if (stockState != 0 && stockState != 1) return false
    val scan = scanAvailable ?: return true
    if (scan.isJsonNull) return true
    if (!scan.isJsonPrimitive) return true
    val primitive = scan.asJsonPrimitive
    return when {
        primitive.isBoolean -> primitive.asBoolean
        primitive.isString -> {
            val normalized = primitive.asString.trim().lowercase()
            normalized != "0" && normalized != "false" && normalized != "no"
        }
        primitive.isNumber -> primitive.asInt != 0
        else -> true
    }
}

fun washMoney(raw: String?): String {
    val text = raw?.trim().orEmpty()
    if (text.isEmpty()) return "--"
    val amount = text.toBigDecimalOrNull() ?: return text
    return amount.stripTrailingZeros().toPlainString()
}

/** 按时长下单：amount 和 num 都写分钟数。按次的洗衣仍是 1。 */
fun washPrimaryTradeItem(goodsId: String, skuId: String, quantity: String): Map<String, String> = linkedMapOf(
    "goodsId" to goodsId,
    "skuId" to skuId,
    "amount" to quantity,
    "num" to quantity,
    "soldType" to "1",
)

fun enabledWashTier(sku: WashSku, minutes: Int): WashTimeTier? =
    sku.timeTiers.firstOrNull { it.minutes == minutes && it.enabled }

fun washPaidMessage(categoryCode: String?, portName: String?, minutes: Int?): String {
    if (minutes == null) return "支付成功，请按洗衣机面板提示开始洗衣"
    val kind = washCategoryKind(categoryCode).let { if (it == "设备") "设备" else it }
    val port = portName?.trim()?.takeIf { it.isNotEmpty() }?.let { "，请使用$it" }.orEmpty()
    return "支付成功。${kind}会在到账后自动启动$port，约 $minutes 分钟"
}

private fun extAttrObject(extAttr: JsonElement?): com.google.gson.JsonObject? {
    if (extAttr == null || extAttr.isJsonNull) return null
    if (extAttr.isJsonObject) return extAttr.asJsonObject
    if (!extAttr.isJsonPrimitive || !extAttr.asJsonPrimitive.isString) return null
    val raw = extAttr.asString.trim()
    if (raw.isEmpty()) return null
    return runCatching { JsonParser.parseString(raw) }
        .getOrNull()
        ?.takeIf { it.isJsonObject }
        ?.asJsonObject
}

private fun com.google.gson.JsonObject.flexInt(name: String): Int? {
    val value = get(name) ?: return null
    if (value.isJsonNull || !value.isJsonPrimitive) return null
    val primitive = value.asJsonPrimitive
    return when {
        primitive.isNumber -> primitive.asInt
        primitive.isString -> primitive.asString.trim().toBigDecimalOrNull()?.toInt()
        else -> null
    }
}

private fun com.google.gson.JsonObject.flexText(name: String): String? {
    val value = get(name) ?: return null
    if (value.isJsonNull || !value.isJsonPrimitive) return null
    val primitive = value.asJsonPrimitive
    val text = when {
        primitive.isString -> primitive.asString.trim()
        primitive.isNumber -> primitive.asString
        else -> return null
    }
    return text.takeIf { it.isNotEmpty() }
}

private fun com.google.gson.JsonObject.flexEnabled(name: String): Boolean {
    val value = get(name) ?: return true
    if (value.isJsonNull || !value.isJsonPrimitive) return true
    val primitive = value.asJsonPrimitive
    return when {
        primitive.isBoolean -> primitive.asBoolean
        primitive.isNumber -> primitive.asInt != 0
        primitive.isString -> !primitive.asString.equals("false", ignoreCase = true)
        else -> true
    }
}

private fun String.toBigDecimalOrNull(): BigDecimal? = runCatching { BigDecimal(this) }.getOrNull()
