package com.fengkao.timetable.ui.schedule

import android.widget.Toast
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Checkroom
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Today
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.LocationCity
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.Notes
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import com.fengkao.timetable.ui.theme.bottomBarClearance
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CampusCardEdge
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import com.fengkao.timetable.ui.profile.LearningImportDialog
import kotlinx.coroutines.launch
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.CourseNote
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.LocalArrangeMode
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.navigation.LocalPageActive
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import com.fengkao.timetable.ui.glass.GlassElevation
import com.fengkao.timetable.ui.glass.liquidGlassSurface
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.GlassControlColor
import com.fengkao.timetable.ui.theme.GlassEdge
import com.fengkao.timetable.ui.theme.GlassSelectedColor
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.GlassSurfaceColor
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.theme.brandGradient
import com.fengkao.timetable.ui.theme.CoursePalette
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.ui.theme.paletteMapForCourses
import com.fengkao.timetable.ui.water.ServiceMessage
import com.fengkao.timetable.ui.xuexitong.NextClassUi
import com.fengkao.timetable.ui.xuexitong.NoticeCenterSheet
import com.fengkao.timetable.ui.xuexitong.SmartNoticeCard
import com.fengkao.timetable.ui.xuexitong.XuexitongLauncher
import com.fengkao.timetable.ui.xuexitong.XuexitongLogin
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import com.kyant.backdrop.Backdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import java.time.LocalDate
import java.time.LocalTime

private val DAY_NAMES = listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")

// 学期/周次选框 chip 配色（浅/暗自适应，保证深色下可读）
private val ChipBg get() = if (IsDark) Color(0xFF3A3A42) else Color(0xFFEFF0F3)
private val ChipSelBg get() = if (IsDark) Color(0xFF2E5AAC) else Color(0xFFD8E2FF)
private val ChipText get() = if (IsDark) Color(0xFFE6E6ED) else Color(0xFF3C3C43)
private val ChipSelText get() = if (IsDark) Color(0xFFFFFFFF) else Color(0xFF0B2666)

private fun periodRangeText(pts: List<PeriodTime>, s: Int, e: Int): String {
    val st = pts.getOrNull(s - 1)?.startText() ?: "--:--"
    val en = pts.getOrNull(e - 1)?.endText() ?: "--:--"
    return "$st – $en"
}

/** 单节写「第3节」，连堂写「3-5节」：手动加的课常常只有一节，写 3-3 节读起来很怪。 */
private fun periodSpanText(start: Int, end: Int): String =
    if (end <= start) "第${start}节" else "${start}-${end}节"

