package com.fengkao.timetable.ui.schedule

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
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
import com.fengkao.timetable.data.model.CustomCourse
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.collectMainPageState
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.appBackground
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.ui.xuexitong.XuexitongViewModel
import java.time.LocalDate
import java.time.YearMonth

private enum class AgendaMode { LIST, MONTH, WEEK }

private data class AgendaDay(
    val date: LocalDate,
    val courses: List<CourseBlock>,
)

@Composable
fun AgendaScreen(
    viewModel: MainViewModel,
    xuexitongModel: XuexitongViewModel,
) {
    val state = viewModel.collectMainPageState()
    var modeName by rememberSaveable { mutableStateOf(AgendaMode.LIST.name) }
    val mode = AgendaMode.valueOf(modeName)
    var anchorText by rememberSaveable { mutableStateOf(TermCalculator.today().toString()) }
    val anchor = runCatching { LocalDate.parse(anchorText) }.getOrElse { TermCalculator.today() }
    var showSearch by rememberSaveable { mutableStateOf(false) }
    var showAdd by rememberSaveable { mutableStateOf(false) }
    var detailCourse by remember { mutableStateOf<CourseBlock?>(null) }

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

    // 通知、笔记和桌面 Widget 仍复用原周课表的详情与编辑能力。
    LaunchedEffect(state.openNoticesRequested, state.noteCourseRequested, state.widgetCourseKey) {
        if (state.openNoticesRequested || state.noteCourseRequested != null || state.widgetCourseKey != null) {
            modeName = AgendaMode.WEEK.name
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(appBackground())
            .statusBarsPadding(),
    ) {
        when (mode) {
            AgendaMode.WEEK -> {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = { modeName = AgendaMode.LIST.name }) { Text("‹ 日程") }
                    Text(
                        "周课表",
                        modifier = Modifier.weight(1f),
                        textAlign = TextAlign.Center,
                        color = InkDark,
                        fontWeight = FontWeight.SemiBold,
                    )
                    TextButton(onClick = { modeName = AgendaMode.MONTH.name }) { Text("月历 ›") }
                }
                Box(Modifier.weight(1f)) {
                    ScheduleScreen(viewModel, xuexitongModel, embedded = true)
                }
            }
            else -> {
                AgendaHeader(
                    mode = mode,
                    anchor = anchor,
                    onPreviousMonth = {
                        anchorText = anchor.minusMonths(1).withDayOfMonth(1).toString()
                    },
                    onToggleMode = {
                        modeName = if (mode == AgendaMode.LIST) AgendaMode.MONTH.name else AgendaMode.LIST.name
                    },
                    onSearch = { showSearch = true },
                    onAdd = { showAdd = true },
                    onToday = { anchorText = today.toString() },
                    onWeek = { modeName = AgendaMode.WEEK.name },
                )
                Box(Modifier.weight(1f)) {
                    if (mode == AgendaMode.LIST) {
                        AgendaList(
                            anchor = anchor,
                            today = today,
                            termStart = termStart,
                            termWeeks = settings.termWeeks,
                            occurrences = occurrences,
                            periodTimes = periodTimes,
                            onCourseClick = { detailCourse = it },
                        )
                    } else {
                        AgendaMonths(
                            anchor = anchor,
                            today = today,
                            occurrences = occurrences,
                            onPick = {
                                anchorText = it.toString()
                                modeName = AgendaMode.LIST.name
                            },
                        )
                    }
                }
            }
        }
    }

    if (showSearch) {
        AgendaSearchDialog(
            courses = courses,
            onDismiss = { showSearch = false },
            onCourseClick = {
                showSearch = false
                detailCourse = it
            },
        )
    }
    if (showAdd) {
        AddAgendaCourseDialog(
            defaultDay = anchor.dayOfWeek.value,
            termWeeks = settings.termWeeks,
            onDismiss = { showAdd = false },
            onSave = {
                viewModel.addCustomCourse(it)
                showAdd = false
            },
        )
    }
    detailCourse?.let { course ->
        AgendaCourseDetail(
            course = course,
            periodTimes = periodTimes,
            onDismiss = { detailCourse = null },
        )
    }
}

