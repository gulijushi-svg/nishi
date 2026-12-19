package com.fengkao.timetable

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import kotlinx.coroutines.CancellationException
import java.util.concurrent.TimeUnit

/** 只在已登录顺丰并联网时由系统合并调度。无需精确闹钟、开机广播或前台重复请求。 */
class SfKeepAliveWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val session = PickupGraph.session
        val cred = SfKeepAliveScheduler.activeSession()
        if (cred == null) {
            SfKeepAliveScheduler.cancelIfInactive(applicationContext)
            return Result.success()
        }
        val alive = try {
            PickupGraph.sf.checkAlive(cred)
        } catch (e: CancellationException) {
            throw e
        } catch (_: PlatformError.NeedRelogin) {
            false
        } catch (_: Exception) {
            // 临时网络故障留给下一个周期，不把用户登出。
            return Result.success()
        }
        session.markChecked(cred, alive)
        if (!alive) SfKeepAliveScheduler.cancelIfInactive(applicationContext)
        return Result.success()
    }
}

object SfKeepAliveScheduler {
    private const val WORK_NAME = "sf_mimp_keep_alive"

    internal fun activeSession(): Credential? {
        val session = PickupGraph.session
        if (session.loginStates.value[Platform.SF]?.needRelogin == true) return null
        return session.credentials.value[Platform.SF]?.takeIf { it.extra["mimp"] == "1" && it.token.isNotBlank() }
    }

    @Synchronized
    fun ensure(context: Context) {
        if (activeSession() == null) return
        val request = PeriodicWorkRequestBuilder<SfKeepAliveWorker>(15, TimeUnit.MINUTES)
            .setInitialDelay(15, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    @Synchronized
    fun cancelIfInactive(context: Context) {
        if (activeSession() == null) WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
    }
}
