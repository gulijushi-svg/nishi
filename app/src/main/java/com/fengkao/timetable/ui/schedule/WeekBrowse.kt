package com.fengkao.timetable.ui.schedule

import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import coil.size.Size
import com.fengkao.timetable.data.local.WallpaperConfig
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CampusCard
import com.fengkao.timetable.ui.theme.CoursePalette
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.OnBrandInk
import com.fengkao.timetable.ui.theme.paletteFor
import com.fengkao.timetable.widget.WidgetText
import java.io.File
import java.time.LocalDate

private val DayChars = listOf("一", "二", "三", "四", "五", "六", "日")

/** 底栏是浮在内容上的，高度按底栏本体估算，系统导航条另加。 */
internal val FloatingTabClearance = 112.dp

private val LeftColumn = 36.dp
private val BlockShape = RoundedCornerShape(6.dp)

// 日程页承载周标题，ScheduleScreen 在其下切换浏览与排课。通过局部值共享同一张背景。
internal data class ScheduleWallpaper(val file: File, val config: WallpaperConfig)
internal val LocalScheduleWallpaper = compositionLocalOf<ScheduleWallpaper?> { null }

internal fun activeWallpaper(file: File?, config: WallpaperConfig): ScheduleWallpaper? =
    if (config.enabled && file != null && config.revision > 0L) ScheduleWallpaper(file, config) else null

/** 模糊只作用于图片层。预览和实际网格共用解码缓存，拖动滑杆不会重建请求。 */
@Composable
internal fun ScheduleWallpaperLayer(
    wallpaperFile: File?,
    wallpaperConfig: WallpaperConfig,
    modifier: Modifier = Modifier,
    sample: @Composable () -> Unit = {},
) {
    Box(modifier) {
        val blur = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && wallpaperConfig.blurDp > 0) {
            Modifier.blur(wallpaperConfig.blurDp.dp)
        } else Modifier
        if (wallpaperFile != null && wallpaperConfig.enabled && wallpaperConfig.revision > 0L) {
            val context = LocalContext.current
            val request = remember(context, wallpaperFile, wallpaperConfig.revision) {
                val key = "wallpaper_${wallpaperConfig.revision}"
                ImageRequest.Builder(context).data(wallpaperFile)
                    .memoryCacheKey(key).diskCacheKey(key)
                    .size(Size.ORIGINAL).crossfade(true).build()
            }
            AsyncImage(
                model = request, contentDescription = null, contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize().then(blur),
            )
        } else {
            Box(Modifier.matchParentSize().then(blur)) { sample() }
        }
        val scrim = if (IsDark) Color(0xFF0A0C10) else Color.White
        Box(Modifier.matchParentSize().background(scrim.copy(alpha = wallpaperConfig.scrimPercent / 100f)))
    }
}

/** 在低遮罩照片上单独保护坐标轴和标题，不额外洗白整张照片。 */
internal fun WallpaperConfig.axisBackground(): Color {
    val scrim = scrimPercent / 100f
    val target = if (IsDark) 0.86f else 0.92f
    return CampusCard.copy(alpha = ((target - scrim) / (1f - scrim)).coerceIn(0.16f, target))
}

internal fun Modifier.courseSurface(container: Color, shape: Shape, wallpaperConfig: WallpaperConfig?): Modifier {
    val base = clip(shape)
    if (wallpaperConfig == null) return base.background(container)
    val blockAlpha = wallpaperConfig.cardAlphaPercent / 100f
    return base.background(container.copy(alpha = blockAlpha))
        .border(0.6.dp, Color.White.copy(alpha = if (IsDark) 0.16f else 0.55f), shape)
}

// 按最暗的照片校准小字。保留课程色相，越透明墨色越深；低于 65% 时只托亮文字区域。
internal fun Color.courseInk(config: WallpaperConfig?): Color {
    if (config == null || config.cardAlphaPercent == 100) return this
    val opacity = config.cardAlphaPercent / 100f
    val scale = opacity * opacity
    return copy(red = red * scale, green = green * scale, blue = blue * scale)
}

internal fun Modifier.courseLabel(config: WallpaperConfig?): Modifier {
    if (config == null || config.cardAlphaPercent >= 65) return this
    return background(Color.White.copy(alpha = (65 - config.cardAlphaPercent) / 100f), RoundedCornerShape(3.dp))
}