/** 卡片仅顶部两角圆角，左右与底边铺满屏幕 */
private val CardTopShape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ScheduleScreen(
    viewModel: MainViewModel,
    xuexitongModel: XuexitongViewModel,
    embedded: Boolean = false,
    focusedDate: LocalDate? = null,
    noticeTick: Int = 0,
    addTick: Int = 0,
    weekSheetTick: Int = 0,
) {
    val state = viewModel.collectMainPageState()
    val xuexitong by xuexitongModel.state.collectAsStateWithLifecycle()
    val active = LocalPageActive.current
    val context = LocalContext.current

    var showWeekSheet by remember { mutableStateOf(false) }
    var showSearch by remember { mutableStateOf(false) }
    var confirmLogout by remember { mutableStateOf(false) }
    var showPlusSheet by remember { mutableStateOf(false) }
    var confirmLearningImport by remember { mutableStateOf(false) }
    val refreshScope = rememberCoroutineScope()
    // 画布排课模式：复用主课表本身做编辑器（不是再弹一个填表抽屉）
    var arrange by remember { mutableStateOf<ArrangeState?>(null) }
    // 排课模式下让底栏让位，否则液态玻璃底栏会压住底部表单
    val setArrangeMode = LocalArrangeMode.current
    LaunchedEffect(arrange != null) { setArrangeMode(arrange != null) }
    androidx.compose.runtime.DisposableEffect(Unit) {
        onDispose { setArrangeMode(false) }
    }
    var showNoticeCenter by remember { mutableStateOf(false) }
    var showXuexitongLogin by remember { mutableStateOf(false) }
    var detailCourse by remember { mutableStateOf<CourseBlock?>(null) }
    // 「改课表」预填：从课表异动卡把新时间/地点带进添加课程表单，用户确认后才落库

    LaunchedEffect(active) { if (active) xuexitongModel.enter() }
    LaunchedEffect(state.openNoticesRequested) {
        if (state.openNoticesRequested) {
            showNoticeCenter = true
            viewModel.consumeOpenNotices()
        }
    }
    LaunchedEffect(xuexitong.loggedIn, xuexitong.sessionExpired) {
        if (xuexitong.loggedIn && !xuexitong.sessionExpired) showXuexitongLogin = false
    }

    val settings = state.settings
    val term = state.term ?: TermCalculator.autoTerm()
    val termStart = viewModel.termStartOf(settings, term)
    val periodTimes = remember(settings.periodTimesJson) { settings.periodTimes() }
    // 教务课表 + 用户手动添加课程（本地）合并展示
    val courses = remember(state.schedule?.courses, settings.customCourses) {
        (state.schedule?.courses.orEmpty()) + settings.customCourses.map { it.toCourseBlock() }
    }
    LaunchedEffect(embedded, AgendaNavigation.pendingChange) {
        if (embedded) AgendaNavigation.pendingChange?.let { change ->
            change.toDate?.let { date ->
                viewModel.selectWeek(TermCalculator.weekOf(termStart, date).coerceIn(1, settings.termWeeks))
            }
            arrange = buildArrangeState(change, courses, settings.termWeeks, termStart)
            AgendaNavigation.pendingChange = null
        }
    }
    val paletteMap = remember(courses) { paletteMapForCourses(courses) }
    val weekIndex = remember(courses, settings.hiddenCourses, settings.termWeeks) {
        indexCoursesByWeek(courses, settings.hiddenCourses, settings.termWeeks)
    }
    val periodCount = remember(periodTimes, courses) {
        maxOf(periodTimes.size, courses.maxOfOrNull { it.endPeriod } ?: 0).coerceIn(8, 16)
    }
    LaunchedEffect(noticeTick) { if (noticeTick > 0) showNoticeCenter = true }
    LaunchedEffect(addTick) {
        if (addTick > 0) arrange = buildArrangeState(null, courses, settings.termWeeks, termStart)
    }
    LaunchedEffect(weekSheetTick) { if (weekSheetTick > 0) showWeekSheet = true }
    val today = TermCalculator.today()
    val onCourseClick = remember { { course: CourseBlock -> if (arrange == null) detailCourse = course } }

    // 桌面 Widget 深链：点击 Widget 课程 → 打开对应课程详情（嵌入日程页时由 AgendaScreen 统一消费，避免叠两层弹窗）
    LaunchedEffect(embedded, state.widgetCourseKey) {
        if (embedded) return@LaunchedEffect
        val key = state.widgetCourseKey ?: return@LaunchedEffect
        viewModel.consumeWidgetCourseKey()
        courses.firstOrNull { it.stableKey == key }?.let { detailCourse = it }
    }

    // 笔记提醒通知深链：点通知 → 打开对应课程详情，看笔记
    LaunchedEffect(embedded, state.noteCourseRequested) {
        if (embedded) return@LaunchedEffect
        val name = state.noteCourseRequested ?: return@LaunchedEffect
        viewModel.consumeNoteCourseRequest()
        courses.firstOrNull { it.name == name }?.let { detailCourse = it }
    }

    // 课程笔记一次载入常驻：几十条的小文件，进详情页再读会有可见的空白闪一下
    LaunchedEffect(Unit) {
        if (!state.courseNotesLoaded) viewModel.loadCourseNotes()
    }

    // 卡片内容的折射源（与底栏完全同机制）
    val scheduleBackdrop = rememberLayerBackdrop()

    // 一级信息：正在上 / 下一节课状态（每 30 秒刷新；嵌入模式不渲染智能卡，无需空跑定时器）
    val tickActive = active && !embedded
    val nowClock by produceState(initialValue = LocalTime.now(com.fengkao.timetable.data.TermCalculator.campusZone), tickActive) {
        if (!tickActive) return@produceState
        value = LocalTime.now(com.fengkao.timetable.data.TermCalculator.campusZone)
        while (true) {
            kotlinx.coroutines.delay(30_000)
            value = LocalTime.now(com.fengkao.timetable.data.TermCalculator.campusZone)
        }
    }
    // 待办倒计时也要跟着走：「还剩 3 小时」不能停在打开页面的那一刻
    val nowMillis by produceState(initialValue = System.currentTimeMillis(), tickActive) {
        if (!tickActive) return@produceState
        value = System.currentTimeMillis()
        while (true) {
            kotlinx.coroutines.delay(60_000)
            value = System.currentTimeMillis()
        }
    }
    val courseStatus = remember(nowClock, courses, settings.hiddenCourses, today, termStart, settings.termWeeks, periodTimes) {
        computeCourseStatus(
            courses = courses,
            hidden = settings.hiddenCourses,
            today = today,
            now = nowClock,
            termStart = termStart,
            termWeeks = settings.termWeeks,
            pts = periodTimes,
        )
    }
    val nextClassUi = courseStatus?.let {
        NextClassUi(
            statusTitle = it.title,
            courseName = it.name,
            timeText = it.timeText,
            place = it.place,
            startTime = it.timeText.substringBefore("–").substringBefore("-").trim(),
            teacher = it.teacher,
            dayPeriod = it.dayPeriod,
            autoFocus = it.autoFocus,
        )
    }

    Column(
        Modifier
            .fillMaxSize()
            .then(if (embedded) Modifier else Modifier.background(appBackground()).statusBarsPadding())
    ) {
        if (arrange != null) {
            ArrangeTopBar(onExit = { arrange = null })
        } else if (!embedded) {
        Spacer(Modifier.height(10.dp))

        // ---- 智能双模卡片：学习通通知 / 临近上课 ----

        Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            SmartNoticeCard(
                notices = xuexitong.notices,
                locallyReadIds = xuexitong.locallyReadIds,
                unreadCount = xuexitong.unreadCount,
                loggedIn = xuexitong.loggedIn,
                sessionExpired = xuexitong.sessionExpired,
                lastFetchAt = xuexitong.lastFetchAt,
                courses = courses,
                nextClass = nextClassUi,
                tasks = xuexitong.tasks,
                now = nowMillis,
                changesCount = xuexitong.changes.size,
                // 与底栏同一套 backdrop：卡片边缘的折射反射课表内容
                backdrop = scheduleBackdrop,
                onOpenCenter = { showNoticeCenter = true },
                onConnect = { showXuexitongLogin = true },
            )
        }

        // ---- 周次上下文（仅独立课表页；日程里的周课表用顶部那一组箭头） ----
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "第 ${state.week} 周",
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = InkDark,
                maxLines = 1,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { showWeekSheet = true }
                    .padding(horizontal = 4.dp, vertical = 2.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                term.label,
                Modifier.weight(1f),
                fontSize = 11.sp,
                color = InkGray,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            GlassCircleButton(Icons.Filled.Add, "添加", scheduleBackdrop) { showPlusSheet = true }
        }
        }

        val browsing = embedded && arrange == null
        Box(Modifier.weight(1f).then(if (embedded && !browsing) Modifier.padding(horizontal = 10.dp) else Modifier)) {
            if (browsing) {
                WeekBrowseGrid(
                    weekStart = TermCalculator.weekStart(termStart, state.week),
                    courses = weekIndex.courses(state.week),
                    periodTimes = periodTimes,
                    periodCount = periodCount,
                    focusedDate = focusedDate ?: today,
                    today = today,
                    paletteMap = paletteMap,
                    nameOverrides = settings.nameOverrides,
                    onCourseClick = onCourseClick,
                    onWeekSwipe = { delta -> viewModel.changeWeek(delta) },
                )
            } else {
            val gridShape = if (embedded) RoundedCornerShape(18.dp) else CardTopShape
            Column(
                Modifier
                    .fillMaxSize()
                    .background(if (embedded) CampusCard else GlassSurfaceColor, gridShape)
                    .border(1.dp, if (embedded) CampusCardEdge else GlassEdge, gridShape)
                    .clip(gridShape)
                    .then(
                        if (arrange == null) Modifier.pointerDragWeekSwitch { delta -> viewModel.changeWeek(delta) }
                        else Modifier
                    )
            ) {
                WeekGrid(
                    week = state.week,
                    hiddenCourses = settings.hiddenCourses,
                    periodTimes = periodTimes,
                    showWeekend = settings.showWeekend,
                    courses = courses,
                    paletteMap = paletteMap,
                    termStart = termStart,
                    today = today,
                    draft = arrange?.let { a ->
                        GridDraft(
                            slots = a.slots,
                            activeIndex = a.activeIndex,
                            conflictIndexes = a.conflictIndexes,
                            label = a.name,
                            place = a.place,
                            onGesture = a::onGesture,
                        )
                    },
                    onCourseClick = onCourseClick,
                )
            }
            }
        }

        // 底部精简表单：只填"课程信息"，时间已经在上面拖好了
        arrange?.let { a ->
            ArrangePanel(
                state = a,
                periodTimes = periodTimes,
                onCancel = { arrange = null },
                onSave = {
                    a.build().forEach { viewModel.addCustomCourse(it) }
                    arrange = null
                    val label = a.name.trim()
                    Toast.makeText(context, "已排入课表：$label", Toast.LENGTH_SHORT).show()
                },
            )
        }
    }

    // ---- 学习通通知中心抽屉 ----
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
            now = nowMillis,
            onApplyChange = { change ->
                showNoticeCenter = false
                change.toDate?.let { date ->
                    viewModel.selectWeek(TermCalculator.weekOf(termStart, date).coerceIn(1, settings.termWeeks))
                }
                // 直接进画布排课：调课通知的新时间会作为幽灵块涂在课表上，保存前仍由用户确认
                arrange = buildArrangeState(change, courses, settings.termWeeks, termStart)
            },
        )
    }

    // ---- 学习通登录 ----
    if (confirmLearningImport) {
        LearningImportDialog(
            busy = state.syncing || state.loginBusy || state.firstFetchActive || state.backgroundSyncing || xuexitong.busy,
            onDismiss = { confirmLearningImport = false },
            onImport = viewModel::importXuexitongSchedule,
            onReauthenticate = if (xuexitong.loggedIn && !xuexitong.sessionExpired) null else ({ showXuexitongLogin = true }),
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

    // ---- "+" 面板 ----
    if (showPlusSheet) {
        ModalBottomSheet(
            onDismissRequest = { showPlusSheet = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = SheetColor,
        ) {
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 28.dp)) {
                Text("更多操作", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = InkDark)
                Spacer(Modifier.height(8.dp))
                PlusAction(Icons.Outlined.Checkroom, "添加课程") {
                    showPlusSheet = false
                    arrange = buildArrangeState(null, courses, settings.termWeeks, termStart)
                }
                PlusAction(Icons.Filled.Search, "搜索课程") { showPlusSheet = false; showSearch = true }
                PlusAction(Icons.Outlined.CalendarMonth, "切换学期 / 周次") { showPlusSheet = false; showWeekSheet = true }
                PlusAction(Icons.Filled.Refresh, "立即刷新") {
                    showPlusSheet = false
                    refreshScope.launch {
                        if (!viewModel.tryAcademicRefresh()) {
                            if (xuexitong.loggedIn && !xuexitong.sessionExpired) confirmLearningImport = true
                            else showXuexitongLogin = true
                        }
                    }
                }
                PlusAction(Icons.Filled.Today, "回到本周") { showPlusSheet = false; viewModel.jumpToday() }
                HorizontalDivider(color = Color(0xFFE0E0E0))
                PlusAction(Icons.AutoMirrored.Outlined.Logout, "退出登录", tint = Color(0xFFD64541)) {
                    showPlusSheet = false
                    confirmLogout = true
                }
            }
        }
    }

    if (confirmLogout) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("确认退出当前用户？") },
            text = { Text(com.fengkao.timetable.ui.LOGOUT_EFFECTS) },
            confirmButton = {
                TextButton(enabled = !state.syncing && !state.signingOut, onClick = {
                    confirmLogout = false
                    viewModel.logout()
                }) { Text("退出") }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("取消") } },
        )
    }

    // ---- 学期 / 周次选择 ----
    if (showWeekSheet) {
        ModalBottomSheet(
            onDismissRequest = { showWeekSheet = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = SheetColor,
        ) {
            Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 28.dp)) {
                Text(term.label, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = InkDark)
                Spacer(Modifier.height(4.dp))
                Text("学期", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkDark)
                Spacer(Modifier.height(10.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    TermCalculator.selectableTerms(term).forEach { t ->
                        FilterChip(
                            selected = t == term,
                            onClick = {
                                viewModel.selectTerm(t)
                                showWeekSheet = false
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                containerColor = ChipBg,
                                selectedContainerColor = ChipSelBg,
                                labelColor = ChipText,
                                selectedLabelColor = ChipSelText,
                            ),
                            label = { Text("${t.xnm}-${(t.xnm + 1) % 100} 第${t.term}学期") },
                        )
                    }
                }

                Spacer(Modifier.height(18.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("周次", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkDark)
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = {
                        viewModel.jumpToday()
                        showWeekSheet = false
                    }) { Text("回到本周", color = BrandInk) }
                }
                val realWeek = TermCalculator.weekOf(termStart, today)
                if (today.isBefore(termStart) || realWeek > settings.termWeeks) {
                    Text(
                        if (today.isBefore(termStart)) "本学期尚未开始" else "本学期已结束（共 ${settings.termWeeks} 周）",
                        fontSize = 12.sp,
                        color = InkGray,
                    )
                    Spacer(Modifier.height(8.dp))
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (w in 1..settings.termWeeks) {
                        FilterChip(
                            selected = w == state.week,
                            onClick = {
                                viewModel.selectWeek(w)
                                showWeekSheet = false
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                containerColor = ChipBg,
                                selectedContainerColor = ChipSelBg,
                                labelColor = ChipText,
                                selectedLabelColor = ChipSelText,
                            ),
                            label = {
                                Text(if (w == realWeek && !today.isBefore(termStart)) "本周($w)" else "$w")
                            },
                        )
                    }
                }
            }
        }
    }

    // ---- 搜索 ----
    if (showSearch) {
        SearchSheet(
            courses = courses,
            paletteMap = paletteMap,
            periodTimes = periodTimes,
            onDismiss = { showSearch = false },
            onPick = {
                showSearch = false
                detailCourse = it
            },
        )
    }

    // ---- 添加课程（可带「课表异动」预填） ----

    // ---- 课程详情 ----
    detailCourse?.let { course ->
        var noteEditor by remember(course.stableKey) { mutableStateOf<CourseNote?>(null) }
        var noteEditorOpen by remember(course.stableKey) { mutableStateOf(false) }
        // 查看与编辑分两层：点笔记先看（大图/全文），要改再点笔进编辑器
        var noteView by remember(course.stableKey) { mutableStateOf<CourseNote?>(null) }
        val courseNotes = state.courseNotes.filter { it.course == course.name }
        // 详情页在「查看/编辑」开着时收起：两层 BottomSheet 叠在一起，下层卡片会透上来，
        // 看起来像渲染错位；关掉上层（保存/返回）详情页会原样回来
        if (!noteEditorOpen && noteView == null) {
            CourseDetailSheet(
                course = course,
                periodTimes = periodTimes,
                notes = courseNotes,
                onDismiss = { detailCourse = null },
                onAddNote = {
                    noteEditor = null
                    noteEditorOpen = true
                },
                onOpenNote = { noteView = it },
                onToggleNoteDone = { viewModel.setCourseNoteDone(it.id, !it.done) },
                onHide = {
                    viewModel.toggleCourseHidden(course.stableKey)
                    detailCourse = null
                },
            )
        }
        noteView?.let { viewed ->
            // 笔记可能刚被删除或改了勾选状态，永远按 id 取最新一份
            val live = state.courseNotes.firstOrNull { it.id == viewed.id } ?: viewed
            NoteViewSheet(
                courseName = course.name,
                note = live,
                onDismiss = { noteView = null },
                onEdit = {
                    noteEditor = live
                    noteView = null
                    noteEditorOpen = true
                },
                onDelete = {
                    viewModel.deleteCourseNote(live.id)
                    noteView = null
                },
            )
        }
        if (noteEditorOpen) {
            NoteEditorSheet(
                courseName = course.name,
                existing = noteEditor,
                onDismiss = { noteEditorOpen = false },
                onSave = viewModel::saveCourseNote,
                onDelete = {
                    viewModel.deleteCourseNote(it)
                    noteEditorOpen = false
                },
                onImportImage = { bytes -> viewModel.importNoteImage(bytes) },
            )
        }
    }
}

