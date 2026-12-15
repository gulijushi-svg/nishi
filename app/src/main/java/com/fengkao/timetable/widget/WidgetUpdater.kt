package com.fengkao.timetable.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Widget 刷新入口：读数据 → 渲染推送 → 调度下次状态变化。
 * 任意线程可安全调用 [requestUpdateAll]。
 */
object WidgetUpdater {

    private val updateLock = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun requestUpdateAll(context: Context) {
        val app = context.applicationContext
        scope.launch { runCatching { updateAll(app) } }
    }

    suspend fun updateAll(context: Context) = updateLock.withLock {
        if (!BaseWidgetProvider.anyBound(context)) return@withLock WidgetAlarm.cancel(context)
        val mgr = AppWidgetManager.getInstance(context) ?: return@withLock
        val snap = WidgetData.load(context)
        pushAll(context, mgr, snap)
        WidgetAlarm.scheduleNext(context, snap)
    }

    private fun pushAll(
        context: Context,
        mgr: AppWidgetManager,
        snap: WidgetSnapshot,
    ) {
        for ((cls, defaultMedium) in listOf(
            Widget2x2Provider::class.java to false,
            Widget4x2Provider::class.java to true,
        )) {
            val ids = mgr.getAppWidgetIds(ComponentName(context, cls)) ?: continue
            for (id in ids) {
                val opts = mgr.getAppWidgetOptions(id)
                fun render(landscape: Boolean): android.widget.RemoteViews {
                    val size = WidgetSizing.resolve(
                        opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                        opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
                        opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
                        opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
                        landscape, defaultMedium,
                    )
                    return WidgetRenderer.render(context, size.medium, snap, size.width, size.height)
                }
                // 由桌面选择方向，旋转屏幕后不用等下一次闹钟。
                mgr.updateAppWidget(id, android.widget.RemoteViews(render(true), render(false)))
            }
        }
    }
}
