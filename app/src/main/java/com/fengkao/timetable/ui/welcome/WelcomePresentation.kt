package com.fengkao.timetable.ui.welcome

/** A cached or imported schedule alone does not establish an academic login. */
internal enum class TeachingPhase(val nextLabel: String) {
    CONNECT("稍后登录，继续设置"),
    SYNCING("正在同步课表…"),
    FAILED("稍后同步，继续设置"),
    READY("下一步"),
}

internal fun teachingPhase(
    busy: Boolean, failed: Boolean, loggedIn: Boolean, account: String,
): TeachingPhase = when {
    busy -> TeachingPhase.SYNCING
    failed -> TeachingPhase.FAILED
    loggedIn && account.isNotBlank() -> TeachingPhase.READY
    else -> TeachingPhase.CONNECT
}

internal fun learningSessionReady(loggedIn: Boolean, expired: Boolean): Boolean =
    loggedIn && !expired