// ---------------------------------------------------------------- 周视图网格

@Composable
private fun WeekGrid(
    week: Int,
    hiddenCourses: Set<String>,
    periodTimes: List<PeriodTime>,
    showWeekend: Boolean,
    courses: List<CourseBlock>,
    paletteMap: Map<String, CoursePalette>,
    termStart: LocalDate,
    today: LocalDate,
    draft: GridDraft? = null,
    onCourseClick: (CourseBlock) -> Unit,
) {
    // 排课编辑仍用原来的网格，但不再套一周的滑动动画，避免切周时旧内容盖住新选择。
    val ws = remember(termStart, week) { TermCalculator.weekStart(termStart, week) }
    val wc = remember(courses, week, hiddenCourses) {
        courses.filter { it.coversWeek(week) && it.stableKey !in hiddenCourses }
    }
    val we = remember(ws) { ws.plusDays(6) }
    val dow = remember(today, ws, we) { today.takeIf { !it.isBefore(ws) && !it.isAfter(we) } }
    val listScroll = rememberScrollState()
    val draftTop = draft?.slots?.getOrNull(draft.activeIndex)?.start
    val density = androidx.compose.ui.platform.LocalDensity.current
    LaunchedEffect(draftTop) {
        if (draftTop == null) return@LaunchedEffect
        val rowPx = with(density) { ScheduleRowHeight.toPx() }
        val target = ((draftTop - 2) * rowPx).toInt().coerceAtLeast(0)
        listScroll.animateScrollTo(target)
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(listScroll)
    ) {
        ScheduleGrid(
            weekCourses = wc,
            weekStart = ws,
            today = dow,
            periodTimes = periodTimes,
            paletteMap = paletteMap,
            showWeekend = showWeekend,
            draft = draft,
            onCourseClick = onCourseClick,
        )
        Spacer(Modifier.height(bottomBarClearance()))
    }
}

