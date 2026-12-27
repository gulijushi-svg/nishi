package com.fengkao.timetable

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import com.fengkao.timetable.data.xuexitong.XuexitongNoticeScheduler
import com.fengkao.timetable.notify.NoteReminders
import androidx.core.app.NotificationManagerCompat

import android.app.Application
import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.fengkao.timetable.data.ScheduleRepository
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.local.ScheduleCache
import com.fengkao.timetable.data.local.CourseChangeStore
import com.fengkao.timetable.data.local.CourseNoteStore
import com.fengkao.timetable.data.local.MediaPhotoStore
import com.fengkao.timetable.data.local.SettingsStore
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.grades.GradeStore
import com.fengkao.timetable.data.grades.AcademicSessionStore
import com.fengkao.timetable.data.electricity.ElectricityApi
import com.fengkao.timetable.data.electricity.ElectricityAlertScheduler
import com.fengkao.timetable.data.electricity.ElectricityNotifier
import com.fengkao.timetable.data.electricity.ElectricityRepository
import com.fengkao.timetable.data.electricity.ElectricityStore
import com.fengkao.timetable.data.pocket.PocketApi
import com.fengkao.timetable.data.pocket.PocketRepository
import com.fengkao.timetable.data.pocket.PocketStore
import com.fengkao.timetable.data.xuexitong.XuexitongRepository
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.MutableStateFlow
import java.time.Duration

/** 手工依赖容器（规模小，不引入 Hilt） */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    val settings = SettingsStore(appContext)
    val cache = ScheduleCache(appContext)
    val changes = CourseChangeStore(appContext)
    val notes = CourseNoteStore(appContext)
    val mediaPhotos = MediaPhotoStore(appContext)
    val grades = GradeStore(appContext)
    val electricityStore = ElectricityStore(appContext)
    val httpClient = com.fengkao.timetable.data.net.SharedHttp.base.newBuilder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build()
    val electricityRepository = ElectricityRepository(
        appContext,
        api = ElectricityApi(httpClient),
        store = electricityStore,
    )
    val academicSession = AcademicSessionStore(appContext, settings)
    val gradeRepository = GradeRepository(appContext, httpClient, academicSession)
    val repository = ScheduleRepository(appContext, settings, cache, changes)
    val xuexitong = XuexitongRepository(appContext)
    val pocket = PocketRepository(
        api = PocketApi(httpClient),
        store = PocketStore(appContext),
        demo = appContext.packageName.endsWith(".demo"),
    )
    // 展示本进程内最近的后台同步结果，不改变原任务或持久化结构。
    val backgroundSyncError = MutableStateFlow<String?>(null)

    suspend fun purgeAcademicAccount() = academicTasks.purge {
        withContext(Dispatchers.IO) {
            SyncScheduler.cancel(appContext)
            ElectricityAlertScheduler.cancel(appContext)
            XuexitongNoticeScheduler.cancel(appContext)
            backgroundSyncError.value = null
            gradeRepository.clearSession()
            xuexitong.logout()
            // 在闹钟排程锁内一并清空笔记并取消闹钟，避免并发重排在登出清理后又排入旧闹钟。
            NoteReminders.clearNotesAndCancel(appContext)
            mediaPhotos.clearAvatar()
            changes.clear()
            cache.clear()
            grades.clear()
            electricityStore.purge()
            val notifications = NotificationManagerCompat.from(appContext)
            notifications.cancel(ElectricityNotifier.NOTIFICATION_ID)
            notifications.cancel(com.fengkao.timetable.data.xuexitong.XuexitongNotifier.NOTIFICATION_ID)
            academicSession.clearWebData()
            settings.logout()
        }
    }
}

class TimetableApp : Application() {

    lateinit var container: AppContainer
        private set

    internal var stationDirectoryReady = false
        private set

