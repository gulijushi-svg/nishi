package com.fengkao.timetable.data.pickup.model

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.pickup.extractWaybill as genExtractWaybill
import com.fengkao.timetable.generated.pickup.extractWaybillFromMessage as genExtractWaybillFromMessage
import com.fengkao.timetable.generated.pickup.isCompleteWaybill as genIsCompleteWaybill
import com.fengkao.timetable.generated.pickup.isSfWaybill as genIsSfWaybill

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

    private fun isCompleteNative(value: String): Boolean = manual.matches(value.uppercase()) && valid(value)

    private fun extractFromMessageNative(text: String): String? {
        val upper = text.uppercase()
        return labelled.findAll(upper).map { it.groupValues[1] }.firstOrNull(::valid)
            ?: prefixed.findAll(upper).map { it.value }.firstOrNull(::valid)
    }

    /** 已拆出的单号必须完整，不能从带星号的脱敏单号中截出局部查询。 */
    fun isComplete(value: String): Boolean = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { isCompleteNative(value) },
        generated = { genIsCompleteWaybill(value) },
    )

    fun extract(raw: String): String = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = {
            val upper = raw.trim().uppercase()
            extractFromMessageNative(upper)
                ?: upper.takeIf(::isCompleteNative)
                ?: generic.findAll(upper).map { it.value }.firstOrNull(::valid)
                ?: ""
        },
        generated = { genExtractWaybill(raw) },
    )

    fun extractFromMessage(text: String): String? = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { extractFromMessageNative(text) },
        generated = { genExtractWaybillFromMessage(text) },
    )

    fun isSf(no: String): Boolean = NishiRollout.execute(
        domain = NishiDomain.PICKUP,
        native = { sf.matches(no) },
        generated = { genIsSfWaybill(no) },
    )
}