// ---------------------------------------------------------------- 通用组件

@Composable
private fun GlassCircleButton(
    icon: ImageVector,
    contentDescription: String,
    backdrop: Backdrop,
    onClick: () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.92f else 1f,
        animationSpec = spring(stiffness = 500f),
        label = "glassBtnScale",
    )
    Box(
        Modifier
            .size(44.dp)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .liquidGlassSurface(backdrop = backdrop, elevation = GlassElevation.Control)
            .clickable(interactionSource = interaction, indication = null, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription, Modifier.size(20.dp), tint = InkDark)
    }
}

@Composable
private fun PlusAction(
    icon: ImageVector,
    title: String,
    tint: Color = InkDark,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(20.dp), tint = if (tint == InkDark) BrandInk else tint)
        Spacer(Modifier.width(12.dp))
        Text(title, fontSize = 14.sp, color = tint)
    }
}

/** 左右拖拽切换上一周/下一周 */
private fun Modifier.pointerDragWeekSwitch(onSwitch: (Int) -> Unit): Modifier =
    pointerInput(Unit) {
        var acc = 0f
        detectHorizontalDragGestures(
            onDragStart = { acc = 0f },
            onDragEnd = {
                if (acc < -90f) onSwitch(1) else if (acc > 90f) onSwitch(-1)
            },
        ) { change, dragAmount ->
            acc += dragAmount
            change.consume()
        }
    }