    override fun onCreate() {
        super.onCreate()
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            val stationSuffix = Application.getProcessName().removePrefix("$packageName:")
            if (stationSuffix == "station_web" || stationSuffix == "station_alt") {
                // This private process does not initialize the app graph or schedule background work.
                stationDirectoryReady = runCatching {
                    android.webkit.WebView.setDataDirectorySuffix(stationSuffix)
                }.isSuccess
                return
            }
        }
        com.fengkao.timetable.data.pickup.PickupGraph.init(this)
        container = AppContainer(this)
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        scope.launchAcademic {
            runCatching { NoteReminders.reschedule(this@TimetableApp) }
            runCatching {
                ElectricityNotifier.ensureChannel(this@TimetableApp)
                val s = container.settings.first()
                withContext(Dispatchers.Main) {
                    com.fengkao.timetable.ui.theme.ThemePreference.mode =
                        com.fengkao.timetable.ui.theme.ThemeMode.of(s.themeMode)
                }
                if (s.electricityAccount.isNotBlank() || s.account.isNotBlank() ||
                    container.electricityStore.loadWatchedRooms().isNotEmpty()
                ) ElectricityAlertScheduler.ensure(this@TimetableApp)
                else ElectricityAlertScheduler.cancel(this@TimetableApp)
            }
        }
        scope.launch { runCatching { SfKeepAliveScheduler.ensure(this@TimetableApp) } }
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        if (!::container.isInitialized) return
        // 深浅模式切换：玻璃底图按新配置重绘（进程存活时立即生效）
        com.fengkao.timetable.widget.WidgetUpdater.requestUpdateAll(this)
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            runCatching { com.fengkao.timetable.widget.ServiceWidgetUpdater.updateAll(this@TimetableApp) }
        }
    }
}

/** 周期性后台同步：登录态有效时自动拉取最新课表并更新本地缓存 */
class SyncWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = academicTasks.run { syncOnce() }

    private suspend fun syncOnce(): Result {
        val app = applicationContext as? TimetableApp ?: return Result.failure()
        val container = app.container
        val s = runCatching { container.settings.first() }.getOrNull()
            ?: return Result.retry()
        if (!s.autoSync || s.account.isBlank()) {
            return Result.success()
        }
        // 自动同步已开启但凭据不可用：必须显式告诉用户，而不是静默“成功”让课表永远停在旧版本。
        if (s.passwordEnc.isBlank()) {
            container.backgroundSyncError.value = CREDENTIALS_UNAVAILABLE
            return Result.success()
        }
        val password = runCatching { Crypto.decrypt(s.passwordEnc) }.getOrNull()
        if (password.isNullOrBlank()) {
            container.backgroundSyncError.value = CREDENTIALS_UNAVAILABLE
            return Result.success()
        }
        return when (val outcome = container.gradeRepository.loginAndFetch(
            s.account, password, includeSchedule = true, reuseSession = true,
        )) {
            is com.fengkao.timetable.data.grades.GradeRepository.Outcome.Success -> {
                val current = container.settings.first()
                if (isStopped || !current.autoSync || current.account != s.account) return Result.success()
                val schedule = outcome.schedule
                if (schedule == null || schedule.courses.isEmpty()) {
                    container.backgroundSyncError.value = "自动同步没有读取到课表"
                    Result.retry()
                } else {
                    if (schedule.student.studentId.isNotBlank() && schedule.student.studentId != s.account) {
                        container.backgroundSyncError.value = "返回的课表和当前账号不匹配，已保留原课表"
                        return Result.success()
                    }
                    container.cache.save(schedule)
                    outcome.snapshot?.let { container.grades.save(it) }
                    container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                    container.backgroundSyncError.value = null
                    com.fengkao.timetable.widget.WidgetUpdater.requestUpdateAll(app)
                    Result.success()
                }
            }
            is com.fengkao.timetable.data.grades.GradeRepository.Outcome.Failure -> {
                container.backgroundSyncError.value = outcome.message
                if (runAttemptCount < 3) Result.retry() else Result.success()
            }
        }
    }

    companion object {
        const val CREDENTIALS_UNAVAILABLE = "自动同步无法读取已保存的教务密码，请在“我的 → 教务系统账户”重新登录并勾选记住密码"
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
