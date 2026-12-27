package com.fengkao.timetable.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.fengkao.timetable.data.TermCalculator

/** 只有临近上课或正在上课需要分钟级更新。拒绝精确闹钟权限时仍保留系统的非精确刷新。 */
internal object WidgetAlarm {

    const val ACTION_TICK = "com.fengkao.timetable.widget.ALARM_TICK"
    private const val RC_TICK = 42

    fun scheduleNext(context: Context, snap: WidgetSnapshot) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = pendingIntent(context)
        am.cancel(pi)

        val refresh = snap.refreshAt() ?: return
        val target = maxOf(
            refresh.atZone(TermCalculator.campusZone).toInstant().toEpochMilli(),
            System.currentTimeMillis() + 5_000L,
        )
        try {
            val exactAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
            if (exactAllowed) {
                am.setExact(AlarmManager.RTC, target, pi)
            } else {
                am.set(AlarmManager.RTC, target, pi)
            }
        } catch (e: SecurityException) {
            am.set(AlarmManager.RTC, target, pi)
        }
    }

    fun cancel(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        am.cancel(pendingIntent(context))
    }

    private fun pendingIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            RC_TICK,
            Intent(context, Widget2x2Provider::class.java).setAction(ACTION_TICK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
}