// ---------------------------------------------------------------- 课程详情

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CourseDetailSheet(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    notes: List<CourseNote>,
    onDismiss: () -> Unit,
    onAddNote: () -> Unit,
    onOpenNote: (CourseNote) -> Unit,
    onToggleNoteDone: (CourseNote) -> Unit,
    onHide: (() -> Unit)? = null,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = SheetColor,
    ) {
        Column(
            Modifier
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp)
                .verticalScroll(rememberScrollState())
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                // 用课程自己的配色和首字做图标：与课表网格里的色块对得上，
                // 比所有课共用一个蓝色书本更能让人确认「点对了哪门课」
                CourseMonogram(course.name, size = 58.dp, corner = 17.dp, fontSize = 23.sp)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        course.name,
                        fontSize = 19.sp,
                        lineHeight = 25.sp,
                        fontWeight = FontWeight.Bold,
                        color = InkDark,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(3.dp))
                    Text(
                        "${course.teacher.ifBlank { "教师待定" }} · ${course.place.ifBlank { "教室待定" }}",
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = InkMid,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            DetailInfoRow(
                Icons.Outlined.Schedule, "时间",
                "${DAY_NAMES[course.dayOfWeek - 1]} ${periodRangeText(periodTimes, course.startPeriod, course.endPeriod)}（${periodSpanText(course.startPeriod, course.endPeriod)}）",
            )
            DetailInfoRow(Icons.Outlined.Notes, "周次", course.weeksText.ifBlank { course.weeks.joinToString("、") })
            DetailInfoRow(Icons.Outlined.LocationOn, "地点", course.place.ifBlank { "—" })
            DetailInfoRow(Icons.Outlined.Person, "教师", course.teacher.ifBlank { "—" })
            DetailInfoRow(Icons.Outlined.LocationCity, "校区", course.campus.ifBlank { "—" })
            DetailInfoRow(Icons.Outlined.School, "教学班", course.className.ifBlank { "—" })

            if (onHide != null) {
                Spacer(Modifier.height(6.dp))
                TextButton(onClick = onHide) {
                    Text("隐藏这门课", color = InkGray, fontSize = 13.sp)
                }
            }

            Spacer(Modifier.height(18.dp))
            CourseNotesSection(
                notes = notes,
                onAdd = onAddNote,
                onOpen = onOpenNote,
                onToggleDone = onToggleNoteDone,
            )
        }
    }
}

