package com.fengkao.timetable.ui.home

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.LocalLaundryService
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.WaterDrop
import androidx.compose.material.icons.outlined.WbSunny
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.IconButton
import com.fengkao.timetable.ui.grades.AcademicExamsPage
import com.fengkao.timetable.ui.profile.SettingsPage
import com.fengkao.timetable.ui.profile.SettingsTheme
import com.fengkao.timetable.ui.water.WaterScreen
import com.fengkao.timetable.ui.wash.WashScreen
import com.fengkao.timetable.ui.electricity.ElectricityScreen
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.electricity.ElectricityViewModel
import com.fengkao.timetable.ui.grades.AcademicToolsViewModel
import com.fengkao.timetable.ui.grades.GradeViewModel
import com.fengkao.timetable.ui.grades.GradesActivity
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.ui.schedule.AgendaNavigation
import com.fengkao.timetable.ui.schedule.expandCourseDates
import com.fengkao.timetable.ui.schedule.nextCourseAfter
import com.fengkao.timetable.ui.schedule.shortWeekday
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.water.WaterViewModel
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import com.fengkao.timetable.ui.xuexitong.NoticeCenterSheet
import com.fengkao.timetable.ui.xuexitong.XuexitongLauncher
import com.fengkao.timetable.ui.xuexitong.XuexitongLogin
import com.fengkao.timetable.ui.water.ServiceMessage
import com.fengkao.timetable.ui.theme.SheetColor
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

private enum class HomeSection { HOME, SERVICE, EXAMS }

