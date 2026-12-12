package com.fengkao.timetable

import android.app.Application
import android.content.Context
import com.fengkao.timetable.data.ScheduleRepository
import com.fengkao.timetable.data.local.ScheduleCache
import com.fengkao.timetable.data.local.CourseChangeStore
import com.fengkao.timetable.data.local.CourseNoteStore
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
import com.fengkao.timetable.data.wash.WashRepository
import com.fengkao.timetable.data.wash.WashStore
import com.fengkao.timetable.data.water.WaterApi
import com.fengkao.timetable.data.water.WaterStore
import com.fengkao.timetable.data.xuexitong.XuexitongRepository
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow

/** 手工依赖容器（规模小，不引入 Hilt） */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    val settings = SettingsStore(appContext)
    val cache = ScheduleCache(appContext)
    val changes = CourseChangeStore(appContext)
    val notes = CourseNoteStore(appContext)
    val grades = GradeStore(appContext)
    val waterStore by lazy { WaterStore(appContext) }
    val waterApi by lazy { WaterApi() }
    val washRepository by lazy { WashRepository(WashStore(appContext)) }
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
    val xuexitong = XuexitongRepository(appContext)
    // 展示本进程内最近的后台同步结果，不改变原任务或持久化结构。
    val backgroundSyncError = MutableStateFlow<String?>(null)
    val schedules = ScheduleRepository(
        settings, cache, gradeRepository, grades, xuexitong,
        demo = appContext.packageName.endsWith(".demo"),
        onCommitted = {
            backgroundSyncError.value = null
            com.fengkao.timetable.widget.WidgetUpdater.requestUpdateAll(appContext)
        },
    )
    val pocket = PocketRepository(
        api = PocketApi(httpClient),
        store = PocketStore(appContext),
        demo = appContext.packageName.endsWith(".demo"),
    )
}

class TimetableApp : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        // 进程刚起来时把笔记提醒排上：闹钟被系统清掉（强停/重启）后也能恢复
        // 读的是几十条的小 JSON，仍放后台线程，避免拖慢冷启动首帧
        Thread { runCatching { com.fengkao.timetable.notify.NoteReminders.reschedule(this) } }.start()
        ElectricityNotifier.ensureChannel(this)
        Thread { runCatching { ElectricityAlertScheduler.ensure(this) } }.start()
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        // 深浅模式切换：玻璃底图按新配置重绘（进程存活时立即生效）
        com.fengkao.timetable.widget.WidgetUpdater.requestUpdateAll(this)
    }
}
