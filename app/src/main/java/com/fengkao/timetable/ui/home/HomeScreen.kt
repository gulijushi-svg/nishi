package com.fengkao.timetable.ui.home

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.LocalLaundryService
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.MeetingRoom
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.WaterDrop
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.pickup.PickupGraph
import com.fengkao.timetable.data.pocket.PocketIdentity
import com.fengkao.timetable.ui.LocalHomeFullscreen
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.classroom.EmptyClassroomScreen
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.electricity.ElectricityScreen
import com.fengkao.timetable.ui.electricity.ElectricityViewModel
import com.fengkao.timetable.ui.grades.AcademicExamsPage
import com.fengkao.timetable.ui.grades.AcademicToolsViewModel
import com.fengkao.timetable.ui.grades.GradeViewModel
import com.fengkao.timetable.ui.grades.GradesActivity
import com.fengkao.timetable.ui.navigation.LocalPageActive
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.ui.pickup.ExpressHub
import com.fengkao.timetable.ui.pickup.PickupAccountScreen
import com.fengkao.timetable.ui.pocket.PocketHomeCard
import com.fengkao.timetable.ui.pocket.PocketScreen
import com.fengkao.timetable.ui.profile.SettingsPage
import com.fengkao.timetable.ui.profile.SettingsTheme
import com.fengkao.timetable.ui.schedule.AgendaNavigation
import com.fengkao.timetable.ui.schedule.expandCourseDates
import com.fengkao.timetable.ui.schedule.nextCourseAfter
import com.fengkao.timetable.ui.schedule.shortWeekday
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import com.fengkao.timetable.ui.theme.CampusHighlightInk
import com.fengkao.timetable.ui.theme.CampusHighlightMuted
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.theme.campusBackground
import com.fengkao.timetable.ui.theme.campusHighlight
import com.fengkao.timetable.ui.wash.WashScreen
import com.fengkao.timetable.ui.wash.WashViewModel
import com.fengkao.timetable.ui.water.ServiceMessage
import com.fengkao.timetable.ui.water.WaterScreen
import com.fengkao.timetable.ui.water.WaterViewModel
import com.fengkao.timetable.ui.xuexitong.NoticeCenterSheet
import com.fengkao.timetable.ui.xuexitong.XuexitongLauncher
import com.fengkao.timetable.ui.xuexitong.XuexitongLogin
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import java.time.LocalDate
import java.time.LocalDateTime
import kotlinx.coroutines.delay

private enum class HomeSection { HOME, SERVICE, EXAMS, POCKET, CLASSROOMS }

