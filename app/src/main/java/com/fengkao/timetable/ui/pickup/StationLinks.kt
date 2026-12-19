package com.fengkao.timetable.ui.pickup

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import java.net.URLEncoder

/** 固定的公开入口。不向外部应用传递泥石会话、手机号、身份码或运单号。 */
internal enum class StationPage(val appPackage: String, val webpage: String) {
    TAOBAO(
        "com.taobao.taobao",
        "https://pages-fast.m.taobao.com/wow/z/uniapp/1011717/last-mile-fe/end-collect-platform/identity-code",
    ),
    CAINIAO("com.cainiao.wireless", "https://page.cainiao.com/cn-app-web/identity-code/index.html#/");

    fun appLinks(): List<String> = when (this) {
        TAOBAO -> listOf("taobao", "tbopen").map {
            "$it://m.taobao.com/tbopen/index.html?h5Url=" + URLEncoder.encode(webpage, "UTF-8")
        }
        CAINIAO -> listOf("guoguo://go/station_code", "cainiao://desktop/station_code")
    }

    fun open(context: Context) {
        if (appLinks().any { link ->
                context.tryOpenPickup(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(appPackage))
            }) return
        if (context.tryOpenPickup(Intent(Intent.ACTION_VIEW, Uri.parse(webpage)))) return
        if (context.openPickupApp(appPackage)) return
        Toast.makeText(context, "无法打开官方页面，请在手机淘宝搜索「菜鸟驿站」", Toast.LENGTH_LONG).show()
    }
}

internal fun Context.openPickupApp(packageName: String): Boolean {
    val intent = packageManager.getLaunchIntentForPackage(packageName) ?: return false
    return tryOpenPickup(intent)
}

private fun Context.tryOpenPickup(intent: Intent): Boolean = try {
    startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: android.content.ActivityNotFoundException) {
    false
} catch (_: SecurityException) {
    false
}
