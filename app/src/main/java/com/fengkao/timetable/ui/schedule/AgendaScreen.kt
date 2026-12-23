package com.fengkao.timetable.ui.schedule

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.CourseNote
import com.fengkao.timetable.data.model.CustomCourse
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.profile.rememberPhotoFile
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.campusBackground
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import java.time.LocalDate
import java.time.YearMonth

private enum class AgendaMode(val label: String) {
    LIST("日程"),
    MONTH("月历"),
    WEEK("周课表"),
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AgendaScreen(
    viewModel: MainViewModel,
    xuexitongModel: XuexitongViewModel,
) {
    val state = viewModel.collectMainPageState()
    var modeName by rememberSaveable { mutableStateOf(AgendaMode.LIST.name) }
    val mode = AgendaMode.valueOf(modeName)
    var listStartText by rememberSaveable { mutableStateOf(TermCalculator.today().toString()) }
    val listStart = runCatching { LocalDate.parse(listStartText) }.getOrElse { TermCalculator.today() }
    var monthText by rememberSaveable { mutableStateOf(TermCalculator.today().toString()) }
    val monthAnchor = runCatching { LocalDate.parse(monthText) }.getOrElse { TermCalculator.today() }
    var selectedText by rememberSaveable { mutableStateOf(listStartText) }
    val selected = runCatching { LocalDate.parse(selectedText) }.getOrElse { monthAnchor }
    var listResetKey by rememberSaveable { mutableIntStateOf(0) }
    var showSearch by rememberSaveable { mutableStateOf(false) }
    var showAdd by rememberSaveable { mutableStateOf(false) }
    var detailCourse by remember { mutableStateOf<CourseBlock?>(null) }
    var daySheetDate by remember { mutableStateOf<LocalDate?>(null) }
    var noteEditorOpen by remember { mutableStateOf(false) }
    var editingNote by remember { mutableStateOf<CourseNote?>(null) }
    var noticeTick by remember { mutableIntStateOf(0) }
    var addTick by remember { mutableIntStateOf(0) }
    var weekSheetTick by remember { mutableIntStateOf(0) }

    val settings = state.settings
    val term = state.term ?: TermCalculator.autoTerm()
    val termStart = viewModel.termStartOf(settings, term)
    val periodTimes = remember(settings.periodTimesJson) { settings.periodTimes() }
    val courses = remember(state.schedule?.courses, settings.customCourses) {
        state.schedule?.courses.orEmpty() + settings.customCourses.map { it.toCourseBlock() }
    }
    val occurrences = remember(courses, settings.hiddenCourses, termStart, settings.termWeeks) {
        expandCourseDates(courses, settings.hiddenCourses, termStart, settings.termWeeks)
    }
    val today = TermCalculator.today()

    LaunchedEffect(AgendaNavigation.targetDate, AgendaNavigation.targetMode, termStart) {
        val target = AgendaNavigation.targetDate ?: return@LaunchedEffect
        val date = runCatching { LocalDate.parse(target) }.getOrElse { today }
        listStartText = target
        monthText = target
        selectedText = target
        listResetKey++
        val next = AgendaNavigation.targetMode ?: AgendaMode.LIST.name
        if (next == AgendaMode.WEEK.name) {
            viewModel.selectWeek(TermCalculator.weekOf(termStart, date).coerceIn(1, settings.termWeeks))
        }
        modeName = next
        AgendaNavigation.targetDate = null
        AgendaNavigation.targetMode = null
    }
    // 切周只改 ViewModel 里的周次。这里把同一星期几对齐到新的一周，返回日程时才对得上。
    LaunchedEffect(state.week, modeName, termStart) {
        if (modeName != AgendaMode.WEEK.name) return@LaunchedEffect
        val current = runCatching { LocalDate.parse(selectedText) }.getOrElse { today }
        val aligned = shiftWeekday(current, TermCalculator.weekStart(termStart, state.week))
        val text = aligned.toString()
        if (text != selectedText) selectedText = text
    }
    LaunchedEffect(state.widgetCourseKey, state.noteCourseRequested, courses) {
        state.widgetCourseKey?.let { key ->
            detailCourse = courses.firstOrNull { it.stableKey == key }
            viewModel.consumeWidgetCourseKey()
        }
        state.noteCourseRequested?.let { courseName ->
            detailCourse = courses.firstOrNull { it.name == courseName }
            viewModel.consumeNoteCourseRequest()
        }
    }

    val wallpaper = if (mode == AgendaMode.WEEK && settings.wallpaperEnabled) {
        val file = rememberPhotoFile(settings.wallpaperRevision, viewModel::wallpaperFile)
        activeWallpaper(file, settings.wallpaperConfig())
    } else null
    AgendaSurface(wallpaper, header = {
        AgendaTopBar(
            mode = mode,
            anchor = monthAnchor,
            week = state.week,
            termWeeks = settings.termWeeks,
            weekStart = TermCalculator.weekStart(termStart, state.week.coerceIn(1, settings.termWeeks)),
            onPrevious = {
                if (mode == AgendaMode.WEEK) {
                    viewModel.changeWeek(-1)
                } else {
                    val target = monthAnchor.minusMonths(1).withDayOfMonth(1)
                    monthText = target.toString()
                    listStartText = target.toString()
                    selectedText = target.toString()
                }
            },
            onNext = {
                if (mode == AgendaMode.WEEK) {
                    viewModel.changeWeek(1)
                } else {
                    val target = monthAnchor.plusMonths(1).withDayOfMonth(1)
                    monthText = target.toString()
                    listStartText = target.toString()
                    selectedText = target.toString()
                }
            },
            onToday = {
                if (mode == AgendaMode.WEEK) {
                    viewModel.jumpToday()
                    selectedText = today.toString()
                } else {
                    listStartText = today.toString()
                    monthText = today.toString()
                    selectedText = today.toString()
                    listResetKey++
                }
            },
            onMode = { next ->
                if (next == AgendaMode.WEEK) {
                    viewModel.selectWeek(
                        TermCalculator.weekOf(termStart, selected).coerceIn(1, settings.termWeeks),
                    )
                }
                if (next == AgendaMode.LIST && mode != AgendaMode.LIST) {
                    listStartText = selectedText
                    monthText = selectedText
                    listResetKey++
                } else if (next == AgendaMode.MONTH && mode != AgendaMode.MONTH) {
                    monthText = selectedText
                }
                modeName = next.name
            },
            onSearch = { showSearch = true },
            onAdd = {
                if (mode == AgendaMode.WEEK) addTick++ else showAdd = true
            },
            onNotice = { noticeTick++ },
            onPickWeek = { weekSheetTick++ },
        )
    }) {
        Box(Modifier.weight(1f)) {
            when (mode) {
                AgendaMode.LIST -> AgendaList(
                    anchor = listStart,
                    today = today,
                    termStart = termStart,
                    termWeeks = settings.termWeeks,
                    occurrences = occurrences,
                    periodTimes = periodTimes,
                    resetKey = listResetKey,
                    onVisibleDate = { visible ->
                        selectedText = visible.toString()
                        val visibleMonth = YearMonth.from(visible)
                        val headerMonth = YearMonth.from(monthAnchor)
                        when {
                            visibleMonth == headerMonth -> monthText = visibleMonth.atDay(1).toString()
                            visibleMonth > headerMonth && visible.dayOfMonth >= 3 ->
                                monthText = visibleMonth.atDay(1).toString()
                            visibleMonth < headerMonth -> monthText = visibleMonth.atDay(1).toString()
                        }
                    },
                    onCourseClick = { detailCourse = it },
                )
                AgendaMode.MONTH -> AgendaMonth(
                    anchor = monthAnchor,
                    selected = selected,
                    today = today,
                    occurrences = occurrences,
                    onPick = {
                        selectedText = it.toString()
                        daySheetDate = it
                    },
                )
                AgendaMode.WEEK -> ScheduleScreen(
                    viewModel,
                    xuexitongModel,
                    embedded = true,
                    focusedDate = selected,
                    noticeTick = noticeTick,
                    addTick = addTick,
                    weekSheetTick = weekSheetTick,
                )
            }
        }
    }

    daySheetDate?.let { date ->
        DayAgendaSheet(
            date = date,
            courses = occurrences[date].orEmpty(),
            periodTimes = periodTimes,
            onDismiss = { daySheetDate = null },
            onCourseClick = {
                daySheetDate = null
                detailCourse = it
            },
        )
    }
    if (showSearch) {
        AgendaSearchDialog(
            courses = courses,
            occurrences = occurrences,
            today = today,
            onDismiss = { showSearch = false },
            onPick = { course, date ->
                if (date != null) {
                    listStartText = date.toString()
                    monthText = date.toString()
                    selectedText = date.toString()
                    listResetKey++
                }
                modeName = AgendaMode.LIST.name
                showSearch = false
                detailCourse = course
            },
        )
    }
    if (showAdd) {
        AddAgendaCourseDialog(
            defaultDay = listStart.dayOfWeek.value,
            termWeeks = settings.termWeeks,
            onDismiss = { showAdd = false },
            onSave = {
                viewModel.addCustomCourse(it)
                val target = TermCalculator.weekStart(termStart, it.startWeek)
                    .plusDays((it.dayOfWeek - 1).toLong()).toString()
                listStartText = target
                monthText = target
                selectedText = target
                listResetKey++
                modeName = AgendaMode.LIST.name
                showAdd = false
            },
        )
    }
    detailCourse?.let { course ->
        CourseDetailSheet(
            course = course,
            periodTimes = periodTimes,
            notes = state.courseNotes.filter { it.course == course.name },
            onDismiss = { detailCourse = null },
            onAddNote = {
                editingNote = null
                noteEditorOpen = true
            },
            onOpenNote = {
                editingNote = it
                noteEditorOpen = true
            },
            onToggleNoteDone = { viewModel.setCourseNoteDone(it.id, !it.done) },
            onHide = {
                viewModel.toggleCourseHidden(course.stableKey)
                detailCourse = null
            },
        )
    }
    if (noteEditorOpen && detailCourse != null) {
        NoteEditorSheet(
            courseName = detailCourse!!.name,
            existing = editingNote,
            onDismiss = { noteEditorOpen = false },
            onSave = viewModel::saveCourseNote,
            onDelete = {
                viewModel.deleteCourseNote(it)
                noteEditorOpen = false
                editingNote = null
            },
            onImportImage = { bytes -> viewModel.importNoteImage(bytes) },
        )
    }

}

@Composable
private fun AgendaSurface(
    wallpaper: ScheduleWallpaper?,
    header: @Composable () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(Modifier.fillMaxSize().background(campusBackground())) {
        if (wallpaper != null) {
            ScheduleWallpaperLayer(wallpaper.file, wallpaper.config, Modifier.matchParentSize())
        }
        Column(Modifier.fillMaxSize()) {
            val axis = wallpaper?.config?.axisBackground() ?: Color.Transparent
            Column(Modifier.fillMaxWidth().background(axis).statusBarsPadding()) { header() }
            CompositionLocalProvider(LocalScheduleWallpaper provides wallpaper) {
                content()
            }
        }
    }
}

@Composable
private fun AgendaTopBar(
    mode: AgendaMode,
    anchor: LocalDate,
    week: Int,
    termWeeks: Int,
    weekStart: LocalDate,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onToday: () -> Unit,
    onMode: (AgendaMode) -> Unit,
    onSearch: () -> Unit,
    onAdd: () -> Unit,
    onNotice: () -> Unit,
    onPickWeek: () -> Unit,
) {
    if (mode == AgendaMode.WEEK) {
        WeekBrowseHeader(
            week = week,
            termWeeks = termWeeks,
            weekStart = weekStart,
            onPrevious = onPrevious,
            onNext = onNext,
            onPickWeek = onPickWeek,
        )
    } else {
        Row(
            Modifier.fillMaxWidth().padding(start = 4.dp, end = 8.dp, top = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onPrevious) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, "上个月", tint = InkDark)
            }
            Column(Modifier.padding(horizontal = 2.dp)) {
                Text("${anchor.year}年", color = InkGray, fontSize = 12.sp)
                Text(chineseMonth(anchor.monthValue), color = InkDark, fontSize = 28.sp, fontWeight = FontWeight.Bold)
            }
            IconButton(onClick = onNext) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, "下个月", tint = InkDark)
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = onSearch) { Icon(Icons.Outlined.Search, "搜索课程", tint = BrandInk) }
            IconButton(onClick = onAdd) { Icon(Icons.Outlined.Add, "添加课程", tint = BrandInk) }
        }
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TextButton(onClick = onToday) {
            Text(
                if (mode == AgendaMode.WEEK) "本周" else "今天",
                color = MaterialTheme.colorScheme.onPrimaryContainer,
                fontSize = 13.sp,
            )
        }
        if (mode == AgendaMode.WEEK) {
            IconButton(onClick = onNotice) {
                Icon(Icons.Outlined.Notifications, "通知", tint = BrandInk)
            }
            IconButton(onClick = onAdd) {
                Icon(Icons.Outlined.Add, "新增", tint = BrandInk)
            }
        }
        Spacer(Modifier.weight(1f))
        AgendaMode.entries.forEach { item ->
            val selected = item == mode
            Text(
                item.label,
                modifier = Modifier
                    .padding(start = 4.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable { onMode(item) }
                    .background(if (selected) BrandGreenSoft else Color.Transparent)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                color = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else InkMid,
                fontSize = 13.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            )
        }
    }
}

