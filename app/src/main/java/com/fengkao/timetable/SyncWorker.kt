package com.fengkao.timetable

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.fengkao.timetable.data.ScheduleRepository
import java.time.Duration
import kotlinx.coroutines.CancellationException

/** 周期性后台同步：登录态有效时自动拉取最新课表并更新本地缓存 */
class SyncWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? TimetableApp ?: return Result.failure()
        val container = app.container
        return try {
            container.schedules.syncInBackground()
            container.backgroundSyncError.value = null
            Result.success()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (unavailable: ScheduleRepository.CredentialsUnavailable) {
            container.backgroundSyncError.value = unavailable.message
            Result.success()
        } catch (failure: Exception) {
            container.backgroundSyncError.value = failure.message ?: "自动同步失败"
            if (runAttemptCount < 3) Result.retry() else Result.success()
        }
    }
}

object SyncScheduler {
    const val WORK_NAME = "timetable_periodic_sync"
    /**
     * 课表一学期内很少变化：6 小时同步一次足够及时（与 README 描述一致），
     * 同时避免每 30 分钟一次完整登录带来的耗电、流量与教务风控风险。
     * 需要立即更新时可在“我的 → 课表同步”手动同步。
     */
    const val PERIOD_MINUTES = 360L
    /** 给界面展示的同步间隔文案 */
    const val PERIOD_LABEL = "6 小时"

    fun ensure(context: Context) {
        val request = PeriodicWorkRequestBuilder<SyncWorker>(Duration.ofMinutes(PERIOD_MINUTES))
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
            )
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request,
        )
    }

    fun cancel(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
    }
}
