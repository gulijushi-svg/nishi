package com.fengkao.timetable.data

internal val TermSpec.xqm: String
    get() = when (term) {
        2 -> "12"
        3 -> "16"
        else -> "3"
    }

internal fun termFromXqm(code: String): Int = when (code.trim()) {
    "12", "2" -> 2
    "16" -> 3
    else -> 1
}