@Composable
private fun AgendaList(
    anchor: LocalDate,
    today: LocalDate,
    termStart: LocalDate,
    termWeeks: Int,
    occurrences: Map<LocalDate, List<CourseBlock>>,
    periodTimes: List<PeriodTime>,
    resetKey: Int,
    onVisibleDate: (LocalDate) -> Unit,
    onCourseClick: (CourseBlock) -> Unit,
) {
    val listState = rememberLazyListState()
    val days = remember(anchor, termStart, termWeeks, occurrences) {
        val termEnd = termStart.plusWeeks(termWeeks.toLong()).minusDays(1)
        val end = if (termEnd.isBefore(anchor)) anchor else termEnd
        generateSequence(anchor) { date ->
            if (date.isBefore(end)) date.plusDays(1) else null
        }.map { date -> date to occurrences[date].orEmpty() }.toList()
    }
    val latestDays by rememberUpdatedState(days)
    val reportVisibleDate by rememberUpdatedState(onVisibleDate)
    LaunchedEffect(listState, anchor, resetKey) {
        listState.scrollToItem(0)
        snapshotFlow { latestDays.getOrNull(listState.firstVisibleItemIndex)?.first }
            .collect { date -> date?.let(reportVisibleDate) }
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = listState,
        contentPadding = PaddingValues(bottom = agendaBottomPadding()),
    ) {
        items(days, key = { it.first.toString() }) { (date, dayCourses) ->
            AgendaDayHeader(date, date == today)
            if (dayCourses.isEmpty()) {
                Text(
                    "没有课程",
                    color = InkGray.copy(alpha = 0.7f),
                    fontSize = 13.sp,
                    modifier = Modifier.padding(start = 52.dp, bottom = 18.dp),
                )
            } else {
                dayCourses.forEachIndexed { index, course ->
                    AgendaCourseRow(course, periodTimes, onClick = { onCourseClick(course) })
                    if (index < dayCourses.lastIndex) {
                        HorizontalDivider(
                            Modifier.padding(start = 80.dp, end = 48.dp),
                            color = Hairline.copy(alpha = 0.75f),
                        )
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

@Composable
private fun AgendaDayHeader(date: LocalDate, highlighted: Boolean) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 48.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "${longWeekday(date)} ${date.monthValue}月${date.dayOfMonth}日",
            color = if (highlighted) BrandInk else InkDark,
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.weight(1f))
        Text(remember(date) { lunarDateFullText(date) }, color = InkGray, fontSize = 14.sp)
    }
}

@Composable
private fun AgendaCourseRow(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    onClick: () -> Unit,
) {
    val start = periodTimes.getOrNull(course.startPeriod - 1)?.startText() ?: "--:--"
    val end = periodTimes.getOrNull(course.endPeriod - 1)?.endText() ?: "--:--"
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick)
            .padding(start = 48.dp, end = 48.dp, top = 11.dp, bottom = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.width(5.dp).height(64.dp).clip(RoundedCornerShape(4.dp))
                .background(paletteFor(course.name).dot),
        )
        Column(Modifier.padding(start = 18.dp).weight(1f)) {
            Text(
                course.name,
                color = InkDark,
                fontSize = 18.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.LocationOn, null, Modifier.size(15.dp), tint = InkGray)
                Spacer(Modifier.width(4.dp))
                Text(
                    courseLocationText(course.campus, course.place),
                    color = InkGray,
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(timeChinese(start), color = InkDark, fontSize = 16.sp)
            Text(timeChinese(end), color = InkGray, fontSize = 16.sp)
        }
    }
}

@Composable
private fun AgendaMonth(
    anchor: LocalDate,
    selected: LocalDate,
    today: LocalDate,
    occurrences: Map<LocalDate, List<CourseBlock>>,
    onPick: (LocalDate) -> Unit,
) {
    val month = YearMonth.from(anchor)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = agendaBottomPadding()),
    ) {
        item {
            Spacer(Modifier.height(8.dp))
            MonthGrid(month, selected, today, occurrences, onPick)
        }
    }
}

