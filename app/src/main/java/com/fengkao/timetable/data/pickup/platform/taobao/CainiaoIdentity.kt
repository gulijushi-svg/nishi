package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.StationRequirement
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
    private val issuedStationCode = Regex("[A-Z]{2}[A-Za-z0-9]{8,62}")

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
    private fun JsonObject.requires(name: String) = field(name)?.trim()?.lowercase() in listOf("true", "1")
    private fun JsonObject.denies(name: String) = field(name)?.trim()?.lowercase() in listOf("false", "0")
    private fun invalid(): Nothing = throw PlatformError.ParseFailed(Platform.TAOBAO, "平台未返回可用的取件身份码")

    internal fun missingProfile(value: String): Boolean =
        value.contains("waybill-5026", ignoreCase = true) || "手淘用户不存在" in value

    // Only explicit signals are actionable. A missing payload alone does not mean an unbound account.
    private fun requireAuthorized(records: List<JsonObject>) {
        if (records.any { it.requires("needLogin") }) throw PlatformError.NeedRelogin(Platform.TAOBAO)
        val requirement = when {
            records.any { it.requires("needBindPhone") } -> StationRequirement.MOBILE
            records.any { it.requires("needVerify") } -> StationRequirement.VERIFICATION
            records.any { row ->
                listOf("errorCode", "code", "errorMsg", "errorMessage", "message").any {
                    missingProfile(row.field(it).orEmpty())
                }
            } -> StationRequirement.PROFILE
            records.any { it.requires("needAuth") } -> StationRequirement.AUTHORIZATION
            else -> null
        }
        if (requirement != null) throw PlatformError.NeedActivate(Platform.TAOBAO, "请在官方页面确认", requirement)
        if (records.any { it.denies("success") || it.denies("isSuccess") }) invalid()
    }

    /** Shared business status for the read-only login probe and parcel responses. */
    internal fun checkAccess(response: JsonObject) {
        val outer = objectOf(response["data"])
        val data = objectOf(outer?.get("data"))
        requireAuthorized(listOfNotNull(response, outer, data, objectOf((data ?: outer)?.get("model"))))
    }

    /** 淘宝二维码来自 data.data，不能将菜鸟出库码、手机号或别的字段作为替代。 */
    fun parseTaobao(response: JsonObject, requestedAt: Long): IdentityCode {
        val outer = objectOf(response["data"])
        val data = objectOf(outer?.get("data"))
        requireAuthorized(listOfNotNull(response, outer, data, objectOf(data?.get("model"))))
        val value = (data?.get("identityCode") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()
            ?: invalid()
        if (value.length !in 6..512 || value.any { it !in '!'..'~' || it == '*' }) invalid()
        // 该入口无有效期字段，沿用淘宝页的 180 秒刷新周期，从发起请求时计算。
        if (requestedAt !in 0L..(Long.MAX_VALUE - 180_000L)) invalid()
        return IdentityCode(Platform.TAOBAO, CodeType.QR, value, requestedAt + 180_000L)
    }

    /** 只使用明确的出库码和有效期。手机号、通用 code、认证状态都不能当作码值。 */
    fun parse(response: JsonObject, requestedAt: Long): IdentityCode {
        val outer = objectOf(response["data"])
        val data = objectOf(outer?.get("data")) ?: outer
        val model = objectOf(data?.get("model"))
        requireAuthorized(listOfNotNull(response, outer, data, model))
        if (model == null) invalid()
        // A separate web channel can show an issued barcode even when none of these
        // status flags is set. They are not an explicit needVerify. Keep all access checks
        // above, reject a conflicting / unrecognised code, and never guess its lifetime.
        val uncertain = listOf("certificated", "weakCertificated", "xnCertificated").all { model.denies(it) }
        val code = (model["identityCode"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
        val seconds = model.field("expireTime")?.toLongOrNull()?.takeIf { it in 1..86_400L }
        if (uncertain && (seconds == null || !issuedStationCode.matches(code))) {
            throw PlatformError.NeedActivate(Platform.TAOBAO, "请以菜鸟官方网页为准", StationRequirement.CHECK_WEB)
        }
        if (seconds == null || !validBarcode.matches(code) || code.none { it in '0'..'9' }) invalid()
        val lifetime = seconds * 1_000L
        if (requestedAt < 0 || requestedAt > Long.MAX_VALUE - lifetime) invalid()
        return IdentityCode(Platform.TAOBAO, CodeType.BARCODE, code, requestedAt + lifetime)
    }
}
