package com.fengkao.timetable.ui.schedule

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.design.cardSurface
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CoursePalette
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkFaint
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.widget.WidgetText
import java.time.LocalDate

private val DayChars = listOf("一", "二", "三", "四", "五", "六", "日")

/** 底栏是浮在内容上的，高度按底栏本体估算，系统导航条另加。 */
internal val FloatingTabClearance = 112.dp

private val LeftColumn = 36.dp
private val BlockShape = RoundedCornerShape(8.dp)

@Composable
internal fun WeekBrowseHeader(
    week: Int,
    termWeeks: Int,
    weekStart: LocalDate,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onPickWeek: () -> Unit,
) {
    val canGoBack = week > 1
    val canGoForward = week < termWeeks
    Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 8.dp)) {
        Text(
            weekRangeTitle(weekStart, weekStart.plusDays(6)),
            color = InkGray,
            style = AppType.footnote,
            maxLines = 1,
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = onPickWeek, role = Role.Button)
                    .semantics(mergeDescendants = true) { contentDescription = "第${week}周，选择周次" },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("第 $week 周", color = InkDark, style = AppType.title1, maxLines = 1)
                Icon(Icons.Outlined.ExpandMore, null, Modifier.padding(start = 2.dp).size(22.dp), tint = InkGray)
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = onPrevious, enabled = canGoBack, modifier = Modifier.size(44.dp)) {
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                    contentDescription = "上一周",
                    tint = if (canGoBack) InkMid else InkFaint,
                )
            }
            IconButton(onClick = onNext, enabled = canGoForward, modifier = Modifier.size(44.dp)) {
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                    contentDescription = "下一周",
                    tint = if (canGoForward) InkMid else InkFaint,
                )
            }
        }
    }
}

/**
 * 周课表浏览布局。直接画出当前周，不播切换动画，所以连续点箭头时
 * 屏幕上永远是最后一次选择的那一周。
 */
