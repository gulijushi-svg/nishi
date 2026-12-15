package com.fengkao.timetable.ui.profile

internal enum class AutoSyncStatus(val label: String) {
    OFF("关闭"), MISSING_CREDENTIALS("待登录教务"), ENABLED("已开启"),
}

internal fun autoSyncStatus(enabled: Boolean, account: String, hasSavedPassword: Boolean): AutoSyncStatus = when {
    !enabled -> AutoSyncStatus.OFF
    account.isBlank() || !hasSavedPassword -> AutoSyncStatus.MISSING_CREDENTIALS
    else -> AutoSyncStatus.ENABLED
}

internal data class SyncPresentation(val label: String, val note: String? = null, val error: String? = null)

/** syncMessage carries successful imports, too. Do not classify it by Chinese copy. */
internal fun syncPresentation(
    busy: Boolean,
    lastSyncAt: Long,
    firstFetchFailed: Boolean,
    loginError: String?,
    syncMessage: String?,
    backgroundError: String?,
): SyncPresentation {
    if (busy) return SyncPresentation("同步中")
    if (firstFetchFailed || (loginError != null && loginError == syncMessage)) {
        return SyncPresentation("同步失败", error = loginError ?: "未读取到课表，请重试")
    }
    if (backgroundError != null) {
        return SyncPresentation("后台同步异常", note = syncMessage, error = backgroundError)
    }
    return SyncPresentation(if (lastSyncAt > 0) "已同步" else "未同步", note = syncMessage)
}

/** Manual sync should not silently overwrite a local timetable with another provider. */
internal enum class ManualSyncRoute(val action: String, val source: String) {
    ACADEMIC("立即同步", "教务系统"),
    LEARNING("导入课表", "学习通课程表"),
    CONNECT("去登录", "需登录教务或学习通"),
}

internal fun manualSyncRoute(
    account: String, hasSavedPassword: Boolean, learningReady: Boolean,
): ManualSyncRoute = when {
    account.isNotBlank() && hasSavedPassword -> ManualSyncRoute.ACADEMIC
    learningReady -> ManualSyncRoute.LEARNING
    else -> ManualSyncRoute.CONNECT
}
