package com.fengkao.timetable

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.api.PickupLog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import java.time.Duration

/** 顺丰 MIMP 会话定时保活 Worker（每 15 分钟轻量探活并持久化服务端轮换的 sessionId） */
class SfKeepAliveWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val keepGoing = SfKeepAliveScheduler.runKeepAlive(applicationContext, source = "Worker")
        if (keepGoing) {
            SfKeepAliveScheduler.scheduleNextAlarm(applicationContext)
        }
        return Result.success()
    }
}

/** 顺丰 MIMP AlarmManager 强保活接收器（对抗系统后台省电休眠，并在开机/校时后补排闹钟） */
class SfKeepAliveReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val app = context.applicationContext
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_TIME_CHANGED ||
            action == Intent.ACTION_TIMEZONE_CHANGED
        ) {
            SfKeepAliveScheduler.ensure(app)
            return
        }
        if (action == SfKeepAliveScheduler.ACTION_SF_KEEP_ALIVE) {
            val pending = goAsync()
            SfKeepAliveScheduler.bgScope.launch {
                try {
                    withTimeout(15_000L) {
                        val keepGoing = SfKeepAliveScheduler.runKeepAlive(app, source = "Alarm")
                        if (keepGoing) {
                            SfKeepAliveScheduler.scheduleNextAlarm(app)
                        }
                    }
                } catch (e: Exception) {
                    PickupLog.w("SF", "[Alarm] 保活执行超时或异常：${e.message}")
                    SfKeepAliveScheduler.scheduleNextAlarm(app)
                } finally {
                    pending.finish()
                }
            }
        }
    }
}

object SfKeepAliveScheduler {
    private const val WORK_NAME = "sf_mimp_keep_alive"
    const val ACTION_SF_KEEP_ALIVE = "com.fengkao.timetable.SF_KEEP_ALIVE_TICK"
    private const val RC_ALARM = 7401
    private const val ALARM_INTERVAL_MS = 20 * 60_000L
    private const val MIN_KEEP_ALIVE_GAP_MS = 10 * 60_000L

    internal val bgScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val keepAliveMutex = Mutex()

    @Volatile
    private var lastTouchAt = 0L

    fun ensure(context: Context) {
        val app = context.applicationContext
        val request = PeriodicWorkRequestBuilder<SfKeepAliveWorker>(Duration.ofMinutes(15))
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build(),
            )
            .build()
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request,
        )
        PickupGraph.init(app)
        if (hasActiveMimpCred()) {
            scheduleNextAlarm(app)
        } else {
            cancel(app)
        }
    }

    /** 顺丰短信登录成功后立即激活强保活周期与 20 分钟闹钟 */
    fun onSfLoggedIn(context: Context) {
        lastTouchAt = System.currentTimeMillis()
        ensure(context.applicationContext)
    }

    /** 切回前台时非阻塞轻量续期（共享 10 分钟节流，避免短时间重复请求） */
    fun touchIfNeeded(context: Context) {
        val app = context.applicationContext
        PickupGraph.init(app)
        if (!hasActiveMimpCred()) return
        val now = System.currentTimeMillis()
        if (now - lastTouchAt < MIN_KEEP_ALIVE_GAP_MS) return
        bgScope.launch {
            val keepGoing = runKeepAlive(app, source = "Foreground")
            if (keepGoing) {
                scheduleNextAlarm(app)
            }
        }
    }

    fun cancel(context: Context) {
        val app = context.applicationContext
        val am = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        am.cancel(alarmIntent(app))
    }

    internal fun scheduleNextAlarm(context: Context) {
        val app = context.applicationContext
        PickupGraph.init(app)
        if (!hasActiveMimpCred()) {
            cancel(app)
            return
        }
        val am = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = alarmIntent(app)
        am.cancel(pi)
        val triggerAt = SystemClock.elapsedRealtime() + ALARM_INTERVAL_MS
        runCatching {
            val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            }
        }.onFailure { e ->
            PickupLog.w("SF", "安排顺丰保活闹钟失败：${e.message}")
        }
    }

    /**
     * 共享保活执行体：返回 true 表示凭据仍处于保活状态（可继续排下一次闹钟）；
     * 返回 false 表示无凭据或已明确失效，应暂停后台闹钟直至用户重新登录。
     */
    internal suspend fun runKeepAlive(
        context: Context,
        source: String,
        minGapMs: Long = MIN_KEEP_ALIVE_GAP_MS,
    ): Boolean = keepAliveMutex.withLock {
        val app = context.applicationContext
        PickupGraph.init(app)
        val session = PickupGraph.session
        val cred = session.credentials.value[Platform.SF]
        if (cred == null || cred.extra["mimp"] != "1" || cred.token.isBlank()) {
            cancel(app)
            return@withLock false
        }
        if (session.loginStates.value[Platform.SF]?.needRelogin == true) {
            cancel(app)
            return@withLock false
        }
        val now = System.currentTimeMillis()
        if (now - lastTouchAt < minGapMs) {
            return@withLock true
        }
        return@withLock try {
            val alive = PickupGraph.sf.checkAlive(cred)
            if (alive) {
                lastTouchAt = System.currentTimeMillis()
                session.markAlive(Platform.SF)
                PickupLog.i("SF", "[$source] 保活成功")
                true
            } else {
                session.markNeedRelogin(Platform.SF)
                PickupLog.w("SF", "[$source] 检测到顺丰登录已失效，暂停后台保活直至重登")
                cancel(app)
                false
            }
        } catch (_: PlatformError.NeedRelogin) {
            session.markNeedRelogin(Platform.SF)
            PickupLog.w("SF", "[$source] 检测到顺丰登录已失效，暂停后台保活直至重登")
            cancel(app)
            false
        } catch (e: Exception) {
            // 网络波动不标记失效，保留闹钟等待下一周期或前台刷新
            PickupLog.w("SF", "[$source] 保活网络异常：${e.message}")
            true
        }
    }

    private fun hasActiveMimpCred(): Boolean {
        val session = PickupGraph.session
        val cred = session.credentials.value[Platform.SF] ?: return false
        if (cred.extra["mimp"] != "1" || cred.token.isBlank()) return false
        return session.loginStates.value[Platform.SF]?.needRelogin != true
    }

    private fun alarmIntent(context: Context): PendingIntent {
        val intent = Intent(context, SfKeepAliveReceiver::class.java).apply {
            action = ACTION_SF_KEEP_ALIVE
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        return PendingIntent.getBroadcast(context, RC_ALARM, intent, flags)
    }
}