@Composable
fun HomeScreen(
    viewModel: MainViewModel,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    xuexitongModel: XuexitongViewModel,
) {
    var sectionName by rememberSaveable { mutableStateOf(HomeSection.HOME.name) }
    var serviceIndex by rememberSaveable { mutableIntStateOf(0) }
    val section = HomeSection.valueOf(sectionName)
    BackHandler(enabled = section != HomeSection.HOME) {
        sectionName = HomeSection.HOME.name
    }
    when (section) {
        HomeSection.SERVICE -> HomeServicePage(
            index = serviceIndex,
            waterModel = waterModel,
            washModel = washModel,
            onBack = { sectionName = HomeSection.HOME.name },
        )
        HomeSection.EXAMS -> HomeExamsPage(
            viewModel = viewModel,
            onBack = { sectionName = HomeSection.HOME.name },
        )
        HomeSection.HOME -> HomeDashboard(
            viewModel = viewModel,
            waterModel = waterModel,
            washModel = washModel,
            xuexitongModel = xuexitongModel,
            onOpenAgenda = { date ->
                AgendaNavigation.open(date, "LIST")
                viewModel.setTab(1, resetIfReselected = false)
            },
            onOpenService = {
                serviceIndex = it
                sectionName = HomeSection.SERVICE.name
            },
            onOpenExams = { sectionName = HomeSection.EXAMS.name },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeDashboard(
    viewModel: MainViewModel,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    xuexitongModel: XuexitongViewModel,
    onOpenAgenda: (LocalDate) -> Unit,
    onOpenService: (Int) -> Unit,
    onOpenExams: () -> Unit,
) {
    val state = viewModel.collectMainPageState()
    val water by waterModel.state.collectAsStateWithLifecycle()
    val wash by washModel.state.collectAsStateWithLifecycle()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val electricityModel: ElectricityViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val electricity by electricityModel.state.collectAsStateWithLifecycle()
    val gradeModel: GradeViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val grades by gradeModel.state.collectAsStateWithLifecycle()
    val toolsModel: AcademicToolsViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val tools by toolsModel.state.collectAsStateWithLifecycle()
    val active = LocalPageActive.current
    val context = LocalContext.current
    var showNoticeCenter by rememberSaveable { mutableStateOf(false) }
    var showXuexitongLogin by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(state.openNoticesRequested) {
        if (state.openNoticesRequested) {
            showNoticeCenter = true
            viewModel.consumeOpenNotices()
        }
    }

    LaunchedEffect(active) {
        if (active) {
            waterModel.enter()
            washModel.enter()
            xuexitongModel.enter()
        }
    }

    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    val now by androidx.compose.runtime.produceState(
        initialValue = LocalDateTime.now(),
        active,
        lifecycleOwner,
    ) {
        if (!active) return@produceState
        lifecycleOwner.lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            value = LocalDateTime.now()
            while (true) {
                kotlinx.coroutines.delay(30_000)
                value = LocalDateTime.now()
            }
        }
    }

    val settings = state.settings
    val term = state.term ?: TermCalculator.autoTerm()
    val termStart = viewModel.termStartOf(settings, term)
    val today = now.toLocalDate()
    val week = TermCalculator.weekOf(termStart, today).coerceIn(1, settings.termWeeks)
    val periodTimes = remember(settings.periodTimesJson) { settings.periodTimes() }
    val courses = remember(state.schedule?.courses, settings.customCourses) {
        state.schedule?.courses.orEmpty() + settings.customCourses.map { it.toCourseBlock() }
    }
    val occurrences = remember(courses, settings.hiddenCourses, termStart, settings.termWeeks) {
        expandCourseDates(courses, settings.hiddenCourses, termStart, settings.termWeeks)
    }
    val todayCourses = occurrences[today].orEmpty()
    val next = remember(occurrences, periodTimes, now) { nextCourseAfter(occurrences, periodTimes, now) }
    val hour = now.hour
    val greeting = when (hour) {
        in 5..10 -> "早上好"
        in 11..13 -> "中午好"
        in 14..17 -> "下午好"
        else -> "晚上好"
    }
    val room = electricity.rooms.firstOrNull()
    val gpa = grades.snapshot?.gpa()

    Column(
        Modifier
            .fillMaxSize()
            .background(appBackground())
            .statusBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
            .padding(top = 10.dp, bottom = 118.dp),
    ) {
        Text(greeting, color = InkDark, fontSize = 36.sp, fontWeight = FontWeight.Bold)
        Text(
            "${today.monthValue}月${today.dayOfMonth}日 ${shortWeekday(today)} · 第 $week 周",
            color = InkGray,
            fontSize = 16.sp,
            modifier = Modifier.padding(top = 4.dp, bottom = 18.dp),
        )
        TodayCourseCard(
            todayCount = todayCourses.size,
            nextName = next?.course?.name,
            nextTime = next?.let { item ->
                periodTimes.getOrNull(item.course.startPeriod - 1)?.startText().orEmpty()
            }.orEmpty(),
            nextDay = next?.date?.let(::shortWeekday).orEmpty(),
            nextPlace = next?.course?.place.orEmpty(),
            week = week,
            onClick = { onOpenAgenda(if (todayCourses.isNotEmpty()) today else next?.date ?: today) },
        )
        Row(
            Modifier.fillMaxWidth().padding(top = 18.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            HomeMetricCard(
                title = "电费",
                icon = Icons.Outlined.Bolt,
                value = room?.remainingKwh?.let { "%.1f".format(it) } ?: "--",
                unit = if (room == null) "" else "度",
                subtitle = room?.roomName ?: "查看宿舍剩余电量",
                modifier = Modifier.weight(1f),
                onClick = { onOpenService(2) },
            )
            HomeMetricCard(
                title = "成绩",
                icon = Icons.Outlined.EmojiEvents,
                value = gpa?.let { "%.2f".format(it) } ?: "--",
                unit = "",
                subtitle = if (gpa == null) "绩点、学分与加权均分" else "绩点 · ${grades.snapshot?.totalCredits()?.let { "%.1f".format(it) }} 学分",
                modifier = Modifier.weight(1f),
                onClick = { context.startActivity(Intent(context, GradesActivity::class.java)) },
            )
        }
        HomeSectionTitle("校园服务")
        HomeListGroup {
            val waterSubtitle = water.device?.let { "${it.name} · 可启动" }
                ?: if (water.loggedIn) "选择常用饮水设备" else "登录后选择饮水设备"
            val freeWash = wash.devices.count { it.workStatus == 10 }
            val washSubtitle = when {
                wash.devices.isNotEmpty() -> "${wash.devices.first().orgName ?: "附近洗衣房"} · $freeWash 台空闲"
                wash.loggedIn -> "查看附近洗衣设备"
                else -> "登录后查看附近洗衣设备"
            }
            HomeListRow(Icons.Outlined.WaterDrop, "喝水", waterSubtitle, onClick = { onOpenService(0) })
            HorizontalDivider(Modifier.padding(start = 60.dp), color = Hairline)
            HomeListRow(Icons.Outlined.LocalLaundryService, "洗衣", washSubtitle, onClick = { onOpenService(1) }, divider = false)
        }
        HomeSectionTitle("学业")
        HomeListGroup {
            HomeListRow(
                Icons.Outlined.EventAvailable,
                "考试",
                when {
                    !tools.examsLoaded -> "查看考试安排"
                    tools.exams.isEmpty() -> "暂无安排"
                    else -> "${tools.exams.size} 场安排"
                },
                onClick = onOpenExams,
            )
            HorizontalDivider(Modifier.padding(start = 60.dp), color = Hairline)
            HomeListRow(
                Icons.Outlined.Notifications,
                "学习通",
                if (xuexitong.unreadCount > 0) "${xuexitong.unreadCount} 条待办" else "作业、通知与课表异动",
                onClick = { showNoticeCenter = true },
                divider = false,
            )
        }
    }
    if (showNoticeCenter) {
        NoticeCenterSheet(
            notices = xuexitong.notices,
            locallyReadIds = xuexitong.locallyReadIds,
            archivedIds = xuexitong.archivedIds,
            doneTaskKeys = xuexitong.doneTaskKeys,
            unreadCount = xuexitong.unreadCount,
            lastFetchAt = xuexitong.lastFetchAt,
            loggedIn = xuexitong.loggedIn,
            sessionExpired = xuexitong.sessionExpired,
            busy = xuexitong.busy,
            courses = courses,
            onDismiss = { showNoticeCenter = false },
            onRefresh = { xuexitongModel.refresh() },
            onMarkAllRead = { xuexitongModel.markAllRead() },
            onMarkRead = xuexitongModel::markRead,
            onArchive = xuexitongModel::archive,
            onUnarchive = xuexitongModel::unarchive,
            onArchiveRead = { xuexitongModel.archiveRead() },
            onTaskDone = { key, done -> xuexitongModel.setTaskDone(key, done) },
            onConnect = {
                showNoticeCenter = false
                showXuexitongLogin = true
            },
            onOpenChaoxing = { XuexitongLauncher.open(context) },
            now = System.currentTimeMillis(),
            onApplyChange = { showNoticeCenter = false },
        )
    }
    if (showXuexitongLogin) {
        ModalBottomSheet(
            onDismissRequest = { showXuexitongLogin = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = SheetColor,
        ) {
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp)) {
                XuexitongLogin(
                    state = xuexitong,
                    model = xuexitongModel,
                    showHeading = true,
                    submitLabel = if (xuexitong.sessionExpired) "重新登录学习通" else "登录学习通",
                )
                ServiceMessage(xuexitong.message, xuexitong.error)
            }
        }
    }
}

@Composable
private fun TodayCourseCard(
    todayCount: Int,
    nextName: String?,
    nextTime: String,
    nextDay: String,
    nextPlace: String,
    week: Int,
    onClick: () -> Unit,
) {
    Surface(
        color = CardWhite,
        shape = RoundedCornerShape(28.dp),
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick),
    ) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(58.dp).clip(CircleShape).background(BrandGreenSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.WbSunny, null, Modifier.size(30.dp), tint = BrandGreen)
            }
            Column(Modifier.padding(start = 16.dp).weight(1f)) {
                Text(
                    if (todayCount == 0) "今天没有课" else "今天有 $todayCount 节课",
                    color = InkDark,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    if (todayCount == 0) "第 $week 周 · 今日没有课程安排" else "第 $week 周 · 点按查看今日课程",
                    color = InkGray,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(top = 4.dp),
                )
                Text(
                    if (nextName == null) "本学期后续暂无课程" else "下节课 $nextDay $nextTime $nextName${if (nextPlace.isBlank()) "" else " · $nextPlace"}",
                    color = InkGray,
                    fontSize = 13.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun HomeMetricCard(
    title: String,
    icon: ImageVector,
    value: String,
    unit: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Surface(
        color = CardWhite,
        shape = RoundedCornerShape(26.dp),
        modifier = modifier.height(150.dp).clickable(onClick = onClick),
    ) {
        Column(Modifier.padding(15.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(34.dp).clip(CircleShape).background(BrandGreenSoft),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(icon, null, Modifier.size(19.dp), tint = BrandGreen)
                }
                Text(title, color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 9.dp))
            }
            Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 9.dp)) {
                Text(value, color = InkDark, fontSize = 31.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                if (unit.isNotBlank()) Text(unit, color = InkGray, fontSize = 14.sp, modifier = Modifier.padding(start = 4.dp, bottom = 3.dp))
            }
            Text(
                subtitle,
                color = InkGray,
                fontSize = 12.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

@Composable
private fun HomeSectionTitle(title: String) {
    Text(
        title,
        color = InkGray,
        fontSize = 15.sp,
        modifier = Modifier.padding(start = 4.dp, top = 16.dp, bottom = 8.dp),
    )
}

@Composable
private fun HomeListGroup(content: @Composable () -> Unit) {
    Surface(color = CardWhite, shape = RoundedCornerShape(26.dp), modifier = Modifier.fillMaxWidth()) {
        Column(content = { content() })
    }
}

@Composable
private fun HomeListRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    divider: Boolean = true,
) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(26.dp), tint = BrandGreen)
        Column(Modifier.padding(start = 14.dp).weight(1f)) {
            Text(title, color = InkDark, fontSize = 18.sp)
            Text(subtitle, color = InkGray, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
        }
        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkGray)
    }
}