@Composable
private fun MonthGrid(
    month: YearMonth,
    selected: LocalDate,
    today: LocalDate,
    occurrences: Map<LocalDate, List<CourseBlock>>,
    onPick: (LocalDate) -> Unit,
) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 48.dp, vertical = 8.dp)) {
        listOf("一", "二", "三", "四", "五", "六", "日").forEach { day ->
            Text(day, modifier = Modifier.weight(1f), textAlign = TextAlign.Center, color = InkGray, fontSize = 17.sp)
        }
    }
    val first = month.atDay(1)
    val offset = first.dayOfWeek.value - 1
    val cells = offset + month.lengthOfMonth()
    val rows = (cells + 6) / 7
    Column(Modifier.padding(horizontal = 48.dp)) {
        repeat(rows) { row ->
            Row(Modifier.fillMaxWidth()) {
                repeat(7) { column ->
                    val number = row * 7 + column - offset + 1
                    if (number in 1..month.lengthOfMonth()) {
                        val date = month.atDay(number)
                        Box(Modifier.weight(1f)) {
                            MonthDayCell(date, selected, today, occurrences[date].orEmpty(), onPick)
                        }
                    } else {
                        Spacer(Modifier.weight(1f).height(80.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun MonthDayCell(
    date: LocalDate,
    selected: LocalDate,
    today: LocalDate,
    courses: List<CourseBlock>,
    onPick: (LocalDate) -> Unit,
) {
    val highlighted = date == selected
    val isToday = date == today
    Column(
        Modifier
            .fillMaxWidth()
            .height(80.dp)
            .padding(2.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(if (highlighted) BrandGreen else Color.Transparent)
            .then(if (isToday && !highlighted) Modifier.background(BrandGreenSoft, RoundedCornerShape(18.dp)) else Modifier)
            .clickable { onPick(date) }
            .padding(top = 5.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            date.dayOfMonth.toString(),
            color = if (highlighted) Color.White else InkDark,
            fontSize = 20.sp,
            fontWeight = if (highlighted || isToday) FontWeight.Bold else FontWeight.Normal,
        )
        Text(
            remember(date) { lunarDateText(date) },
            color = if (highlighted) Color.White.copy(alpha = 0.85f) else InkGray,
            fontSize = 11.sp,
            maxLines = 1,
        )
        Row(Modifier.padding(top = 5.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            courses.take(4).forEach { course ->
                Box(
                    Modifier.size(5.dp).clip(CircleShape)
                        .background(if (highlighted) Color.White else paletteFor(course.name).dot),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DayAgendaSheet(
    date: LocalDate,
    courses: List<CourseBlock>,
    periodTimes: List<PeriodTime>,
    onDismiss: () -> Unit,
    onCourseClick: (CourseBlock) -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = SheetColor,
    ) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 28.dp)) {
            Text(
                "${longWeekday(date)} ${date.monthValue}月${date.dayOfMonth}日",
                color = InkDark,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(remember(date) { lunarDateFullText(date) }, color = InkGray, fontSize = 14.sp)
            Spacer(Modifier.height(12.dp))
            if (courses.isEmpty()) {
                Text("这一天没有课程", color = InkGray, modifier = Modifier.padding(vertical = 20.dp))
            } else {
                courses.forEachIndexed { index, course ->
                    AgendaCourseRow(course, periodTimes, onClick = { onCourseClick(course) })
                    if (index < courses.lastIndex) HorizontalDivider(color = Hairline)
                }
            }
        }
    }
}

@Composable
private fun AgendaSearchDialog(
    courses: List<CourseBlock>,
    occurrences: Map<LocalDate, List<CourseBlock>>,
    today: LocalDate,
    onDismiss: () -> Unit,
    onPick: (CourseBlock, LocalDate?) -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    // 课程或日期变化时才重建；输入、滚动和复用列表项都不再扫描全学期。
    val datesByCourse = remember(occurrences, today) { agendaSearchDates(occurrences, today) }
    val results = remember(courses, query) {
        val keyword = query.trim()
        courses.asSequence()
            .filter {
                keyword.isEmpty() || it.name.contains(keyword, true) ||
                    it.teacher.contains(keyword, true) || it.place.contains(keyword, true)
            }
            .distinctBy { listOf(it.name, it.teacher, it.place, it.dayOfWeek, it.startPeriod) }
            .take(50)
            .toList()
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("搜索课程") },
        text = {
            Column {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it.take(40) },
                    placeholder = { Text("课程、教师或教室") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                LazyColumn(Modifier.height(360.dp).padding(top = 8.dp)) {
                    if (results.isEmpty()) {
                        item { Text("没有匹配的课程", color = InkGray, modifier = Modifier.padding(vertical = 12.dp)) }
                    }
                    items(results) { course ->
                        val nextDate = datesByCourse[course.stableKey]
                        Column(
                            Modifier.fillMaxWidth().clickable { onPick(course, nextDate) }.padding(vertical = 12.dp),
                        ) {
                            Text(course.name, color = InkDark, fontWeight = FontWeight.SemiBold)
                            Text(
                                listOf(
                                    course.teacher,
                                    course.place,
                                    course.weeksText.ifBlank { "第" + course.startPeriod + "-" + course.endPeriod + "节" },
                                ).filter { it.isNotBlank() }.joinToString(" · "),
                                color = InkGray,
                                fontSize = 12.sp,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}

@Composable
private fun AddAgendaCourseDialog(
    defaultDay: Int,
    termWeeks: Int,
    onDismiss: () -> Unit,
    onSave: (CustomCourse) -> Unit,
) {
    var name by rememberSaveable { mutableStateOf("") }
    var place by rememberSaveable { mutableStateOf("") }
    var teacher by rememberSaveable { mutableStateOf("") }
    var day by rememberSaveable { mutableStateOf(defaultDay.toString()) }
    var start by rememberSaveable { mutableStateOf("1") }
    var end by rememberSaveable { mutableStateOf("2") }
    var startWeek by rememberSaveable { mutableStateOf("1") }
    var endWeek by rememberSaveable { mutableStateOf(termWeeks.toString()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("添加课程") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it.take(40) }, label = { Text("课程名") }, singleLine = true)
                OutlinedTextField(place, { place = it.take(50) }, label = { Text("教室") }, singleLine = true)
                OutlinedTextField(teacher, { teacher = it.take(30) }, label = { Text("教师") }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AgendaNumberField("星期", day, { day = it }, Modifier.weight(1f))
                    AgendaNumberField("开始节", start, { start = it }, Modifier.weight(1f))
                    AgendaNumberField("结束节", end, { end = it }, Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AgendaNumberField("开始周", startWeek, { startWeek = it }, Modifier.weight(1f))
                    AgendaNumberField("结束周", endWeek, { endWeek = it }, Modifier.weight(1f))
                }
                Text("星期用 1–7 表示周一至周日。", color = InkGray, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank(), onClick = {
                val d = day.toIntOrNull()?.coerceIn(1, 7) ?: 1
                val s = start.toIntOrNull()?.coerceIn(1, 13) ?: 1
                val e = end.toIntOrNull()?.coerceIn(s, 13) ?: s
                val sw = startWeek.toIntOrNull()?.coerceIn(1, termWeeks) ?: 1
                val ew = endWeek.toIntOrNull()?.coerceIn(sw, termWeeks) ?: sw
                onSave(CustomCourse(name.trim(), place.trim(), teacher.trim(), d, s, e, sw, ew))
            }) { Text("保存") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun AgendaNumberField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    OutlinedTextField(
        value = value,
        onValueChange = { onChange(it.filter(Char::isDigit).take(2)) },
        label = { Text(label, fontSize = 11.sp) },
        singleLine = true,
        modifier = modifier,
    )
}
