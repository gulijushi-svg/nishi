package com.fengkao.timetable.data.wash

import com.google.gson.JsonElement
import com.google.gson.JsonParser
import java.math.BigDecimal
import java.net.URLDecoder
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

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
 * 出风口是否可用：
 * - `stockState` 缺省（null）时按可售兼容，明确为 0 或其它非 1 值时视为占用/不可用；
 * - `scanAvailable` 优先读顶层字段，缺失时回退读 `extAttr` 内嵌的 `scanAvailable`。
 */
fun washPortAvailable(
    stockState: Int?,
    scanAvailable: JsonElement?,
    extAttr: JsonElement? = null,
): Boolean {
    if (stockState != null && stockState != 1) return false
    val effectiveScan = scanAvailable?.takeUnless { it.isJsonNull }
        ?: extAttrObject(extAttr)?.get("scanAvailable")
    return jsonFlagOrNull(effectiveScan) != false
}

/** 汇总多口设备空闲情况，如 `"1/2 空闲"`、`"2/2 空闲"` 或 `"全部使用中"`。 */
fun washPortSummary(ports: List<WashSku>): String {
    if (ports.isEmpty()) return ""
    val free = ports.count { it.portAvailable }
    return if (free == 0) "全部使用中" else "$free/${ports.size} 空闲"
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

private fun com.google.gson.JsonObject.flexEnabled(name: String): Boolean =
    jsonFlagOrNull(get(name)) != false

private fun jsonFlagOrNull(value: JsonElement?): Boolean? {
    if (value == null || value.isJsonNull || !value.isJsonPrimitive) return null
    val primitive = value.asJsonPrimitive
    return when {
        primitive.isBoolean -> primitive.asBoolean
        primitive.isNumber -> primitive.asInt != 0
        primitive.isString -> when (primitive.asString.trim().lowercase()) {
            "1", "true", "yes" -> true
            "0", "false", "no" -> false
            else -> null
        }
        else -> null
    }
}

private fun String.toBigDecimalOrNull(): BigDecimal? = runCatching { BigDecimal(this) }.getOrNull()


/** 数字二维码仍是 NQT；只有在手输入口才把纯数字当作 goodsId。 */
sealed interface WashDeviceInput {
    data class Device(val id: Int) : WashDeviceInput
    data class Scan(val nqt: String) : WashDeviceInput
}

fun parseWashDeviceInput(raw: String, manual: Boolean): WashDeviceInput? {
    val text = raw.trim()
    if (text.isBlank()) return null
    if (manual && text.all { it in '0'..'9' }) {
        return text.toIntOrNull()?.takeIf { it > 0 }?.let { WashDeviceInput.Device(it) }
    }
    val parameter = Regex("""(?:^|[?&#])NQT=([^&#]*)""", RegexOption.IGNORE_CASE)
        .findAll(text).toList()
    val token = when {
        parameter.size == 1 -> {
            val encoded = parameter.single().groupValues[1]
            // URLDecoder 默认按表单处理 +，但二维码中的 + 是令牌本身的一部分。
            try {
                URLDecoder.decode(encoded.replace("+", "%2B"), "UTF-8")
            } catch (_: IllegalArgumentException) {
                return null
            }
        }
        parameter.isNotEmpty() || "://" in text || '?' in text || '#' in text -> return null
        else -> text
    }
    if (token.isBlank() || token.any { it.isWhitespace() || it.isISOControl() || it == '\uFFFD' }) return null
    return WashDeviceInput.Scan(token)
}

fun WashSku.supportsWashAddons(): Boolean = attach != 0 ||
    (!name.isNullOrBlank() && !name.contains("桶自洁") && !name.contains("单脱水"))

private val washClock = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm[:ss]")
    .withResolverStyle(java.time.format.ResolverStyle.STRICT)
private val campusTimeZone = ZoneId.of("Asia/Shanghai")

/** 接口的无时区时间是校园当地时间，不能受手机当前时区影响。 */
fun washCampusTimeMillis(raw: String?): Long? {
    val text = raw?.trim()?.replace('T', ' ') ?: return null
    return try {
        LocalDateTime.parse(text, washClock).atZone(campusTimeZone).toInstant().toEpochMilli()
    } catch (_: java.time.DateTimeException) {
        null
    }
}
