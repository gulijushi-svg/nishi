package com.fengkao.timetable.notify

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.fengkao.timetable.MainActivity
import com.fengkao.timetable.R
import com.fengkao.timetable.data.local.CourseNoteStore
import com.fengkao.timetable.data.model.CourseNote
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * 课程笔记的提醒闹钟。
 *
 * 精确提醒优先使用 AlarmManager 精确闹钟；每次整批重排一次唤醒（最早未来提醒与最早逾期重试点取较早者）。
 * 到点且投递成功后才标记已通知；投递失败或通知权限未开启时按退避策略重试，通知被拦截时用非精确闹钟合并唤醒。
 */
object NoteReminders {

    const val CHANNEL_ID = "note_reminders"
    const val ACTION_OPEN_NOTES = "com.fengkao.timetable.OPEN_COURSE_NOTES"
    const val EXTRA_COURSE = "com.fengkao.timetable.EXTRA_NOTE_COURSE"

    private const val RC_ALARM = 7301
    private const val NOTIFY_ID = 7302
    private const val RC_NOTIFY = 7303
    private const val CHANNEL_PREFS = "note_reminder_channel_prefs"
    private const val KEY_CHANNEL_CREATED_ONCE = "channel_created_once"

    private val scheduleLock = Any()
    private val deliveryLock = Any()

