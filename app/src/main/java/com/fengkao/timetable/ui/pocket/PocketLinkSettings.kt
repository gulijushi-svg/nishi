package com.fengkao.timetable.ui.pocket

import android.content.Context
import android.content.Intent
import android.content.pm.verify.domain.DomainVerificationManager
import android.content.pm.verify.domain.DomainVerificationUserState
import android.net.Uri
import android.os.Build
import android.provider.Settings

/**
 * Android 12+（API 31+）默认打开链接状态检测与系统设置跳转。
 * `h5.pocketuni.net` 属于 PU 口袋官方域名，第三方客户端无法托管其 `assetlinks.json`，
 * 因此需要用户在「默认打开 → 添加链接」里手动勾选一次 `h5.pocketuni.net`。
 */
object PocketLinkSettings {
    const val SHARE_HOST = "h5.pocketuni.net"

    /**
     * - `true`：系统已授权泥石直接接管 `h5.pocketuni.net` 活动链接。
     * - `false`：Android 12+ 尚未勾选 `h5.pocketuni.net`，需在系统设置里开启。
     * - `null`：Android 11 及以下无需手动勾选（系统点击链接时会直接弹出选择框）。
     */
    fun isDirectOpenEnabled(context: Context): Boolean? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        return runCatching {
            val manager = context.getSystemService(DomainVerificationManager::class.java) ?: return null
            val state = manager.getDomainVerificationUserState(context.packageName) ?: return false
            if (!state.isLinkHandlingAllowed) return false
            val hostState = state.hostToStateMap[SHARE_HOST]
            hostState == DomainVerificationUserState.DOMAIN_STATE_VERIFIED ||
                hostState == DomainVerificationUserState.DOMAIN_STATE_SELECTED
        }.getOrNull()
    }

    /** 直接跳转到本应用的「默认打开（支持的网页地址）」系统设置页。 */
    fun openDefaultLinkSettings(context: Context) {
        val packageUri = Uri.fromParts("package", context.packageName, null)
        val intents = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                add(Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, packageUri))
            }
            add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri))
        }
        for (intent in intents) {
            if (context !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val launched = runCatching { context.startActivity(intent) }.isSuccess
            if (launched) return
        }
    }
}
