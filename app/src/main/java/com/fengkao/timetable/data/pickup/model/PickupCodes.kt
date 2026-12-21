package com.fengkao.timetable.data.pickup.model

/** 这里只验证单件包裹的取件码，不对各平台的动态身份码做格式转换。 */
internal object PickupCodes {
    private val format = Regex("[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*")
    private val masked = Regex("[Xx]{2,}")

    fun usable(code: String?): Boolean =
        code != null && code.length in 3..16 && code.any { it in '0'..'9' } &&
            format.matches(code) && !masked.containsMatchIn(code) &&
            (!code.all(Char::isDigit) || code.length <= 8)

    fun match(result: PickupCode?, no: String, platform: Platform): PickupCode? =
        result?.takeIf {
            it.platform == platform && it.expressId.equals(no, ignoreCase = true) &&
                usable(it.code) && !it.code.equals(no, ignoreCase = true)
        }
}
