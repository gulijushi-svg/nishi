package com.fengkao.timetable.data.pickup.model

/**
 * 从手输或整段物流/短信文案里抽出运单号。
 * 规则与快递页查询共用：优先主流前缀，避开 11 位手机号。
 */
object WaybillNumbers {
    private val PREFIXED = Regex(
        "\\b(?:SF|YT|JT|JD|ZTO|STO|YD|EMS|DB|KK|DPK|TT|YUNDA|JDVA|JDV|JDX|77|78)[A-Z0-9]{8,18}\\b",
    )
    private val GENERIC = Regex("[A-Z0-9]{10,20}")
    private val PHONE_11 = Regex("^1[3-9]\\d{9}$")
    private val SF = Regex("^SF\\d{12,15}$")
    /** 圆通单号。如意邻里对应圆通妈妈驿站。 */
    private val RYLL = Regex("^YT\\d{13}$")

    fun extract(raw: String): String {
        val upper = raw.trim().uppercase()
        if (upper.isEmpty()) return ""
        PREFIXED.find(upper)?.let { return it.value }
        val candidate = GENERIC.findAll(upper)
            .map { it.value }
            .firstOrNull { !PHONE_11.matches(it) }
        if (candidate != null) return candidate
        return upper.replace(Regex("[^A-Z0-9]"), "")
    }

    fun isSf(no: String): Boolean = SF.matches(no)

    fun isRyll(no: String): Boolean = RYLL.matches(no)
}
