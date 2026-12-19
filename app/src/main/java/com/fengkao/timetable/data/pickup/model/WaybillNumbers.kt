package com.fengkao.timetable.data.pickup.model

/** 只取完整单号，不能把手机号、整段短信或被截断的长串发给查询接口。 */
object WaybillNumbers {
    private val prefixed = Regex(
        "(?<![A-Z0-9*＊])(?:SF|YT|JT|JD|ZTO|STO|YD|EMS|DB|KK|DPK|TT|YUNDA|JDVA|JDV|JDX|77|78)[A-Z0-9]{8,18}(?![A-Z0-9*＊])",
    )
    private val labelled = Regex("(?:运单号|快递单号|物流单号|单号)\\s*[:：]?\\s*([A-Z0-9]{6,24})(?![A-Z0-9*＊])")
    private val generic = Regex("(?<![A-Z0-9*＊])[A-Z0-9]{10,20}(?![A-Z0-9*＊])")
    private val manual = Regex("[A-Z0-9]{6,24}")
    private val phone = Regex("(?:86)?1[3-9][0-9]{9}")
    private val sf = Regex("SF[0-9]{12,15}")

    private fun valid(value: String) = value.count(Char::isDigit) >= 6 && !phone.matches(value)

    /** 已拆出的单号必须完整，不能从带星号的脱敏单号中截出局部查询。 */
    fun isComplete(value: String): Boolean = manual.matches(value.uppercase()) && valid(value)

    fun extract(raw: String): String {
        val upper = raw.trim().uppercase()
        return extractFromMessage(upper)
            ?: upper.takeIf(::isComplete)
            ?: generic.findAll(upper).map { it.value }.firstOrNull(::valid)
            ?: ""
    }

    fun extractFromMessage(text: String): String? {
        val upper = text.uppercase()
        return labelled.findAll(upper).map { it.groupValues[1] }.firstOrNull(::valid)
            ?: prefixed.findAll(upper).map { it.value }.firstOrNull(::valid)
    }

    fun isSf(no: String): Boolean = sf.matches(no)
}