    /**
     * 取消旧闹钟并重排下一次唤醒。在进程锁内重读最新磁盘状态并原子替换闹钟，
     * 避免并发协程用过期快照取消刚排好的闹钟；读盘失败时不取消现有闹钟。
     */
    fun reschedule(context: Context) {
        val app = context.applicationContext
        val am = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        synchronized(scheduleLock) {
            val list = runCatching { CourseNoteStore(app).all() }.getOrNull() ?: return
            val now = System.currentTimeMillis()
            val notificationsAvailable = runCatching { canNotify(app) }.getOrDefault(false)
            val target = nextReminderTarget(list, now, reminderRetryDelayMillis(notificationsAvailable))
            val pi = alarmIntent(app)
            runCatching {
                am.cancel(pi)
                if (target != null) {
                    val exactAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
                    val exact = shouldScheduleExactAlarm(target.isRetry, notificationsAvailable, exactAllowed)
                    if (exact) {
                        try {
                            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.triggerAtMillis, pi)
                        } catch (_: SecurityException) {
                            // 检查权限后权限被瞬时撤销时退回非精确闹钟，避免取消旧闹钟后断链。
                            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.triggerAtMillis, pi)
                        }
                    } else {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, target.triggerAtMillis, pi)
                    }
                }
            }
        }
    }

    /**
     * 立即检查并投递所有已到点且未通知的笔记（投递成功后才标记），随后按最新磁盘状态重排闹钟。
     * 供闹钟 Receiver 以及回到前台/恢复通知权限时调用；所有异常内部兜底，绝不影响调用方稳定性。
     */
    fun deliverDueAndReschedule(context: Context) {
        val app = context.applicationContext
        synchronized(deliveryLock) {
            runCatching {
                val store = CourseNoteStore(app)
                val notes = runCatching { store.all() }.getOrNull()
                if (notes != null) {
                    val now = System.currentTimeMillis()
                    val due = dueReminders(notes, now)
                    if (due.isNotEmpty()) {
                        val posted = runCatching { notifyDue(app, due) }.getOrDefault(false)
                        val acknowledged = acknowledgedReminderTimes(due, posted)
                        if (acknowledged.isNotEmpty()) {
                            runCatching { store.markNotified(acknowledged, now) }
                        }
                    }
                }
            }
            // 锁顺序固定为 deliveryLock -> scheduleLock（无反向获取），即使投递/落盘失败也排好后续退避。
            runCatching { reschedule(app) }
        }
    }

    fun cancel(context: Context) {
        val app = context.applicationContext
        synchronized(scheduleLock) {
            (app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.cancel(alarmIntent(app))
            NotificationManagerCompat.from(app).cancel(NOTIFY_ID)
        }
    }

    /** 在排程锁内同时清空笔记并取消闹钟，防止退出登录清理与并发重排交错后残留旧账号闹钟。 */
    fun clearNotesAndCancel(context: Context) {
        val app = context.applicationContext
        synchronized(scheduleLock) {
            runCatching { CourseNoteStore(app).clear() }
            (app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.cancel(alarmIntent(app))
            NotificationManagerCompat.from(app).cancel(NOTIFY_ID)
        }
    }

    /** 显式创建/确认通知渠道（用户在 App 内保存提醒等主动操作可调用，渠道曾被删除时也会重建）。 */
    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                "课程笔记提醒",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "作业、考点与课堂笔记自己设定的提醒时间"
                setShowBadge(true)
            }
            manager.createNotificationChannel(channel)
            markChannelCreated(context)
        }
    }

    private fun markChannelCreated(context: Context) {
        runCatching {
            context.getSharedPreferences(CHANNEL_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_CHANNEL_CREATED_ONCE, true)
                .apply()
        }
    }

    private fun wasChannelCreated(context: Context): Boolean = runCatching {
        val prefs = context.getSharedPreferences(CHANNEL_PREFS, Context.MODE_PRIVATE)
        if (prefs.contains(KEY_CHANNEL_CREATED_ONCE)) {
            prefs.getBoolean(KEY_CHANNEL_CREATED_ONCE, false)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            context.getSystemService(NotificationManager::class.java)?.getNotificationChannel(CHANNEL_ID) != null
        ) {
            // 兼容升级前已创建渠道但未写入标记的版本：首次读取时自动回填一次，避免之后删渠道被误当从未创建。
            prefs.edit().putBoolean(KEY_CHANNEL_CREATED_ONCE, true).apply()
            true
        } else {
            false
        }
    }.getOrDefault(false)

    fun canNotify(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java) ?: return false
            // 顺带触发一次历史版本渠道标记回填
            wasChannelCreated(context)
            val importance = manager.getNotificationChannel(CHANNEL_ID)?.importance
            return isChannelNotifiable(importance)
        }
        return true
    }

    /**
     * 到点发通知：单条给足正文，多条合并成一句。
     * 若渠道曾被创建后被用户在系统设置里删除，后台投递不擅自复活渠道，返回 false 交由退避策略处理。
     */
    fun notifyDue(context: Context, due: List<CourseNote>): Boolean {
        if (due.isEmpty()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager?.getNotificationChannel(CHANNEL_ID) == null) {
                if (wasChannelCreated(context)) return false
                ensureChannel(context)
            }
        }
        if (!canNotify(context)) return false
        val first = due.first()
        val title = if (due.size == 1) {
            "${first.course} · ${first.kind.label}提醒"
        } else {
            "${due.size} 条课程提醒"
        }
        val text = first.content.ifBlank { first.kind.label }.replace('\n', ' ')
        val bigText = buildString {
            append(due.take(3).joinToString("\n") { note ->
                "· ${note.course}：${note.content.ifBlank { note.kind.label }.replace('\n', ' ')}"
            })
            if (due.size > 3) append("\n…共 ${due.size} 条到点提醒，其余可在笔记列表查看")
        }
        val intent = Intent(context, MainActivity::class.java).apply {
            action = ACTION_OPEN_NOTES
            putExtra(EXTRA_COURSE, first.course)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pending = PendingIntent.getActivity(
            context,
            RC_NOTIFY,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_notice)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bigText))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) return false
        return runCatching {
            NotificationManagerCompat.from(context).notify(NOTIFY_ID, notification)
            true
        }.getOrDefault(false)
    }

    private fun alarmIntent(context: Context): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            RC_ALARM,
            Intent(context, NoteReminderReceiver::class.java)
                .setAction(NoteReminderReceiver.ACTION_TICK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
}

/** 闹钟到点或系统时间/开机/权限变化：先投递已到点且未通知的提醒，成功后再标记并按最新磁盘状态重排。 */
class NoteReminderReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_TICK = "com.fengkao.timetable.NOTE_REMINDER_TICK"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                // 所有广播动作统一先补发已到点未通知项再重排（开机清闹钟、改时间后均可立即收敛）。
                NoteReminders.deliverDueAndReschedule(app)
            } finally {
                pending?.finish()
            }
        }
    }
}