@Composable
private fun HomeServicePage(
    index: Int,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    onBack: () -> Unit,
) {
    val title = when (index) {
        0 -> "喝水"
        1 -> "洗衣"
        else -> "电费"
    }
    Column(Modifier.fillMaxSize().background(appBackground()).statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 4.dp, end = 20.dp, top = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回首页", tint = InkDark)
            }
            Text(title, color = InkDark, fontSize = 30.sp, fontWeight = FontWeight.Bold)
        }
        Box(Modifier.weight(1f)) {
            when (index) {
                0 -> WaterScreen(waterModel, embedded = true)
                1 -> WashScreen(washModel, embedded = true)
                else -> {
                    val electricityModel: ElectricityViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
                    ElectricityScreen(electricityModel)
                }
            }
        }
    }
}

@Composable
private fun HomeExamsPage(
    viewModel: MainViewModel,
    onBack: () -> Unit,
) {
    val main = viewModel.collectMainPageState()
    val toolsModel: AcademicToolsViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val tools by toolsModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { toolsModel.loadExams() }
    SettingsTheme {
        SettingsPage("考试信息", onBack) {
            if (!main.loggedIn) {
                Text("请先在「我的」登录教务账号后再查看考试安排。", color = InkGray, fontSize = 13.sp, modifier = Modifier.padding(4.dp))
            }
            AcademicExamsPage(tools)
        }
    }
}