@Composable
internal fun WeekBrowseGrid(
    weekStart: LocalDate,
    courses: List<CourseBlock>,
    periodTimes: List<PeriodTime>,
    periodCount: Int,
    focusedDate: LocalDate,
    today: LocalDate,
    paletteMap: Map<String, CoursePalette>,
    nameOverrides: Map<String, String>,
    onCourseClick: (CourseBlock) -> Unit,
    onWeekSwipe: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val fontScale = LocalDensity.current.fontScale.coerceIn(1f, 1.35f)
    val rowHeight = 50.dp * fontScale
    val highlight = shiftWeekday(focusedDate, weekStart)
    val byDay = remember(courses) {
        courses.groupBy { it.dayOfWeek }.mapValues { (_, day) -> clusterDayCourses(day) }
    }
    val scroll = rememberScrollState()
    val swipe by rememberUpdatedState(onWeekSwipe)
    val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Column(
        modifier
            .fillMaxSize()
            .padding(bottom = FloatingTabClearance + nav)
            .pointerInput(Unit) {
                var acc = 0f
                detectHorizontalDragGestures(
                    onDragStart = { acc = 0f },
                    onDragEnd = {
                        if (acc < -90f) swipe(1) else if (acc > 90f) swipe(-1)
                    },
                    onDragCancel = { acc = 0f },
                ) { change, amount ->
                    acc += amount
                    change.consume()
                }
            }
            .verticalScroll(scroll),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp).cardSurface(AppShape.tile).padding(top = 8.dp, end = 4.dp)) {
            WeekdayHeader(weekStart, highlight, today)
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(rowHeight * periodCount),
            ) {
                TimelineAndLines(periodCount, periodTimes, rowHeight)
                Row(Modifier.fillMaxSize()) {
                    Spacer(Modifier.width(LeftColumn))
                    for (day in 1..7) {
                        val date = weekStart.plusDays((day - 1).toLong())
                        Box(Modifier.weight(1f).fillMaxHeight()) {
                            if (date == highlight) {
                                Box(Modifier.fillMaxSize().background(BrandInk.copy(alpha = 0.07f)))
                            }
                            byDay[day].orEmpty().forEach { group ->
                                val start = group.minOf { it.startPeriod }
                                val end = group.maxOf { it.endPeriod }
                                val top = rowHeight * (start - 1) + 1.dp
                                val height = rowHeight * (end - start + 1) - 2.dp
                                if (group.size == 1) {
                                    CourseBlockView(
                                        course = group.first(),
                                        paletteMap = paletteMap,
                                        nameOverrides = nameOverrides,
                                        modifier = Modifier
                                            .offset(y = top)
                                            .height(height)
                                            .padding(horizontal = 1.5.dp),
                                        onClick = { onCourseClick(group.first()) },
                                    )
                                } else {
                                    ConflictBlock(
                                        courses = group,
                                        paletteMap = paletteMap,
                                        nameOverrides = nameOverrides,
                                        modifier = Modifier
                                            .offset(y = top)
                                            .height(height)
                                            .padding(horizontal = 1.5.dp),
                                        onCourseClick = onCourseClick,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun WeekdayHeader(weekStart: LocalDate, highlight: LocalDate, today: LocalDate) {
    // 高度跟着两行字走。写死高度时日期会画出标题，被第 1 节的课程块盖住。
    Row(
        Modifier.fillMaxWidth().padding(bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(LeftColumn).height(36.dp))
        for (day in 1..7) {
            val date = weekStart.plusDays((day - 1).toLong())
            val focused = date == highlight
            val isToday = date == today
            val labelColor = when {
                focused -> Color.White
                isToday -> BrandInk
                else -> InkDark
            }
            val weekdayColor = if (focused || isToday) labelColor else InkGray
            Column(
                Modifier
                    .weight(1f)
                    .padding(horizontal = 1.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(
                        when {
                            focused -> BrandGreen
                            isToday -> BrandGreenSoft
                            else -> Color.Transparent
                        },
                    )
                    .padding(vertical = 5.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    if (isToday) "今" else DayChars[day - 1],
                    color = weekdayColor,
                    fontSize = 11.sp,
                    lineHeight = 14.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                )
                Text(
                    date.dayOfMonth.toString(),
                    color = labelColor,
                    fontSize = 14.sp,
                    lineHeight = 17.sp,
                    fontWeight = if (focused || isToday) FontWeight.Bold else FontWeight.SemiBold,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun TimelineAndLines(periodCount: Int, periodTimes: List<PeriodTime>, rowHeight: Dp) {
    Row(Modifier.fillMaxSize()) {
        Column(Modifier.width(LeftColumn).fillMaxHeight()) {
            for (period in 1..periodCount) {
                val start = periodTimes.getOrNull(period - 1)?.startText().orEmpty()
                Column(
                    Modifier.fillMaxWidth().height(rowHeight),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text(
                        period.toString(),
                        color = InkMid,
                        fontSize = 13.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                    if (start.isNotEmpty()) {
                        Text(start, color = InkGray, fontSize = 9.sp, lineHeight = 11.sp, maxLines = 1)
                    }
                }
            }
        }
        Canvas(Modifier.weight(1f).fillMaxHeight()) {
            // 只画横线：竖向由课程块自己对齐成列，少一组线，课表不再像表格。
            val row = size.height / periodCount
            val stroke = 1.dp.toPx()
            for (period in 0 until periodCount) {
                val y = period * row
                drawLine(Hairline, Offset(0f, y), Offset(size.width, y), strokeWidth = stroke)
            }
        }
    }
}

@Composable
private fun CourseBlockView(
    course: CourseBlock,
    paletteMap: Map<String, CoursePalette>,
    nameOverrides: Map<String, String>,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val palette = paletteMap[course.name] ?: paletteFor(course.name)
    val name = browseName(course, nameOverrides)
    val span = (course.endPeriod - course.startPeriod + 1).coerceAtLeast(1)
    val showRoom = course.place.isNotBlank() && span >= 2
    Column(
        modifier
            .fillMaxWidth()
            .clip(BlockShape)
            .background(palette.container)
            .clickable(onClick = onClick, role = Role.Button)
            .padding(horizontal = 4.dp, vertical = 3.dp)
            .semantics { contentDescription = course.name },
    ) {
        Text(
            name,
            color = palette.title,
            fontSize = 12.sp,
            lineHeight = 14.sp,
            fontWeight = FontWeight.Bold,
            maxLines = if (showRoom) (span + 1).coerceAtMost(4) else (span * 2).coerceAtMost(5),
            overflow = TextOverflow.Ellipsis,
        )
        if (showRoom) {
            Text(
                WidgetText.abbrRoom(course.place),
                color = palette.body,
                fontSize = 9.sp,
                lineHeight = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun ConflictBlock(
    courses: List<CourseBlock>,
    paletteMap: Map<String, CoursePalette>,
    nameOverrides: Map<String, String>,
    modifier: Modifier,
    onCourseClick: (CourseBlock) -> Unit,
) {
    val accent = paletteMap[courses.first().name] ?: paletteFor(courses.first().name)
    Column(
        modifier
            .fillMaxWidth()
            .clip(BlockShape)
            .background(accent.container)
            .border(1.dp, MaterialTheme.colorScheme.error, BlockShape)
            .padding(horizontal = 2.dp, vertical = 1.dp)
            .semantics { contentDescription = "冲突，${courses.joinToString("、") { it.name }}" },
    ) {
        Text(
            "冲突",
            color = MaterialTheme.colorScheme.error,
            fontSize = 9.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
        )
        courses.forEach { course ->
            val palette = paletteMap[course.name] ?: paletteFor(course.name)
            Text(
                browseName(course, nameOverrides),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(4.dp))
                    .clickable(onClick = { onCourseClick(course) }, role = Role.Button)
                    .padding(vertical = 1.dp),
                color = palette.title,
                fontSize = 11.sp,
                lineHeight = 13.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun browseName(course: CourseBlock, overrides: Map<String, String>): String {
    val cleaned = WidgetText.cleanName(course.name)
    return WidgetText.shortName(cleaned, overrides).ifBlank { course.name }
}

/** 浏览页底部让开浮层底栏和系统导航条。列表、月历共用同一段空隙。 */
@Composable
internal fun agendaBottomPadding(): Dp =
    FloatingTabClearance + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
