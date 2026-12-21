package com.fengkao.timetable.ui.schedule

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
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
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.SheetColor
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import java.time.LocalDate
import java.time.YearMonth
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.material3.Surface
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.fengkao.timetable.ui.design.CardBorder
import com.fengkao.timetable.ui.design.CircleIconButton
import com.fengkao.timetable.ui.design.SegmentedTabs
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkFaint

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

    Column(
        Modifier.fillMaxSize().background(appBackground()).statusBarsPadding(),
    ) {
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
            onSave = {
                viewModel.saveCourseNote(it)
                noteEditorOpen = false
                editingNote = null
            },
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
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 16.dp, top = 8.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            Column {
                Text("${anchor.year}年", color = InkGray, style = AppType.footnote)
                Text(
                    chineseMonth(anchor.monthValue),
                    color = InkDark,
                    style = AppType.title1,
                    modifier = Modifier.semantics { heading() },
                )
            }
            IconButton(onClick = onPrevious, modifier = Modifier.padding(start = 4.dp).size(40.dp)) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, "上个月", tint = InkMid)
            }
            IconButton(onClick = onNext, modifier = Modifier.size(40.dp)) {
                Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, "下个月", tint = InkMid)
            }
            Spacer(Modifier.weight(1f))
            CircleIconButton(Icons.Outlined.Search, "搜索课程", onSearch, size = 40.dp)
            Spacer(Modifier.width(8.dp))
            CircleIconButton(
                Icons.Outlined.Add,
                "添加课程",
                onAdd,
                container = BrandGreen,
                tint = Color.White,
                size = 40.dp,
            )
        }
    }
    Row(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Surface(
            onClick = onToday,
            shape = AppShape.pill,
            color = BrandGreenSoft,
            modifier = Modifier.height(40.dp),
        ) {
            Box(Modifier.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
                Text(
                    if (mode == AgendaMode.WEEK) "本周" else "今天",
                    color = BrandInk,
                    style = AppType.callout,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
        if (mode == AgendaMode.WEEK) {
            IconButton(onClick = onNotice, modifier = Modifier.padding(start = 2.dp).size(40.dp)) {
                Icon(Icons.Outlined.Notifications, "通知", tint = InkMid)
            }
            IconButton(onClick = onAdd, modifier = Modifier.size(40.dp)) {
                Icon(Icons.Outlined.Add, "新增", tint = InkMid)
            }
        }
        Spacer(Modifier.weight(1f))
        SegmentedTabs(
            options = AgendaMode.entries.map { it.label },
            selectedIndex = mode.ordinal,
            onSelect = { onMode(AgendaMode.entries[it]) },
            modifier = Modifier.width(if (mode == AgendaMode.WEEK) 192.dp else 216.dp),
            height = 40.dp,
        )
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
                    color = InkGray,
                    style = AppType.footnote,
                    modifier = Modifier.padding(start = 24.dp, bottom = 14.dp),
                )
            } else {
                Column(
                    Modifier.padding(start = 20.dp, end = 20.dp, bottom = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    dayCourses.forEach { course ->
                        AgendaCourseRow(course, periodTimes, onClick = { onCourseClick(course) })
                    }
                }
            }
        }
    }
}

@Composable
private fun AgendaDayHeader(date: LocalDate, highlighted: Boolean) {
    Row(
        Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = 6.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (highlighted) {
            Box(Modifier.padding(end = 8.dp).size(8.dp).background(BrandInk, CircleShape))
        }
        Text(
            "${longWeekday(date)} ${date.monthValue}月${date.dayOfMonth}日",
            color = if (highlighted) BrandInk else InkDark,
            style = AppType.headline,
            modifier = Modifier.semantics { heading() },
        )
        Spacer(Modifier.weight(1f))
        Text(remember(date) { lunarDateFullText(date) }, color = InkGray, style = AppType.footnote)
    }
}

/** 一节课一张卡：左边课程色条，中间课名和教室，右边起止时间。 */
@Composable
private fun AgendaCourseRow(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    onClick: () -> Unit,
) {
    val start = periodTimes.getOrNull(course.startPeriod - 1)?.startText() ?: "--:--"
    val end = periodTimes.getOrNull(course.endPeriod - 1)?.endText() ?: "--:--"
    val place = listOf(course.campus, course.place).filter { it.isNotBlank() }.joinToString(" ")
    Surface(onClick = onClick, color = CardWhite, shape = AppShape.tile, border = CardBorder) {
        Row(
            Modifier.fillMaxWidth().height(IntrinsicSize.Min)
                .padding(start = 14.dp, end = 16.dp, top = 14.dp, bottom = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.width(4.dp).fillMaxHeight().clip(CircleShape)
                    .background(paletteFor(course.name).dot),
            )
            Column(Modifier.padding(start = 14.dp).weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    course.name,
                    color = InkDark,
                    style = AppType.headline,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (place.isNotBlank()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.LocationOn, null, Modifier.size(14.dp), tint = InkGray)
                        Spacer(Modifier.width(3.dp))
                        Text(
                            place,
                            color = InkGray,
                            style = AppType.footnote,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(horizontalAlignment = Alignment.End) {
                val time = AppType.callout.copy(fontFeatureSettings = AppType.TabularNumbers)
                Text(timeChinese(start), color = InkDark, style = time, fontWeight = FontWeight.SemiBold)
                Text(timeChinese(end), color = InkGray, style = time)
            }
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
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        listOf("一", "二", "三", "四", "五", "六", "日").forEachIndexed { index, day ->
            Text(
                day,
                modifier = Modifier.weight(1f),
                textAlign = TextAlign.Center,
                color = if (index >= 5) InkFaint else InkGray,
                style = AppType.footnote,
                fontWeight = FontWeight.Medium,
            )
        }
    }
    val first = month.atDay(1)
    val offset = first.dayOfWeek.value - 1
    val cells = offset + month.lengthOfMonth()
    val rows = (cells + 6) / 7
    Column(Modifier.padding(horizontal = 16.dp)) {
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
                        Spacer(Modifier.weight(1f).height(76.dp))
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
            .height(76.dp)
            .padding(2.dp)
            .clip(AppShape.tile)
            .background(
                when {
                    highlighted -> BrandGreen
                    isToday -> BrandGreenSoft
                    else -> Color.Transparent
                },
            )
            .clickable { onPick(date) }
            .padding(top = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            date.dayOfMonth.toString(),
            color = when {
                highlighted -> Color.White
                isToday -> BrandInk
                else -> InkDark
            },
            style = AppType.title3.copy(fontFeatureSettings = AppType.TabularNumbers),
            fontWeight = if (highlighted || isToday) FontWeight.Bold else FontWeight.Medium,
        )
        Text(
            remember(date) { lunarDateText(date) },
            color = if (highlighted) Color.White.copy(alpha = 0.85f) else InkGray,
            style = AppType.micro,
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
                style = AppType.title2,
            )
            Text(remember(date) { lunarDateFullText(date) }, color = InkGray, style = AppType.callout)
            Spacer(Modifier.height(14.dp))
            if (courses.isEmpty()) {
                Text("这一天没有课程", color = InkGray, style = AppType.body, modifier = Modifier.padding(vertical = 20.dp))
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    courses.forEach { course ->
                        AgendaCourseRow(course, periodTimes, onClick = { onCourseClick(course) })
                    }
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
