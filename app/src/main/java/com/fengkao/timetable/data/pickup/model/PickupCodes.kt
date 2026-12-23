package com.fengkao.timetable.data.pickup.model

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pickup.PickupCode as GenPickupCode
import com.fengkao.timetable.generated.pickup.Platform as GenPlatform
import com.fengkao.timetable.generated.pickup.matchPickupCode as genMatchPickupCode
import com.fengkao.timetable.generated.pickup.usablePickupCode as genUsablePickupCode

/** 这里只验证单件包裹的取件码，不对各平台的动态身份码做格式转换。 */
internal object PickupCodes {
    private val format = Regex("[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*")
    private val masked = Regex("[Xx]{2,}")

    private fun usableNative(code: String?): Boolean =
        code != null && code.length in 3..16 && code.any { it in '0'..'9' } &&
            format.matches(code) && !masked.containsMatchIn(code) &&
            (!code.all(Char::isDigit) || code.length <= 8)

    fun usable(code: String?): Boolean = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { usableNative(code) },
        generated = { genUsablePickupCode(code) },
    )

    fun match(result: PickupCode?, no: String, platform: Platform): PickupCode? = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = {
            result?.takeIf {
                it.platform == platform && it.expressId.equals(no, ignoreCase = true) &&
                    usableNative(it.code) && !it.code.equals(no, ignoreCase = true)
            }
        },
        generated = {
            genMatchPickupCode(
                result = result?.let { GenPickupCode(it.expressId, it.platform.toGen(), it.code, it.qrContent) },
                no = no,
                platform = platform.toGen(),
            )?.let { PickupCode(it.expressId, it.platform.toNative(), it.code, it.qrContent) }
        },
    )

    private fun Platform.toGen(): GenPlatform = when (this) {
        Platform.PDD -> GenPlatform.Pdd
        Platform.TAOBAO -> GenPlatform.Taobao
        Platform.SF -> GenPlatform.Sf
    }

    private fun GenPlatform.toNative(): Platform = when (this) {
        GenPlatform.Pdd -> Platform.PDD
        GenPlatform.Taobao -> Platform.TAOBAO
        GenPlatform.Sf -> Platform.SF
    }
}