@Composable
private fun DetailInfoRow(icon: ImageVector, label: String, value: String) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(17.dp), tint = InkGray)
        Spacer(Modifier.width(10.dp))
        Text(label, fontSize = 13.sp, color = InkGray, modifier = Modifier.width(44.dp))
        Text(
            value,
            fontSize = 13.sp,
            color = InkDark,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.weight(1f),
        )
    }
}

// ---------------------------------------------------------------- 搜索

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SearchSheet(
    courses: List<CourseBlock>,
    paletteMap: Map<String, CoursePalette>,
    periodTimes: List<PeriodTime>,
    onDismiss: () -> Unit,
    onPick: (CourseBlock) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = SheetColor,
    ) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("搜索课程 / 教师 / 教室") },
                leadingIcon = { Icon(Icons.Filled.Search, null, tint = InkGray) },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(10.dp))
            val trimmed = query.trim()
            val results = if (trimmed.isEmpty()) emptyList() else courses.filter {
                it.name.contains(trimmed, true) ||
                    it.teacher.contains(trimmed, true) ||
                    it.place.contains(trimmed, true)
            }
            if (results.isEmpty()) {
                Text(
                    if (trimmed.isEmpty()) "输入关键词查找本学期课程" else "没有匹配的课程",
                    fontSize = 13.sp,
                    color = InkGray,
                    modifier = Modifier.padding(vertical = 18.dp).fillMaxWidth(),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            } else {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    results.forEach { c ->
                        SearchResultRow(c, periodTimes, paletteMap, onClick = { onPick(c) })
                    }
                }
            }
        }
    }
}

