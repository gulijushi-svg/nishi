package com.fengkao.timetable.ui.schedule

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.local.WallpaperConfig
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CoursePalette
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.paletteFor
import java.io.File
import java.time.LocalDate

private val DAY_CHARS = listOf("一", "二", "三", "四", "五", "六", "日")
private val MONTH_EN = listOf(
    "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"
)

private val RowHeight = 64.dp

/** 供排课面板把课表滚到当前草稿时段用（网格行高 + 表头高度） */
internal val ScheduleRowHeight = RowHeight
private val LeftColumnWidth = 58.dp
/** 横轴（表头）行高：配合表头文字的显式 lineHeight 收紧，由原 60dp 降到 46dp */
private val HeaderHeight = 46.dp
internal val ScheduleHeaderHeight = HeaderHeight

/** 暖红日期字在浅色和深色遮罩上均需保持小字对比度。 */
private val TodayAccent: Color
    get() = if (IsDark) Color(0xFFFF9898) else Color(0xFFB23545)

/** 默认网格使用当前主题的卡片色。 */
private val GridBg: Color get() = com.fengkao.timetable.ui.theme.CampusCard
private val GridLine: Color
    get() = if (IsDark) Color.White.copy(alpha = 0.08f) else Color(0xFFF1F1F3)

/**
 * 二维网格（对照参考图）：
 * - 交叉角：月份（数字 + 英文缩写），强调色
 * - 横轴：单字星期 + 日期 + 圆点；周六/周日使用强调色；今日为“今” + 暖红点
 * - 纵轴：大节次号 + 紧凑起止时间；有背景图时单独保护文字对比度
 * - 课程为马卡龙色块，教师/教室沉底浅色遮罩内居中
 */
