package com.fengkao.timetable

import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.pocket.PocketLinks
import com.fengkao.timetable.ui.MainScaffold
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.login.FetchProgressScreen
import com.fengkao.timetable.ui.login.LoginScreen
import com.fengkao.timetable.ui.schedule.AgendaNavigation
import com.fengkao.timetable.ui.theme.SageBg
import com.fengkao.timetable.ui.theme.TimetableTheme
import com.fengkao.timetable.ui.welcome.WelcomeScreen
import com.fengkao.timetable.widget.WidgetClicks
import com.fengkao.timetable.widget.WidgetUpdater

class MainActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) {
            handleWidgetIntent(intent)
        }
        setContent {
            TimetableTheme {
                AppRoot(viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleWidgetIntent(intent)
    }

    private var widgetRefresh: Job? = null

    override fun onResume() {
        super.onResume()
        // 打开 App 即回写桌面 Widget（数据可能因同步/设置变化而过期）。
        // 服务组件读取加密存储，放到后台线程，避免影响首帧。
        WidgetUpdater.requestUpdateAll(this)
        // 回前台时在后台线程立即补发到点提醒并重排（重开通知权限后无需再等退避周期即可恢复提醒）。
        val appContext = applicationContext
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { com.fengkao.timetable.notify.NoteReminders.deliverDueAndReschedule(appContext) }
        }
        // 同步后台 receiver 落盘的 notifiedAt 等最新笔记状态到内存。
        viewModel.loadCourseNotes()
        if (widgetRefresh?.isActive != true) {
            val app = applicationContext
            widgetRefresh = lifecycleScope.launch(Dispatchers.IO) {
                runCatching { com.fengkao.timetable.widget.ServiceWidgetUpdater.updateAll(app) }
            }
        }
    }

    /** 桌面 Widget、学习通通知，以及 PU 口袋活动分享链接/文本分享。 */
    private fun handleWidgetIntent(intent: Intent?) {
        val sharedText = if (intent?.action == Intent.ACTION_SEND) {
            intent.getStringExtra(Intent.EXTRA_TEXT)?.take(8192)
        } else {
            null
        }
        val pocketId = PocketLinks.extractActivityId(intent?.dataString)
            ?: PocketLinks.extractActivityId(sharedText)
        pocketId?.let(viewModel::openPocketActivity)
        when (intent?.action) {
            WidgetClicks.ACTION_OPEN_COURSE, WidgetClicks.ACTION_OPEN_AGENDA -> {
                val date = intent.getStringExtra(WidgetClicks.EXTRA_DATE)?.let {
                    runCatching { java.time.LocalDate.parse(it) }.getOrNull()
                }?.takeIf { it.year in 1900..2200 }
                if (date != null) AgendaNavigation.open(date)
                val key = intent.getStringExtra(WidgetClicks.EXTRA_COURSE_KEY)
                if (!key.isNullOrBlank() && key.length <= 1024) viewModel.openCourseFromWidget(key)
                else if (date != null) viewModel.setTab(1)
            }
            com.fengkao.timetable.data.xuexitong.XuexitongNotifier.ACTION_OPEN_NOTICES ->
                viewModel.requestOpenNotices()
            com.fengkao.timetable.notify.NoteReminders.ACTION_OPEN_NOTES ->
                intent.getStringExtra(com.fengkao.timetable.notify.NoteReminders.EXTRA_COURSE)
                    ?.takeIf { it.isNotBlank() && it.length <= 256 }
                    ?.let { viewModel.openNotesForCourse(it) }
        }
    }
}

@Composable
private fun AppRoot(viewModel: MainViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(state.signedOut) {
        if (state.signedOut) {
            // Drop the old Activity's ViewModelStore, including grade, notice and electricity UI.
            context.startActivity(Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
        }
    }
    when {
        state.signingOut || !state.bootstrapped -> Box(
            Modifier.fillMaxSize().background(SageBg),
            contentAlignment = Alignment.Center,
        ) { CircularProgressIndicator(color = com.fengkao.timetable.ui.theme.BrandGreen) }

        !state.settings.welcomeCompleted -> WelcomeScreen(viewModel)

        !state.loggedIn && state.schedule?.courses.isNullOrEmpty() == true -> LoginScreen(viewModel)

        // 登录后的首次课表获取：进度页（含日志），获取完成才进入主界面
        state.firstFetchActive || state.firstFetchFailed -> FetchProgressScreen(
            logs = state.fetchLogs,
            failed = state.firstFetchFailed,
            onRetry = viewModel::retryFirstFetch,
            onSkip = viewModel::skipFirstFetch,
            onUseXuexitong = viewModel::importXuexitongSchedule,
            message = state.loginError,
            importing = state.syncing || state.backgroundSyncing,
        )

        else -> MainScaffold(viewModel)
    }
}