@Composable
private fun SearchResultRow(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    paletteMap: Map<String, CoursePalette>,
    onClick: () -> Unit,
) {
    val pal = paletteMap[course.name] ?: paletteFor(course.name)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(pal.container))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(course.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkDark)
            Text(
                "${periodRangeText(periodTimes, course.startPeriod, course.endPeriod)} · ${course.place}",
                fontSize = 12.sp,
                color = InkMid,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(DAY_NAMES[course.dayOfWeek - 1], fontSize = 12.sp, color = InkGray)
        Spacer(Modifier.width(8.dp))
        Text("第${course.startPeriod}-${course.endPeriod}节", fontSize = 12.sp, color = InkGray)
    }
}



// ---------------------------------------------------------------- 动态课程状态

internal data class CourseStatus(
    val title: String,
    val name: String,
    val timeText: String,
    val place: String,
    /** 任课老师：首页卡把它和教室并排做成两个小胶囊。 */
    val teacher: String = "",
    /** 「周一 第2-3节」：直接给课表格子里的坐标，比纯时间更容易对上课程表。 */
    val dayPeriod: String = "",
    /** 正在上课或距上课 ≤ 30 分钟：首页卡片自动切到课程模式。 */
    val autoFocus: Boolean = false,
)

private fun durationText(minutes: Long): String =
    if (minutes < 60) "${minutes}分钟"
    else "${minutes / 60}小时" + (if (minutes % 60 > 0) "${minutes % 60}分钟" else "")