@Composable
fun ScheduleGrid(
    weekCourses: List<CourseBlock>,
    weekStart: LocalDate,
    today: LocalDate?,
    periodTimes: List<PeriodTime>,
    paletteMap: Map<String, CoursePalette> = emptyMap(),
    showWeekend: Boolean = true,
    draft: GridDraft? = null,
    onCourseClick: (CourseBlock) -> Unit,
    modifier: Modifier = Modifier,
    wallpaperFile: File? = null,
    wallpaperConfig: WallpaperConfig = WallpaperConfig(),
) {
    // 只由设置决定：勾选“显示周六 / 周日”就恒显示 7 列（即使当周末没课），
    // 避免列数随周次忽宽忽窄、也避免开关看起来“失灵”。
    val shownDays = if (showWeekend) 1..7 else 1..5
    val maxPeriod = maxOf(8, periodTimes.size, weekCourses.maxOfOrNull { it.endPeriod } ?: 8)
    val coursesByDay = remember(weekCourses, showWeekend) {
        shownDays.associateWith { day -> weekCourses.filter { it.dayOfWeek == day } }
    }
    val narrow = shownDays.last > 5
    // 排课视图有自己的不透明圆角卡片，需在卡片内铺满同一张背景。
    val wallpaper = activeWallpaper(wallpaperFile, wallpaperConfig) ?: LocalScheduleWallpaper.current
    val axis = wallpaper?.config?.axisBackground()
    val weekendColor = BrandInk

    ScheduleGridLayer(modifier, wallpaper) {
        // ---- 横轴：交叉角月份（强调色）+ 单字星期 + 日期 + 圆点 ----
        Row(
            Modifier
                .fillMaxWidth()
                .height(HeaderHeight)
                .background(axis ?: GridBg)
        ) {
            Box(
                Modifier
                    .width(LeftColumnWidth)
                    .fillMaxHeight(),
                // 月份始终居中于两轴交点
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        "${weekStart.monthValue}",
                        fontSize = 20.sp,
                        lineHeight = 21.sp,
                        fontWeight = FontWeight.Bold,
                        color = BrandInk,
                    )
                    Text(
                        MONTH_EN[weekStart.monthValue - 1],
                        fontSize = 8.sp,
                        lineHeight = 10.sp,
                        letterSpacing = 1.sp,
                        color = BrandInk,
                    )
                }
            }
            shownDays.forEach { day ->
                val date = weekStart.plusDays((day - 1).toLong())
                val isToday = today != null && today == date
                val isWeekend = day >= 6
                val dayColor = when {
                    isToday -> TodayAccent
                    isWeekend -> weekendColor
                    else -> InkMid
                }
                Box(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            if (isToday) "今" else DAY_CHARS[day - 1],
                            // 横轴字号：14.3sp 调小 20% → 11.44sp
                            fontSize = 11.44.sp,
                            lineHeight = 13.sp,
                            fontWeight = if (isToday || isWeekend) FontWeight.SemiBold else FontWeight.Medium,
                            color = dayColor,
                        )
                        Text(
                            "${date.dayOfMonth}",
                            // 横轴字号：10.4sp 调小 20% → 8.32sp
                            fontSize = 8.32.sp,
                            lineHeight = 10.sp,
                            color = when {
                                isToday -> TodayAccent
                                isWeekend -> weekendColor
                                else -> InkGray
                            },
                        )
                        Spacer(Modifier.height(2.dp))
                        Box(
                            Modifier
                                .size(3.dp)
                                .clip(CircleShape)
                                .background(
                                    when {
                                        isToday -> TodayAccent
                                        else -> InkGray.copy(alpha = 0.35f)
                                    }
                                )
                        )
                    }
                }
            }
        }

        // ---- 主体：时间轴 + 网格 ----
        Box(
            Modifier
                .fillMaxWidth()
                .height(RowHeight * maxPeriod)
        ) {
            Row(Modifier.fillMaxSize()) {
                Column(
                    Modifier
                        .width(LeftColumnWidth)
                        .fillMaxHeight()
                        .background(axis ?: Color.Transparent)
                ) {
                    for (p in 1..maxPeriod) {
                        val pt = periodTimes.getOrNull(p - 1)
                        Box(
                            Modifier.fillMaxWidth().height(RowHeight),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                // 节次号：主信息
                                Text(
                                    "$p",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = InkDark,
                                )
                                Spacer(Modifier.height(1.dp))
                                // 上课 / 下课时间紧凑排列
                                Text(
                                    pt?.startText() ?: " ",
                                    fontSize = 9.sp,
                                    lineHeight = 10.sp,
                                    color = InkMid,
                                )
                                Text(
                                    pt?.endText() ?: " ",
                                    fontSize = 9.sp,
                                    lineHeight = 10.sp,
                                    color = InkGray,
                                )
                            }
                        }
                    }
                }

                Box(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .background(if (wallpaper == null) GridBg else Color.Transparent)
                ) {
                    Canvas(Modifier.fillMaxSize()) {
                        val rowHeight = RowHeight.toPx()
                        val dayWidth = size.width / shownDays.count()
                        val stroke = if (wallpaper == null) 1.dp.toPx() else 0.6.dp.toPx()
                        val line = if (wallpaper == null) GridLine else InkDark.copy(alpha = 0.17f)
                        for (period in 0 until maxPeriod) {
                            val y = period * rowHeight
                            drawLine(line, Offset(0f, y), Offset(size.width, y), strokeWidth = stroke)
                        }
                        for (column in 0 until shownDays.count()) {
                            val x = column * dayWidth
                            drawLine(line, Offset(x, 0f), Offset(x, size.height), strokeWidth = stroke)
                        }
                    }
                    Row(Modifier.fillMaxSize()) {
                        shownDays.forEach { day ->
                            Box(Modifier.weight(1f).fillMaxHeight()) {
                                // 课程卡：位置与高度严格由节次决定
                                coursesByDay[day].orEmpty().forEach { course ->
                                    key(course.stableKey) {
                                        val top = ((course.startPeriod - 1) * RowHeight.value).dp + 3.dp
                                        val cardHeight =
                                            ((course.endPeriod - course.startPeriod + 1) * RowHeight.value).dp - 6.dp
                                        CourseCard(
                                            course = course,
                                            wallpaperConfig = wallpaper?.config,
                                            narrow = narrow,
                                            paletteMap = paletteMap,
                                            modifier = Modifier
                                                .offset(y = top)
                                                .height(cardHeight)
                                                .padding(horizontal = 2.dp),
                                            onClick = { onCourseClick(course) },
                                        )
                                    }
                                }
                                // 排课草稿：半透明幽灵卡，压在真课程上面才看得见冲突
                                draft?.slots?.forEachIndexed { index, slot ->
                                    if (slot.day != day) return@forEachIndexed
                                    key(index) {
                                        val top = ((slot.start - 1) * RowHeight.value).dp + 3.dp
                                        val cardHeight =
                                            ((slot.end - slot.start + 1) * RowHeight.value).dp - 6.dp
                                        GhostCard(
                                            title = draft.label.ifBlank { "新建课程" },
                                            wallpaperConfig = wallpaper?.config,
                                            place = draft.place,
                                            day = slot.day,
                                            start = slot.start,
                                            end = slot.end,
                                            conflict = index in draft.conflictIndexes,
                                            active = index == draft.activeIndex,
                                            narrow = narrow,
                                            modifier = Modifier
                                                .offset(y = top)
                                                .height(cardHeight)
                                                .padding(horizontal = 2.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 手势层：整个网格一块画布，按坐标换算成「周几 + 第几节」
            val currentDraft = androidx.compose.runtime.rememberUpdatedState(draft)
            if (draft != null) {
                val density = LocalDensity.current
                val leftPx = with(density) { LeftColumnWidth.toPx() }
                val rowPx = with(density) { RowHeight.toPx() }
                Box(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(rowPx, leftPx, showWeekend, maxPeriod) {
                            fun hit(pos: Offset): Pair<Int, Int>? {
                                val x = pos.x - leftPx
                                if (x < 0f) return null
                                val colW = size.width - leftPx
                                if (colW <= 0f) return null
                                val day = (x / (colW / shownDays.count())).toInt() + 1
                                val period = (pos.y / rowPx).toInt() + 1
                                return day.coerceIn(shownDays.first, shownDays.last) to
                                    period.coerceIn(1, maxPeriod)
                            }

                            awaitEachGesture {
                                val activeDraft = currentDraft.value ?: return@awaitEachGesture
                                val down = awaitFirstDown(requireUnconsumed = false)
                                val at = hit(down.position) ?: return@awaitEachGesture
                                // 命中的是不是已有草稿块？靠几何判断，不额外铺热区
                                val y = down.position.y
                                val draftHit = activeDraft.slots.indexOfFirst { s ->
                                    s.day == at.first &&
                                        y >= ((s.start - 1) * rowPx) && y < (s.end * rowPx)
                                }
                                val mode = when {
                                    draftHit < 0 -> ArrangeDragMode.NEW
                                    y - (activeDraft.slots[draftHit].start - 1) * rowPx < rowPx * 0.45f ->
                                        ArrangeDragMode.TOP
                                    (activeDraft.slots[draftHit].end * rowPx) - y < rowPx * 0.45f ->
                                        ArrangeDragMode.BOTTOM
                                    else -> ArrangeDragMode.MOVE
                                }
                                activeDraft.onGesture(
                                    GridGesture.Down(
                                        at.first,
                                        at.second,
                                        draftHit.takeIf { it >= 0 },
                                        mode,
                                    )
                                )
                                var moved = false
                                drag(down.id) { change ->
                                    change.consume()
                                    hit(change.position)?.let {
                                        moved = true
                                        (currentDraft.value ?: activeDraft).onGesture(GridGesture.Drag(it.first, it.second))
                                    }
                                }
                                if (!moved) {
                                    // 只是点了一下空白格：按一下的范围当两节连堂
                                    (currentDraft.value ?: activeDraft).onGesture(
                                        GridGesture.Drag(at.first, (at.second + 1).coerceAtMost(maxPeriod))
                                    )
                                }
                                (currentDraft.value ?: activeDraft).onGesture(GridGesture.Up)
                            }
                        }
                )
            }
        }
    }
}

/** 排课草稿卡：半透明底 + 虚线感描边，与真课程明显区分；撞课转红 */
@Composable
private fun GhostCard(
    title: String,
    wallpaperConfig: WallpaperConfig?,
    place: String,
    day: Int,
    start: Int,
    end: Int,
    conflict: Boolean,
    active: Boolean,
    narrow: Boolean,
    modifier: Modifier = Modifier,
) {
    val base = when {
        conflict -> Color(0xFFFFE4E6)
        wallpaperConfig != null -> BrandGreenSoft
        else -> BrandGreen.copy(alpha = 0.14f)
    }
    val ink = if (conflict) Color(0xFF991432) else BrandInk
    val label = if (wallpaperConfig != null) {
        Modifier.background(base.copy(alpha = 0.94f), RoundedCornerShape(3.dp))
    } else Modifier
    Column(
        modifier
            .fillMaxWidth()
            .alpha(if (wallpaperConfig != null) 1f else if (active) 0.96f else 0.80f)
            .courseSurface(base, RoundedCornerShape(5.dp), wallpaperConfig)
            .border(
                width = if (active) 1.5.dp else 1.dp,
                color = ink.copy(alpha = if (active) 0.95f else 0.45f),
                shape = RoundedCornerShape(5.dp),
            )
            .padding(horizontal = 2.dp, vertical = 3.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            if (conflict) "⚠ 撞课" else title,
            modifier = label,
            fontSize = if (narrow) 9.sp else 10.5.sp,
            lineHeight = if (narrow) 11.sp else 12.5.sp,
            fontWeight = FontWeight.Bold,
            color = ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
        Text(
            "周${DAY_CHARS[(day - 1).coerceIn(0, 6)]} $start-${end}节",
            modifier = label,
            fontSize = 8.sp,
            lineHeight = 10.sp,
            fontWeight = FontWeight.SemiBold,
            color = ink,
            maxLines = 1,
        )
        Spacer(Modifier.weight(1f))
        if (place.isNotBlank()) {
            Text(
                place,
                fontSize = 8.sp,
                lineHeight = 10.sp,
                color = ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(3.dp))
                    .background(if (conflict) Color.White.copy(alpha = 0.55f) else BrandGreenSoft)
                    .padding(horizontal = 2.dp, vertical = 1.dp),
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** 马卡龙课程卡：淡色底 + 同色系深色文字；名称顶部居中，教师/教室沉入底部浅色遮罩并居中 */
@Composable
private fun CourseCard(
    course: CourseBlock,
    wallpaperConfig: WallpaperConfig?,
    narrow: Boolean,
    paletteMap: Map<String, CoursePalette>,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val pal = paletteMap[course.name] ?: paletteFor(course.name)
    Column(
        modifier
            .shadow(elevation = 1.dp, shape = RoundedCornerShape(5.dp), clip = false)
            .fillMaxWidth()
            .courseSurface(pal.container, RoundedCornerShape(5.dp), wallpaperConfig)
            .clickable(onClick = onClick)
    ) {
        // 课程名（一级，顶部居中）
        Text(
            course.name,
            fontSize = if (narrow) 10.sp else 12.sp,
            lineHeight = if (narrow) 12.sp else 14.sp,
            fontWeight = FontWeight.Bold,
            color = pal.title.courseInk(wallpaperConfig),
            maxLines = if (narrow) 3 else 2,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .fillMaxWidth()
                .courseLabel(wallpaperConfig)
                .padding(horizontal = 4.dp, vertical = 4.dp),
        )
        Spacer(Modifier.weight(1f).heightIn(min = 2.dp))
        // 底部浅色遮罩：教师 + 教室（居中）
        if (course.teacher.isNotBlank() || course.place.isNotBlank()) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(Color.White.copy(alpha = 0.5f))
                    .padding(horizontal = 3.dp, vertical = 2.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (course.teacher.isNotBlank()) {
                    Text(
                        course.teacher,
                        fontSize = 9.sp,
                        lineHeight = 10.sp,
                        color = pal.body.courseInk(wallpaperConfig),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }
                if (course.place.isNotBlank()) {
                    Text(
                        course.place,
                        fontSize = if (narrow) 8.sp else 9.sp,
                        lineHeight = if (narrow) 9.sp else 11.sp,
                        color = if (wallpaperConfig == null) pal.body.copy(alpha = 0.85f)
                            else pal.body.courseInk(wallpaperConfig),
                        maxLines = if (narrow) 3 else 2,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}