@Composable
internal fun ScheduleGridLayer(
    modifier: Modifier,
    wallpaper: ScheduleWallpaper?,
    scroll: ScrollState? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scrolling = if (scroll != null) Modifier.verticalScroll(scroll) else Modifier
    if (wallpaper == null) {
        Column(modifier.then(scrolling), content = content)
    } else {
        Box(modifier) {
            ScheduleWallpaperLayer(wallpaper.file, wallpaper.config, Modifier.matchParentSize())
            Column(Modifier.fillMaxWidth().then(scrolling), content = content)
        }
    }
}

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
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onPrevious, enabled = canGoBack) {
            Icon(
                Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                contentDescription = "上一周",
                tint = if (canGoBack) InkDark else InkGray.copy(alpha = 0.4f),
            )
        }
        Text(
            "第 $week 周",
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClick = onPickWeek, role = Role.Button)
                .padding(vertical = 4.dp)
                .semantics { contentDescription = "第${week}周，选择周次" },
            color = InkDark,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            maxLines = 1,
        )
        IconButton(onClick = onNext, enabled = canGoForward) {
            Icon(
                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = "下一周",
                tint = if (canGoForward) InkDark else InkGray.copy(alpha = 0.4f),
            )
        }
    }
    Text(
        weekRangeTitle(weekStart, weekStart.plusDays(6)),
        modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
        color = InkGray,
        fontSize = 15.sp,
        textAlign = TextAlign.Center,
        maxLines = 1,
    )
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
    wallpaperFile: File? = null,
    wallpaperConfig: WallpaperConfig = WallpaperConfig(),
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
    // 嵌入日程时整屏只绘制一次背景，滚动网格和切周都不移动照片。
    val standalone = activeWallpaper(wallpaperFile, wallpaperConfig)
    val config = (standalone ?: LocalScheduleWallpaper.current)?.config
    val axis = config?.axisBackground() ?: Color.Transparent
    ScheduleGridLayer(
        wallpaper = standalone,
        scroll = scroll,
        modifier = modifier
            .fillMaxSize()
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
            },
    ) {
        Column(Modifier.fillMaxWidth().background(if (config == null) CampusCard else Color.Transparent)) {
            WeekdayHeader(weekStart, highlight, today, axis)
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(rowHeight * periodCount),
            ) {
                TimelineAndLines(periodCount, periodTimes, rowHeight, axis)
                Row(Modifier.fillMaxSize()) {
                    Spacer(Modifier.width(LeftColumn))
                    for (day in 1..7) {
                        val date = weekStart.plusDays((day - 1).toLong())
                        Box(Modifier.weight(1f).fillMaxHeight()) {
                            if (date == highlight) {
                                Box(Modifier.fillMaxSize().background(BrandInk.copy(alpha = 0.08f)))
                            }
                            byDay[day].orEmpty().forEach { group ->
                                val start = group.minOf { it.startPeriod }
                                val end = group.maxOf { it.endPeriod }
                                val top = rowHeight * (start - 1) + 1.dp
                                val height = rowHeight * (end - start + 1) - 2.dp
                                if (group.size == 1) {
                                    CourseBlockView(
                                        course = group.first(),
                                        wallpaperConfig = config,
                                        paletteMap = paletteMap,
                                        nameOverrides = nameOverrides,
                                        modifier = Modifier
                                            .offset(y = top)
                                            .height(height)
                                            .padding(horizontal = 1.dp),
                                        onClick = { onCourseClick(group.first()) },
                                    )
                                } else {
                                    ConflictBlock(
                                        courses = group,
                                        wallpaperConfig = config,
                                        paletteMap = paletteMap,
                                        nameOverrides = nameOverrides,
                                        modifier = Modifier
                                            .offset(y = top)
                                            .height(height)
                                            .padding(horizontal = 1.dp),
                                        onCourseClick = onCourseClick,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(FloatingTabClearance + nav))
    }
}

@Composable
private fun WeekdayHeader(weekStart: LocalDate, highlight: LocalDate, today: LocalDate, background: Color) {
    // 高度跟着两行字走。写死高度时日期会画出标题，被第 1 节的课程块盖住。
    Row(
        Modifier.fillMaxWidth().background(background).padding(bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(LeftColumn).height(36.dp))
        for (day in 1..7) {
            val date = weekStart.plusDays((day - 1).toLong())
            val focused = date == highlight
            val isToday = date == today
            val labelColor = when {
                focused -> OnBrandInk
                isToday -> InkDark
                else -> InkMid
            }
            Column(
                Modifier
                    .weight(1f)
                    .padding(horizontal = 1.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(
                        when {
                            focused -> BrandInk
                            isToday -> BrandGreenSoft
                            else -> Color.Transparent
                        },
                    )
                    .padding(vertical = 3.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    if (isToday) "今" else DayChars[day - 1],
                    color = labelColor,
                    fontSize = 12.sp,
                    lineHeight = 14.sp,
                    fontWeight = if (focused || isToday) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1,
                )
                Text(
                    date.dayOfMonth.toString(),
                    color = labelColor,
                    fontSize = 12.sp,
                    lineHeight = 14.sp,
                    fontWeight = if (focused || isToday) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun TimelineAndLines(periodCount: Int, periodTimes: List<PeriodTime>, rowHeight: Dp, axis: Color) {
    Row(Modifier.fillMaxSize()) {
        Column(Modifier.width(LeftColumn).fillMaxHeight().background(axis)) {
            for (period in 1..periodCount) {
                val start = periodTimes.getOrNull(period - 1)?.startText().orEmpty()
                Column(
                    Modifier.fillMaxWidth().height(rowHeight),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text(
                        period.toString(),
                        color = InkDark,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                    if (start.isNotEmpty()) {
                        Text(start, color = InkGray, fontSize = 8.sp, maxLines = 1)
                    }
                }
            }
        }
        Canvas(Modifier.weight(1f).fillMaxHeight()) {
            val row = size.height / periodCount
            val col = size.width / 7f
            val stroke = if (axis == Color.Transparent) 1.dp.toPx() else 0.6.dp.toPx()
            val line = if (axis == Color.Transparent) Hairline else InkDark.copy(alpha = 0.17f)
            for (period in 0..periodCount) {
                val y = period * row
                drawLine(line, Offset(0f, y), Offset(size.width, y), strokeWidth = stroke)
            }
            for (day in 0..7) {
                val x = day * col
                drawLine(line, Offset(x, 0f), Offset(x, size.height), strokeWidth = stroke)
            }
        }
    }
}

@Composable
private fun CourseBlockView(
    course: CourseBlock,
    wallpaperConfig: WallpaperConfig?,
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
            .courseSurface(palette.container, BlockShape, wallpaperConfig)
            .clickable(onClick = onClick, role = Role.Button)
            .padding(horizontal = 3.dp, vertical = 2.dp)
            .semantics { contentDescription = course.name },
    ) {
        Text(
            name,
            modifier = Modifier.courseLabel(wallpaperConfig),
            color = palette.title.courseInk(wallpaperConfig),
            fontSize = 12.sp,
            lineHeight = 14.sp,
            fontWeight = FontWeight.Bold,
            maxLines = if (showRoom) (span + 1).coerceAtMost(4) else (span * 2).coerceAtMost(5),
            overflow = TextOverflow.Ellipsis,
        )
        if (showRoom) {
            Text(
                WidgetText.abbrRoom(course.place),
                modifier = Modifier.courseLabel(wallpaperConfig),
                color = palette.body.courseInk(wallpaperConfig),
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
    wallpaperConfig: WallpaperConfig?,
    paletteMap: Map<String, CoursePalette>,
    nameOverrides: Map<String, String>,
    modifier: Modifier,
    onCourseClick: (CourseBlock) -> Unit,
) {
    val accent = paletteMap[courses.first().name] ?: paletteFor(courses.first().name)
    Column(
        modifier
            .fillMaxWidth()
            .courseSurface(accent.container, BlockShape, wallpaperConfig)
            .border(if (wallpaperConfig == null) 1.dp else 1.6.dp, MaterialTheme.colorScheme.error, BlockShape)
            .padding(horizontal = 2.dp, vertical = 1.dp)
            .semantics { contentDescription = "冲突，${courses.joinToString("、") { it.name }}" },
    ) {
        Text(
            "冲突",
            modifier = Modifier.courseLabel(wallpaperConfig),
            color = Color(0xFF94162B).courseInk(wallpaperConfig),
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
                    .courseLabel(wallpaperConfig)
                    .clickable(onClick = { onCourseClick(course) }, role = Role.Button)
                    .padding(vertical = 1.dp),
                color = palette.title.courseInk(wallpaperConfig),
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