internal fun computeCourseStatus(
    courses: List<CourseBlock>,
    hidden: Set<String>,
    today: LocalDate,
    now: LocalTime,
    termStart: LocalDate,
    termWeeks: Int,
    pts: List<PeriodTime>,
): CourseStatus? {
    if (courses.isEmpty() || pts.isEmpty()) return null
    val realWeek = TermCalculator.weekOf(termStart, today)
    val inTerm = !today.isBefore(termStart) && realWeek <= termWeeks

    fun startOf(p: Int) = pts.getOrNull(p - 1)?.let { LocalTime.of(it.startHour, it.startMinute) }
    fun endOf(p: Int) = pts.getOrNull(p - 1)?.let { LocalTime.of(it.endHour, it.endMinute) }
    fun dayCourses(day: LocalDate, week: Int): List<CourseBlock> =
        courses.filter {
            it.dayOfWeek == day.dayOfWeek.value && week in it.weeks && it.stableKey !in hidden
        }.sortedBy { it.startPeriod }

    // 卡片上「周一 第2-3节」这两个信息来自课表格子本身，用户对着课表能立刻定位
    fun dayPeriodOf(day: LocalDate, c: CourseBlock): String {
        val wd = "一二三四五六日"[day.dayOfWeek.value - 1]
        val start = c.startPeriod
        val end = c.endPeriod
        val period = if (end > start) "第${start}-${end}节" else "第${start}节"
        return "周$wd $period"
    }

    if (inTerm) {
        val list = dayCourses(today, realWeek)
        for (c in list) {
            val st = startOf(c.startPeriod)
            val en = endOf(c.endPeriod)
            if (st != null && en != null && !now.isBefore(st) && !now.isAfter(en)) {
                val mins = java.time.Duration.between(now, en).toMinutes().coerceAtLeast(0)
                return CourseStatus(
                    "正在上课 · 还有${durationText(mins)}下课", c.name, "$st–$en", c.place,
                    teacher = c.teacher,
                    dayPeriod = dayPeriodOf(today, c),
                    autoFocus = true,
                )
            }
        }
        for (c in list) {
            val st = startOf(c.startPeriod) ?: continue
            val en = endOf(c.endPeriod) ?: continue
            if (now.isBefore(st)) {
                val mins = java.time.Duration.between(now, st).toMinutes()
                return CourseStatus(
                    "下一节课 · ${durationText(mins)}后", c.name, "$st–$en", c.place,
                    teacher = c.teacher,
                    dayPeriod = dayPeriodOf(today, c),
                    autoFocus = mins <= 30,
                )
            }
        }
    }
    for (d in 1..7L) {
        val day = today.plusDays(d)
        if (day.isBefore(termStart)) continue
        val week = TermCalculator.weekOf(termStart, day)
        if (week < 1 || week > termWeeks) continue
        val first = dayCourses(day, week).firstOrNull() ?: continue
        val st = startOf(first.startPeriod) ?: continue
        val en = endOf(first.endPeriod) ?: continue
        val dayLabel = if (d == 1L) "明天" else "周${"一二三四五六日"[day.dayOfWeek.value - 1]}"
        return CourseStatus(
            "下一节课 · $dayLabel $st", first.name, "$st–$en", first.place,
            teacher = first.teacher,
            dayPeriod = dayPeriodOf(day, first),
        )
    }
    return if (inTerm) CourseStatus("今日课程已结束", "近期无更多课程", "", "")
    else CourseStatus("假期中", "暂无课程安排", "", "")
}

/**
 * 进入画布排课模式：
 * - 从「课表异动」进来时，通知里写明的新时间直接作为幽灵块涂在课表上，用户确认即可；
 *   互调 / 停课 / 待确认的原文没写新时间，就留一个空格让他自己点。
 * - 从「+ 添加课程」进来时，自动找当天最近的一个空位作为起点。
 */
private fun buildArrangeState(
    change: com.fengkao.timetable.data.xuexitong.ScheduleChange?,
    courses: List<CourseBlock>,
    termWeeks: Int,
    termStart: LocalDate,
): ArrangeState {
    val applicable = change?.takeIf { it.applicable }
    val day = applicable?.toDate?.dayOfWeek?.value
    val start = applicable?.toStartPeriod
    val end = applicable?.toEndPeriod
    val slot = if (day != null && start != null) {
        ArrangeSlot(day, start, (end ?: start).coerceAtLeast(start))
    } else {
        // 没有指定时间：从今天这一列往下找一段两节的空位
        val todayDay = TermCalculator.today().dayOfWeek.value
        firstFreeSlot(courses, todayDay)
    }
    val week = applicable?.toDate?.let {
        TermCalculator.weekOf(termStart, it).coerceIn(1, termWeeks)
    }
    return ArrangeState(
        courses = courses,
        termWeeks = termWeeks,
        prefillName = change?.courseName.orEmpty(),
        prefillPlace = applicable?.place.orEmpty(),
        prefillSlots = listOf(slot),
        prefillWeek = week,
    )
}

/** 从指定那天开始，找第一段没被占用的两节课 */
private fun firstFreeSlot(courses: List<CourseBlock>, preferredDay: Int): ArrangeSlot {
    val days = listOf(preferredDay, 1, 3, 5, 2, 4, 6, 7).map { ((it - 1) % 7) + 1 }.distinct()
    for (d in days) {
        for (s in 1..11 step 2) {
            val e = s + 1
            val clash = courses.any { c ->
                c.dayOfWeek == d && !(e < c.startPeriod || s > c.endPeriod)
            }
            if (!clash) return ArrangeSlot(d, s, e)
        }
    }
    return ArrangeSlot(preferredDay, 1, 2)
}