@Composable
private fun AgendaHeader(
    mode: AgendaMode,
    anchor: LocalDate,
    onPreviousMonth: () -> Unit,
    onToggleMode: () -> Unit,
    onSearch: () -> Unit,
    onAdd: () -> Unit,
    onToday: () -> Unit,
    onWeek: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().padding(start = 4.dp, end = 8.dp, top = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onPreviousMonth) {
            Icon(Icons.AutoMirrored.Outlined.ArrowBack, "上个月", tint = InkDark)
        }
        Text(
            if (mode == AgendaMode.MONTH) "${anchor.year}年" else chineseMonth(anchor.monthValue),
            color = InkDark,
            fontSize = if (mode == AgendaMode.MONTH) 32.sp else 40.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(start = 2.dp),
        )
        Spacer(Modifier.weight(1f))
        IconButton(onClick = onToggleMode) {
            Icon(
                if (mode == AgendaMode.LIST) Icons.Outlined.CalendarMonth else Icons.AutoMirrored.Outlined.List,
                if (mode == AgendaMode.LIST) "月历" else "日程列表",
                tint = BrandGreen,
            )
        }
        IconButton(onClick = onSearch) { Icon(Icons.Outlined.Search, "搜索课程", tint = BrandGreen) }
        IconButton(onClick = onAdd) { Icon(Icons.Outlined.Add, "添加课程", tint = BrandGreen) }
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 0.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        TextButton(onClick = onToday) { Text("今天", color = BrandGreen) }
        TextButton(onClick = onWeek) { Text("周课表", color = InkMid) }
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
    onCourseClick: (CourseBlock) -> Unit,
) {
    val days = remember(anchor, occurrences, termStart, termWeeks) {
        val termEnd = termStart.plusWeeks(termWeeks.toLong()).minusDays(1)
        val end = minOf(anchor.plusDays(62), termEnd)
        val dates = sortedSetOf<LocalDate>()
        dates.add(anchor)
        if (!end.isBefore(anchor)) {
            occurrences.keys.asSequence()
                .filter { it in anchor..end }
                .forEach(dates::add)
        }
        dates.map { AgendaDay(it, occurrences[it].orEmpty()) }
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 126.dp),
    ) {
        items(days, key = { it.date.toString() }) { day ->
            AgendaDayHeader(day.date, day.date == today)
            day.courses.forEachIndexed { index, course ->
                AgendaCourseRow(course, periodTimes, onClick = { onCourseClick(course) })
                if (index < day.courses.lastIndex) {
                    HorizontalDivider(
                        Modifier.padding(start = 80.dp, end = 48.dp),
                        color = Hairline.copy(alpha = 0.75f),
                    )
                }
            }
            Spacer(Modifier.height(26.dp))
        }
        if (days.sumOf { it.courses.size } == 0) {
            item {
                Text(
                    "这段时间没有课程\n点右上角 + 可以手动添加",
                    modifier = Modifier.fillMaxWidth().padding(top = 70.dp),
                    textAlign = TextAlign.Center,
                    color = InkGray,
                    lineHeight = 24.sp,
                )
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
            color = if (highlighted) BrandGreen else InkDark,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.weight(1f))
        Text(lunarDateFullText(date), color = InkGray, fontSize = 17.sp)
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
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 48.dp, end = 48.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .width(5.dp)
                .height(64.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(paletteFor(course.name).dot),
        )
        Column(Modifier.padding(start = 18.dp).weight(1f)) {
            Text(
                course.name,
                color = InkDark,
                fontSize = 22.sp,
                fontWeight = FontWeight.Normal,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.LocationOn, null, Modifier.size(17.dp), tint = InkGray)
                Spacer(Modifier.width(4.dp))
                Text(
                    listOf(course.campus, course.place).filter { it.isNotBlank() }.joinToString(" "),
                    color = InkGray,
                    fontSize = 16.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(timeChinese(start), color = InkDark, fontSize = 20.sp)
            Text(timeChinese(end), color = InkGray, fontSize = 20.sp)
        }
    }
}

@Composable
private fun AgendaMonths(
    anchor: LocalDate,
    today: LocalDate,
    occurrences: Map<LocalDate, List<CourseBlock>>,
    onPick: (LocalDate) -> Unit,
) {
    val first = YearMonth.from(anchor)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 126.dp),
    ) {
        items(listOf(first, first.plusMonths(1)), key = { it.toString() }) { month ->
            Text(
                chineseMonth(month.monthValue),
                modifier = Modifier.padding(horizontal = 48.dp, vertical = 12.dp),
                color = InkDark,
                fontSize = 42.sp,
                fontWeight = FontWeight.Bold,
            )
            MonthGrid(month, anchor, today, occurrences, onPick)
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
            Text(
                day,
                modifier = Modifier.weight(1f),
                textAlign = TextAlign.Center,
                color = InkGray,
                fontSize = 17.sp,
            )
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
    val highlighted = date == selected || date == today
    Column(
        Modifier
            .fillMaxWidth()
            .height(80.dp)
            .padding(2.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(if (highlighted) BrandGreen else Color.Transparent)
            .clickable { onPick(date) }
            .padding(top = 5.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            date.dayOfMonth.toString(),
            color = if (highlighted) Color.White else InkDark,
            fontSize = 22.sp,
            fontWeight = if (highlighted) FontWeight.Bold else FontWeight.Normal,
        )
        Text(
            lunarDateText(date),
            color = if (highlighted) Color.White.copy(alpha = 0.85f) else InkGray,
            fontSize = 12.sp,
            maxLines = 1,
        )
        Row(
            Modifier.padding(top = 5.dp),
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            courses.take(4).forEach { course ->
                Box(
                    Modifier
                        .size(5.dp)
                        .clip(CircleShape)
                        .background(if (highlighted) Color.White else paletteFor(course.name).dot),
                )
            }
        }
    }
}

@Composable
private fun AgendaSearchDialog(
    courses: List<CourseBlock>,
    onDismiss: () -> Unit,
    onCourseClick: (CourseBlock) -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    val results = courses.filter {
        query.isBlank() || it.name.contains(query, true) || it.teacher.contains(query, true) || it.place.contains(query, true)
    }.distinctBy { listOf(it.name, it.teacher, it.place, it.dayOfWeek, it.startPeriod) }.take(50)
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
                    items(results) { course ->
                        Column(
                            Modifier.fillMaxWidth().clickable { onCourseClick(course) }.padding(vertical = 12.dp),
                        ) {
                            Text(course.name, color = InkDark, fontWeight = FontWeight.SemiBold)
                            Text(
                                listOf(shortWeekday(LocalDate.now().with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY)).plusDays((course.dayOfWeek - 1).toLong())), course.teacher, course.place)
                                    .filter { it.isNotBlank() }.joinToString(" · "),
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
private fun AgendaCourseDetail(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    onDismiss: () -> Unit,
) {
    val start = periodTimes.getOrNull(course.startPeriod - 1)?.startText() ?: "--:--"
    val end = periodTimes.getOrNull(course.endPeriod - 1)?.endText() ?: "--:--"
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(course.name) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("时间：$start–$end · 第${course.startPeriod}–${course.endPeriod}节")
                Text("地点：${listOf(course.campus, course.place).filter { it.isNotBlank() }.joinToString(" ")}")
                Text("教师：${course.teacher.ifBlank { "未填写" }}")
                Text("周次：${course.weeksText.ifBlank { course.weeks.joinToString("、") }}")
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
            TextButton(
                enabled = name.isNotBlank(),
                onClick = {
                    val d = day.toIntOrNull()?.coerceIn(1, 7) ?: 1
                    val s = start.toIntOrNull()?.coerceIn(1, 13) ?: 1
                    val e = end.toIntOrNull()?.coerceIn(s, 13) ?: s
                    val sw = startWeek.toIntOrNull()?.coerceIn(1, termWeeks) ?: 1
                    val ew = endWeek.toIntOrNull()?.coerceIn(sw, termWeeks) ?: sw
                    onSave(CustomCourse(name.trim(), place.trim(), teacher.trim(), d, s, e, sw, ew))
                },
            ) { Text("保存") }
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
