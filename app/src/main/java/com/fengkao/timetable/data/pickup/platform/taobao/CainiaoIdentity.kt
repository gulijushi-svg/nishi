package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** 菜鸟出库码和淘宝身份码使用同一淘宝账号，两个码不可混用。 */
interface CainiaoOutboundProvider {
    suspend fun fetchCainiaoOutbound(cred: Credential): IdentityCode
}

internal object CainiaoIdentity {
    private val validBarcode = Regex("[A-Za-z0-9_-]{6,80}")

    private fun objectOf(value: JsonElement?): JsonObject? = when (value) {
        is JsonObject -> value
        is JsonPrimitive -> if (value.isString && value.content.length <= 32_768) {
            try {
                Json.parseToJsonElement(value.content) as? JsonObject
            } catch (_: IllegalArgumentException) {
                null
            }
        } else null
        else -> null
    }

    private fun JsonObject.field(name: String) = (this[name] as? JsonPrimitive)?.contentOrNull
    private fun JsonObject.requires(name: String) = field(name) in listOf("true", "1")
    private fun invalid(): Nothing = throw PlatformError.ParseFailed(Platform.TAOBAO, "平台未返回可用的取件身份码")

    private fun requireAuthorized(records: List<JsonObject>) {
        if (records.any { it.requires("needLogin") }) throw PlatformError.NeedRelogin(Platform.TAOBAO)
        if (records.any { record ->
                record.requires("needBindPhone") || record.requires("needAuth") || record.requires("needVerify") ||
                    listOf("errorCode", "code").any { record.field(it).equals("waybill-5026", ignoreCase = true) }
            }) {
            throw PlatformError.NeedActivate(Platform.TAOBAO, "请到菜鸟确认收件手机号和取件授权")
        }
        if (records.any { it.field("success") in listOf("false", "0") || it.field("isSuccess") in listOf("false", "0") }) invalid()
    }

    /** 淘宝二维码来自 data.data，不能将菜鸟出库码、手机号或别的字段作为替代。 */
    fun parseTaobao(response: JsonObject, requestedAt: Long): IdentityCode {
        val outer = objectOf(response["data"]) ?: invalid()
        val data = objectOf(outer["data"])
        requireAuthorized(listOfNotNull(outer, data))
        val value = (data?.get("identityCode") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()
            ?: invalid()
        if (value.length !in 6..512 || value.any { it !in '!'..'~' || it == '*' }) invalid()
        // 该入口无有效期字段，沿用淘宝页的 180 秒刷新周期，从发起请求时计算。
        if (requestedAt !in 0L..(Long.MAX_VALUE - 180_000L)) invalid()
        return IdentityCode(Platform.TAOBAO, CodeType.QR, value, requestedAt + 180_000L)
    }

    /** 只使用明确的出库码和有效期。手机号、通用 code、认证状态都不能当作码值。 */
    fun parse(response: JsonObject, requestedAt: Long): IdentityCode {
        val outer = objectOf(response["data"]) ?: invalid()
        val data = objectOf(outer["data"]) ?: outer
        val model = objectOf(data["model"])
        val records = listOfNotNull(outer, data, model)
        requireAuthorized(records)
        if (model == null) invalid()
        val code = model.field("identityCode")?.trim()
        if (code.isNullOrEmpty()) {
            if (listOf("certificated", "weakCertificated", "xnCertificated")
                    .all { model.field(it) in listOf("false", "0") }) {
                throw PlatformError.NeedActivate(Platform.TAOBAO, "请到菜鸟完成取件认证")
            }
            invalid()
        }
        if (!validBarcode.matches(code) || code.none { it in '0'..'9' }) invalid()
        val seconds = model.field("expireTime")?.toLongOrNull()?.takeIf { it in 1..86_400L } ?: invalid()
        val lifetime = seconds * 1_000L
        if (requestedAt < 0 || requestedAt > Long.MAX_VALUE - lifetime) invalid()
        return IdentityCode(Platform.TAOBAO, CodeType.BARCODE, code, requestedAt + lifetime)
    }
}
