package com.fengkao.timetable.data.pickup.sms

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * 菜鸟及快递通知栏监听服务（需用户在系统设置显式开启）：
 * 只处理快递平台白名单包的通知，不读取社交/聊天等无关通知，所有识别结果仅存于本机。
 */
class CainiaoNotificationListenerService : NotificationListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val item = sbn ?: return
        val pkg = item.packageName ?: return
        if (pkg !in ALLOWED_PACKAGES) return
        val extras = item.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
        val text = bigText.ifBlank { extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty() }
        val parsed = SmsCodeExtractor.extractFromNotification(pkg, title, text, item.postTime) ?: return
        val appCtx = applicationContext
        scope.launch {
            runCatching { SmsCodeExtractor.mergeSingle(appCtx, parsed) }
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private val ALLOWED_PACKAGES = setOf(
            "com.cainiao.wireless",
            "com.taobao.taobao",
            "com.xunmeng.pinduoduo",
            "com.sf.activity",
        )

        fun isEnabled(ctx: Context): Boolean {
            val flat = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners").orEmpty()
            val expected = ComponentName(ctx, CainiaoNotificationListenerService::class.java).flattenToString()
            val shortName = ComponentName(ctx, CainiaoNotificationListenerService::class.java).flattenToShortString()
            return flat.split(':').any { it.equals(expected, ignoreCase = true) || it.equals(shortName, ignoreCase = true) }
        }

        fun openSettings(ctx: Context) {
            runCatching {
                ctx.startActivity(
                    Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
        }
    }
}
