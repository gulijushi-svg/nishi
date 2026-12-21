package com.fengkao.timetable.demo

import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.electricity.ElectricityRoom
import com.fengkao.timetable.data.electricity.ElectricitySnapshot
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.model.*
import com.fengkao.timetable.data.wash.WashDevice
import com.fengkao.timetable.data.wash.WashGoodsDetail
import com.fengkao.timetable.data.wash.WashSku
import com.fengkao.timetable.data.water.WaterDevice
import com.fengkao.timetable.ui.*
import com.fengkao.timetable.ui.grades.GradesPage
import com.fengkao.timetable.ui.home.HomeServicePage
import com.fengkao.timetable.ui.login.LoginScreen
import com.fengkao.timetable.ui.schedule.AgendaNavigation
import com.fengkao.timetable.ui.service.rememberDeviceQrScanner
import com.fengkao.timetable.ui.theme.ThemeMode
import com.fengkao.timetable.ui.theme.TimetableTheme
import com.fengkao.timetable.ui.water.*
import com.fengkao.timetable.ui.wash.*
import com.fengkao.timetable.ui.welcome.WelcomeScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Only compiled into the offline .demo app. Uses the production screens with fictional state. */
class DemoActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        lifecycleScope.launch {
            val container = (application as TimetableApp).container
            val term = TermCalculator.autoTerm()
            val start = TermCalculator.today().minusWeeks(6).with(java.time.DayOfWeek.MONDAY)
            val courses = DemoFixtures.courses
            val now = System.currentTimeMillis()
            withContext(Dispatchers.IO) {
                if (!container.settings.first().welcomeInitialized) {
                    container.settings.setThemeMode(ThemeMode.Dark.stored)
                }
                // Screenshot runs pin the appearance instead of driving the settings dialog.
                when (intent.getStringExtra("theme")) {
                    "light" -> container.settings.setThemeMode(ThemeMode.Light.stored)
                    "dark" -> container.settings.setThemeMode(ThemeMode.Dark.stored)
                }
                container.settings.setAutoSync(false)
                container.settings.saveCredentials("DEMO-STUDENT", null, DEFAULT_BASE_URL, false)
                container.settings.completeWelcome()
                container.settings.setTermStartEpochDay(start.toEpochDay(), term)
                container.settings.setLastSync(term.xnm, term.term, now)
                container.settings.setTermWeeks(18)
                container.cache.save(CachedSchedule(term.xnm, term.term, now,
                    StudentInfo("演示同学", "DEMO-STUDENT", "24计算机科学与技术1班",
                        "电子信息与人工智能学院", "计算机科学与技术", "2026"), courses))
                DemoFixtures.grades(term, now).forEach { container.grades.save(it) }
                container.changes.save(listOf(
                    CourseChange(ChangeType.CHANGED, "数据结构", "本周四 3–5 节 · 明科楼 512 → 周五 3–4 节", now),
                    CourseChange(ChangeType.ADDED, "中国传统文化", "周四 8–9 节 · 图书馆 报告厅", now),
                ))
                container.settings.setCourseMeta("数据结构", CourseMeta(CourseType.MAJOR, 6.0, true))
                container.settings.setCourseMeta("高等数学（上）", CourseMeta(CourseType.MAJOR, 6.0, true))
                container.settings.setCourseMeta("程序设计基础实验", CourseMeta(CourseType.EXP, 2.0))
                container.settings.setCourseMeta("大学体育（三）", CourseMeta(CourseType.PUB, 1.0))
                container.settings.setTuitionFee(5000)
                // 离线演示包查不到电费接口：放一份虚构缓存，电费页显示的是「缓存」状态下的房间卡片。
                container.settings.setElectricityAccount("20249999")
                container.electricityStore.save(ElectricitySnapshot(
                    listOf(ElectricityRoom("东校区 3号公寓 512", usedKwh = 186.4, remainingKwh = 42.6, isPoweredOn = true)), now))
                container.settings.setBusyBlocks(listOf(
                    BusyBlock(1, "班级例会", 9, 1280, 1350),
                    BusyBlock(3, "程序设计竞赛集训", 10, 1140, 1290),
                ))
                // 学习通通知样例：待办 / 课表异动 / 原文三层都有内容可看。
                // 直接写 store 而不改仓库：release 变体里不存在任何 demo 注入入口。
                val notices = DemoFixtures.notices(now)
                com.fengkao.timetable.data.xuexitong.XuexitongStore(this@DemoActivity).apply {
                    saveLogin("DEMO-STUDENT", "", "[]")
                    saveNotices(notices)
                    setLastFetchAt(now - 3 * 60_000L)
                    setBaselineDone()
                }
                // 课程笔记：作业 / 笔记 / 考点三类各一条，含两条提醒。
                // 先清空再写，否则每次启动都会多出一批新 UUID 的重复笔记。
                container.notes.all().forEach { container.notes.delete(it.id) }
                DemoFixtures.notes(TermCalculator.today(), now).forEach { container.notes.upsert(it) }
            }
            val provider = ViewModelProvider(this@DemoActivity)
            val main = provider[MainViewModel::class.java]
            val water = provider[WaterViewModel::class.java]
            val wash = provider[WashViewModel::class.java]
            main.state.first { it.bootstrapped }
            val screen = intent.getStringExtra("screen").orEmpty()
            setState(water, WaterUiState(loggedIn = screen != "water-login", configured = true, phone = "13800001234",
                devices = listOf(WaterDevice("DEMO-WATER-01", "示例饮水机 · 教学楼一层"), WaterDevice("DEMO-WATER-02", "示例饮水机 · 图书馆")),
                selectedId = "DEMO-WATER-01"))
            setState(wash, WashUiState(loggedIn = screen != "wash-login", phone = "13800001234",
                devices = listOf(
                    WashDevice(101, "洗衣机 01 · 滚筒", 1, "东校区 · 3号公寓洗衣房", 10),
                    WashDevice(102, "洗衣机 02 · 滚筒", 1, "东校区 · 3号公寓洗衣房", 20),
                )))
            // Optional screenshot states stay inside the permission-free demo build.
            when (intent.getStringExtra("serviceState")) {
                "single" -> {
                    setState(water, water.state.value.copy(devices = water.state.value.devices.take(1)))
                    setState(wash, wash.state.value.copy(devices = wash.state.value.devices.take(1)))
                }
                "empty" -> {
                    setState(water, water.state.value.copy(devices = emptyList(), selectedId = ""))
                    setState(wash, wash.state.value.copy(devices = emptyList()))
                }
                "busy" -> {
                    setState(water, water.state.value.copy(busy = true))
                    setState(wash, wash.state.value.copy(busy = true))
                }
                "error" -> {
                    setState(water, water.state.value.copy(refreshFailed = true, error = true, message = "设备更新失败，请重试"))
                    setState(wash, wash.state.value.copy(error = true, message = "设备更新失败，请重试"))
                }
                "started" -> setState(water, water.state.value.copy(startSeconds = 8))
                "detail" -> setState(wash, wash.state.value.copy(
                    detail = WashGoodsDetail(
                        goodsId = 101,
                        name = "洗衣机 01 · 滚筒",
                        orgId = 1,
                        orgName = "东校区 · 3号公寓洗衣房",
                    ),
                    skus = listOf(
                        WashSku(skuId = 1, name = "标准洗", feature = "约 35 分钟", price = "3.00", unit = "次"),
                        WashSku(skuId = 2, name = "大件洗", feature = "约 50 分钟", price = "5.00", unit = "次"),
                    ),
                ))
            }
            val agendaMode = when (screen) {
                "agenda" -> "LIST"
                "week" -> "WEEK"
                "month" -> "MONTH"
                else -> null
            }
            if (agendaMode != null) AgendaNavigation.open(TermCalculator.today(), agendaMode)
            main.setTab(when (screen) {
                "agenda", "week", "month" -> 1
                "learning", "grades" -> 2
                "profile" -> 3
                else -> 0
            })
            val initialService = when (screen) {
                "water", "water-login" -> 0
                "wash", "wash-login" -> 1
                "electricity" -> 2
                "express", "express-sample" -> 3
                else -> null
            }
            if (screen == "express-sample") {
                installPickupSample(this@DemoActivity, intent.getBooleanExtra("unbound", false))
            }
            if (screen == "welcome") {
                container.settings.restartWelcome()
                container.settings.setWelcomeStep(intent.getIntExtra("step", 0))
                val settings = container.settings.first()
                setState(main, main.state.value.copy(settings = settings))
            }
            setContent {
                var service by rememberSaveable { mutableStateOf(initialService) }
                var gradesOpen by rememberSaveable { mutableStateOf(screen == "grades") }
                BackHandler(service != null || gradesOpen) {
                    service = null
                    gradesOpen = false
                }
                TimetableTheme {
                    val serviceIndex = service
                    when {
                        screen == "welcome" -> WelcomeScreen(main)
                        screen == "login" -> LoginScreen(main)
                        gradesOpen -> GradesPage(onBack = { gradesOpen = false })
                        serviceIndex != null -> HomeServicePage(serviceIndex, wash, { service = null }) {
                            if (screen == "water-login") WaterScreen(water, embedded = true)
                            else DemoWater(water)
                        }
                        else -> MainScaffold(main) { DemoWater(it) }
                    }
                }
            }
        }
    }

    @Composable
    private fun DemoWater(model: WaterViewModel) {
        val state by model.state.collectAsStateWithLifecycle()
        fun bind(raw: String) {
            val id = raw.trim().take(48)
            if (id.isEmpty()) return
            val current = model.state.value
            val devices = if (current.devices.any { it.id == id }) current.devices
            else current.devices + WaterDevice(id, "演示饮水机")
            setState(model, current.copy(devices = devices, selectedId = id, error = false, message = "已绑定本地演示设备"))
        }
        val scan = rememberDeviceQrScanner(
            onCode = ::bind,
            onError = { message -> setState(model, model.state.value.copy(error = true, message = message)) },
            onPermissionDenied = {
                setState(model, model.state.value.copy(error = true, message = "未开启相机权限，可以输入演示设备编号"))
            },
        )
        LifeTheme {
            WaterControlScreen(
                state = state,
                embedded = true,
                onScan = scan,
                onBind = { raw, onBound -> bind(raw); onBound() },
                onSelect = { id -> setState(model, model.state.value.copy(selectedId = id, error = false, message = null)) },
                onStart = {
                    val current = model.state.value
                    if (!current.busy && current.startSeconds == 0 && current.device != null) {
                        setState(model, current.copy(startSeconds = 10, error = false, message = "正在演示启动反馈"))
                        lifecycleScope.launch {
                            for (seconds in 9 downTo 0) {
                                delay(1_000)
                                setState(model, model.state.value.copy(startSeconds = seconds))
                            }
                            setState(model, model.state.value.copy(message = "设备启动演示完成"))
                        }
                    }
                },
                onRefresh = {
                    setState(model, model.state.value.copy(error = false, refreshFailed = false, message = "演示设备列表已刷新"))
                },
            )
        }
    }

    // Fixture injection lives exclusively in this build type; release contains no demo hooks.
    @Suppress("UNCHECKED_CAST")
    private fun <T> setState(model: Any, value: T) {
        val field = model.javaClass.getDeclaredField("_state").apply { isAccessible = true }
        (field.get(model) as MutableStateFlow<T>).value = value
    }
}