@Composable
fun HomeScreen(
    viewModel: MainViewModel,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    xuexitongModel: XuexitongViewModel,
    waterContent: @Composable () -> Unit = { WaterScreen(waterModel, embedded = true) },
) {
    var sectionName by rememberSaveable { mutableStateOf(HomeSection.HOME.name) }
    var serviceIndex by rememberSaveable { mutableIntStateOf(0) }
    val section = HomeSection.valueOf(sectionName)
    val scrollState = rememberScrollState()
    val page = viewModel.collectMainPageState(observeWeek = false)
    val setHomeFullscreen = LocalHomeFullscreen.current
    DisposableEffect(section) {
        val fullscreen = section == HomeSection.POCKET
        setHomeFullscreen(fullscreen)
        onDispose {
            if (fullscreen) setHomeFullscreen(false)
        }
    }
    LaunchedEffect(page.pendingPocketActivityId) {
        if (page.pendingPocketActivityId != null) sectionName = HomeSection.POCKET.name
    }
    BackHandler(enabled = LocalPageActive.current && section != HomeSection.HOME) {
        sectionName = HomeSection.HOME.name
    }
    when (section) {
        HomeSection.SERVICE -> HomeServicePage(
            index = serviceIndex,
            washModel = washModel,
            waterContent = waterContent,
            onBack = { sectionName = HomeSection.HOME.name },
        )
        HomeSection.EXAMS -> HomeExamsPage(
            viewModel = viewModel,
            onBack = { sectionName = HomeSection.HOME.name },
        )
        HomeSection.POCKET -> PocketScreen(
            studentId = PocketIdentity.academicStudentId(page.schedule?.student?.studentId, page.settings.account),
            requestedActivityId = page.pendingPocketActivityId,
            onActivityOpened = viewModel::consumePocketActivity,
            onBack = { sectionName = HomeSection.HOME.name },
        )
        HomeSection.CLASSROOMS -> EmptyClassroomScreen(
            onBack = { sectionName = HomeSection.HOME.name },
            onOpenLogin = {
                sectionName = HomeSection.HOME.name
                viewModel.setTab(3)
            },
        )
        HomeSection.HOME -> HomeDashboard(
            viewModel = viewModel,
            waterModel = waterModel,
            washModel = washModel,
            xuexitongModel = xuexitongModel,
            scrollState = scrollState,
            onOpenAgenda = { date ->
                AgendaNavigation.open(date, "LIST")
                viewModel.setTab(1)
            },
            onOpenService = {
                serviceIndex = it
                sectionName = HomeSection.SERVICE.name
            },
            onOpenExams = { sectionName = HomeSection.EXAMS.name },
            onOpenPocket = { sectionName = HomeSection.POCKET.name },
            onOpenClassrooms = { sectionName = HomeSection.CLASSROOMS.name },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun HomeDashboard(
    viewModel: MainViewModel,
    waterModel: WaterViewModel,
    washModel: WashViewModel,
    xuexitongModel: XuexitongViewModel,
    scrollState: ScrollState,
    onOpenAgenda: (LocalDate) -> Unit,
    onOpenService: (Int) -> Unit,
    onOpenExams: () -> Unit,
    onOpenPocket: () -> Unit,
    onOpenClassrooms: () -> Unit,
) {
    val state = viewModel.collectMainPageState(observeWeek = false)
    val water by waterModel.state.collectAsStateWithLifecycle()
    val wash by washModel.state.collectAsStateWithLifecycle()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val electricityModel: ElectricityViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
    val electricity by electricityModel.state.collectAsStateWithLifecycle()
    val expressConnected = PickupGraph.session.credentials.collectAsStateWithLifecycle().value.size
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

    LaunchedEffect(xuexitong.loggedIn, xuexitong.sessionExpired) {
        if (xuexitong.loggedIn && !xuexitong.sessionExpired) showXuexitongLogin = false
    }

    LaunchedEffect(active) {
        if (active) {
            waterModel.enter()
            washModel.enter()
            xuexitongModel.enter()
            if (state.loggedIn && !tools.examsLoaded) toolsModel.loadExams()
        }
    }

    val now by produceState(LocalDateTime.now(com.fengkao.timetable.data.TermCalculator.campusZone), active) {
        if (!active) return@produceState
        while (true) {
            value = LocalDateTime.now(com.fengkao.timetable.data.TermCalculator.campusZone)
            delay(30_000)
        }
    }
    val settings = state.settings
    val today = now.toLocalDate()
    val term = state.term ?: TermCalculator.autoTerm(today)
    val termStart = viewModel.termStartOf(settings, term)
    val week = TermCalculator.weekOf(termStart, today).takeIf {
        !today.isBefore(termStart) && it <= settings.termWeeks
    }
    val periodTimes = remember(settings.periodTimesJson) { settings.periodTimes() }
    val courses = remember(state.schedule?.courses, settings.customCourses) {
        state.schedule?.courses.orEmpty() + settings.customCourses.map { it.toCourseBlock() }
    }
    val occurrences = remember(courses, settings.hiddenCourses, termStart, settings.termWeeks) {
        expandCourseDates(courses, settings.hiddenCourses, termStart, settings.termWeeks)
    }
    val todayCourses = occurrences[today].orEmpty()
    val current = currentHomeCourse(todayCourses, periodTimes, now.toLocalTime())
    val next = remember(occurrences, periodTimes, now) { nextCourseAfter(occurrences, periodTimes, now) }
    val greeting = when (now.hour) {
        in 5..10 -> "早上好"
        in 11..13 -> "中午好"
        in 14..17 -> "下午好"
        else -> "晚上好"
    }
    val room = electricity.rooms.firstOrNull()
    val gradeSummary = grades.snapshot?.let { snapshot ->
        snapshot.gpa()?.let { gpa -> "%.2f".format(gpa) to "绩点 · %.1f 学分".format(snapshot.totalCredits()) }
    }
    val date = "${today.monthValue}月${today.dayOfMonth}日 · ${shortWeekday(today)}"
    val studentId = PocketIdentity.academicStudentId(state.schedule?.student?.studentId, settings.account)

    Box(
        Modifier.fillMaxSize().background(campusBackground()).statusBarsPadding(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            Modifier.widthIn(max = 600.dp).fillMaxSize().verticalScroll(scrollState)
                .padding(horizontal = 20.dp).padding(top = 20.dp, bottom = bottomBarClearance()),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    greeting,
                    color = InkDark,
                    fontSize = 30.sp,
                    lineHeight = 37.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.semantics { heading() },
                )
                Text(if (week == null) date else "$date · 第 $week 周", color = InkMid, fontSize = 14.sp)
            }
            TodayCourseCard(
                todayTitle = homeDayTitle(
                    count = todayCourses.size,
                    hasTimetable = state.schedule != null || settings.customCourses.isNotEmpty(),
                    syncing = state.syncing || state.backgroundSyncing,
                ),
                currentName = current?.name,
                currentDetails = current?.let { homeCourseDetails(it, today, today, periodTimes) },
                nextName = next?.course?.name,
                nextDetails = next?.let { homeCourseDetails(it.course, it.date, today, periodTimes) },
                onToday = { onOpenAgenda(today) },
                onNext = { onOpenAgenda(next?.date ?: today) },
            )
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "快捷入口",
                    color = InkDark,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.semantics { heading() },
                )
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val columns = homeShortcutColumns(maxWidth.value, LocalDensity.current.fontScale)
                    // FlowRow 按最小内在宽度预估等高行。保留列宽，避免三字标题被按单字折行计算。
                    val minCardWidth = if (columns == 1) maxWidth else (maxWidth - 12.dp) / 2
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        maxItemsInEachRow = columns,
                    ) {
                        val card = Modifier.weight(1f).widthIn(min = minCardWidth).fillMaxRowHeight()
                        HomeShortcut(
                            title = "成绩",
                            icon = Icons.Outlined.EmojiEvents,
                            value = gradeSummary?.first,
                            subtitle = gradeSummary?.second ?: "查看绩点与学分",
                            modifier = card,
                            onClick = { context.startActivity(Intent(context, GradesActivity::class.java)) },
                        )
                        HomeShortcut(
                            title = "考试",
                            icon = Icons.Outlined.EventAvailable,
                            subtitle = when {
                                tools.exams.isNotEmpty() -> "${tools.exams.size} 场安排"
                                tools.examsLoaded -> "暂无考试安排"
                                !state.loggedIn -> "登录后查看"
                                else -> "查看考试安排"
                            },
                            modifier = card,
                            onClick = onOpenExams,
                        )
                        HomeShortcut(
                            title = "空教室",
                            icon = Icons.Outlined.MeetingRoom,
                            subtitle = if (!state.loggedIn) "登录后查自习室" else "按教学楼查空闲教室",
                            modifier = card,
                            onClick = onOpenClassrooms,
                        )
                        HomeShortcut(
                            title = "喝水",
                            icon = Icons.Outlined.WaterDrop,
                            subtitle = when {
                                !water.loggedIn -> "登录后查看饮水机"
                                water.refreshFailed -> "设备状态待刷新"
                                else -> water.device?.name?.takeIf(String::isNotBlank) ?: "绑定校园饮水机"
                            },
                            modifier = card,
                            onClick = { onOpenService(0) },
                        )
                        HomeShortcut(
                            title = "洗衣",
                            icon = Icons.Outlined.LocalLaundryService,
                            subtitle = when {
                                !wash.loggedIn -> "登录后查看洗衣机"
                                wash.loadingDevices -> "正在查询设备"
                                wash.error -> "设备状态待核实"
                                wash.devices.isEmpty() -> "查看校园洗衣机"
                                else -> {
                                    val free = wash.devices.count { it.workStatus == 10 && it.goodsId !in wash.running }
                                    "最近设备 · $free 台空闲"
                                }
                            },
                            modifier = card,
                            onClick = { onOpenService(1) },
                        )
                        HomeShortcut(
                            title = "电费",
                            icon = Icons.Outlined.Bolt,
                            value = room?.remainingKwh?.let { "%.1f 度".format(it) },
                            subtitle = when {
                                room == null -> "查看宿舍电量"
                                electricity.offline -> "缓存 · ${room.roomName}"
                                !room.isPoweredOn -> "已断电 · ${room.roomName}"
                                room.remainingKwh < electricity.threshold -> "电量偏低 · ${room.roomName}"
                                else -> room.roomName
                            },
                            modifier = card,
                            onClick = { onOpenService(2) },
                        )
                        HomeShortcut(
                            title = "快递",
                            icon = Icons.Outlined.LocalShipping,
                            subtitle = if (expressConnected == 0) "登录后查看取件码" else "已连接 $expressConnected 个平台",
                            modifier = card,
                            onClick = { onOpenService(3) },
                        )
                        HomeShortcut(
                            title = "学习通",
                            icon = Icons.Outlined.Notifications,
                            subtitle = when {
                                xuexitong.sessionExpired -> "登录已失效，点此重连"
                                xuexitong.unreadCount > 0 -> "${xuexitong.unreadCount} 条未读通知"
                                else -> "作业与通知"
                            },
                            modifier = card,
                            onClick = { showNoticeCenter = true },
                        )
                    }
                }
            }
            PocketHomeCard(studentId, onOpenPocket)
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
            now = remember(now) { now.atZone(TermCalculator.campusZone).toInstant().toEpochMilli() },
            onApplyChange = { change ->
                AgendaNavigation.pendingChange = change
                AgendaNavigation.open(change.toDate ?: today, "WEEK")
                showNoticeCenter = false
                viewModel.setTab(1)
            },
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
    todayTitle: String,
    currentName: String?,
    currentDetails: String?,
    nextName: String?,
    nextDetails: String?,
    onToday: () -> Unit,
    onNext: () -> Unit,
) {
    val ink = if (IsDark) Color(0xFFEAF2FF) else CampusHighlightInk
    val muted = if (IsDark) Color(0xFFBCD3F2) else CampusHighlightMuted
    val background = if (IsDark) {
        Brush.horizontalGradient(listOf(Color(0xFF25466F), Color(0xFF193455)))
    } else campusHighlight()
    Surface(
        color = Color.Transparent,
        shape = RoundedCornerShape(25.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            Modifier.background(background).drawBehind {
                val center = Offset(size.width - 20.dp.toPx(), 12.dp.toPx())
                for (radius in 36..78 step 21) {
                    drawCircle(ink.copy(alpha = 0.08f), radius.dp.toPx(), center, style = Stroke(1.dp.toPx()))
                }
            }.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(
                Modifier.fillMaxWidth().clickable(onClickLabel = "查看今天的日程", role = Role.Button, onClick = onToday)
                    .heightIn(min = 48.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(42.dp).background(ink.copy(alpha = 0.10f), RoundedCornerShape(14.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Outlined.CalendarMonth, null, Modifier.size(23.dp), tint = ink)
                    }
                    Text(
                        todayTitle,
                        modifier = Modifier.weight(1f),
                        color = ink,
                        fontSize = 22.sp,
                        lineHeight = 29.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = ink)
                }
                if (currentName != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("正在上课 · $currentName", color = ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                        if (currentDetails != null) Text(currentDetails, color = muted, fontSize = 13.sp)
                    }
                }
            }
            if (nextName != null) {
                HorizontalDivider(color = ink.copy(alpha = 0.15f))
                Column(
                    Modifier.fillMaxWidth().clickable(onClickLabel = "查看下节课的日程", role = Role.Button, onClick = onNext)
                        .heightIn(min = 48.dp),
                    verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                ) {
                    Text("下节课 · $nextName", color = ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    if (nextDetails != null) Text(nextDetails, color = muted, fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
private fun HomeShortcut(
    title: String,
    icon: ImageVector,
    subtitle: String,
    modifier: Modifier = Modifier,
    value: String? = null,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        color = CampusCard,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, CampusCardEdge),
        modifier = modifier.heightIn(min = 108.dp).semantics { role = Role.Button },
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(32.dp).background(BrandGreenSoft, RoundedCornerShape(10.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(icon, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onPrimaryContainer)
                }
                Text(title, Modifier.weight(1f), color = InkDark, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, Modifier.size(16.dp), tint = InkMid)
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (value != null) Text(value, color = InkDark, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                Text(subtitle, color = InkMid, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
internal fun HomeServicePage(
    index: Int,
    washModel: WashViewModel,
    onBack: () -> Unit,
    waterContent: @Composable () -> Unit,
) {
    var accountPlatform by rememberSaveable { mutableStateOf<Platform?>(null) }
    var showIdentity by rememberSaveable { mutableStateOf(false) }
    val manageExpress = accountPlatform != null
    val expressState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    BackHandler(enabled = manageExpress && LocalPageActive.current) { accountPlatform = null }
    val title = when {
        manageExpress -> "快递账号"
        index == 0 -> "喝水"
        index == 1 -> "洗衣"
        index == 2 -> "电费"
        else -> "快递"
    }
    Column(
        Modifier.fillMaxSize().background(if (index == 0 && !manageExpress) campusBackground() else appBackground()).statusBarsPadding(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, end = 20.dp, top = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = if (manageExpress) ({ accountPlatform = null }) else onBack) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, if (manageExpress) "返回快递" else "返回首页", tint = InkDark)
            }
            Text(title, color = InkDark, fontSize = 25.sp, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
        }
        Box(Modifier.weight(1f)) {
            if (manageExpress) {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                        .padding(horizontal = 20.dp)
                        .padding(bottom = bottomBarClearance()),
                ) {
                    PickupAccountScreen(
                        initialPlatform = accountPlatform ?: Platform.TAOBAO,
                        onShowCainiao = { showIdentity = true; accountPlatform = null },
                    )
                }
            } else when (index) {
                0 -> waterContent()
                1 -> WashScreen(washModel, embedded = true)
                2 -> {
                    val electricityModel: ElectricityViewModel = viewModel()
                    ElectricityScreen(electricityModel)
                }
                else -> expressState.SaveableStateProvider("express") {
                    ExpressHub(
                        embedded = true, onOpenAccounts = { accountPlatform = it },
                        showIdentity = showIdentity, onShowIdentity = { showIdentity = it },
                    )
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

