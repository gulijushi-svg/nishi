package com.fengkao.timetable.widget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.fengkao.timetable.MainActivity
import java.time.LocalDate
import java.util.UUID

/** 日期标题进入该日日程，整张主卡和每行课程都可打开详情。 */
object WidgetClicks {
    const val ACTION_OPEN_COURSE = "com.fengkao.timetable.widget.OPEN_COURSE"
    const val ACTION_OPEN_AGENDA = "com.fengkao.timetable.widget.OPEN_AGENDA"
    const val EXTRA_COURSE_KEY = "com.fengkao.timetable.widget.EXTRA_COURSE_KEY"
    const val EXTRA_DATE = "com.fengkao.timetable.widget.EXTRA_DATE"

    private val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context, 1001, Intent(context, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FLAGS,
    )

    fun openAgenda(context: Context, date: LocalDate) = target(context, date, null)
    fun openCourse(context: Context, key: String, date: LocalDate) = target(context, date, key)

    private fun target(context: Context, date: LocalDate, key: String?): PendingIntent {
        // Intent 匹配不看 extras；不能用截短的 hashCode，否则两个不同课程可能串到同一行。
        val id = if (key == null) "agenda" else UUID.nameUUIDFromBytes(key.toByteArray()).toString()
        val intent = Intent(context, MainActivity::class.java)
            .setAction(if (key == null) ACTION_OPEN_AGENDA else ACTION_OPEN_COURSE)
            .setData(Uri.parse("nishi-widget://schedule/$date/$id"))
            .putExtra(EXTRA_DATE, date.toString())
            .putExtra(EXTRA_COURSE_KEY, key)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, 2000, intent, FLAGS)
    }
}
