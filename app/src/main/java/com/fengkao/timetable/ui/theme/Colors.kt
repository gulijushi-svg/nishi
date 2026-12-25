package com.fengkao.timetable.ui.theme

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color

// ---------------- 动态主题状态（TimetableTheme 按 system dark 更新，全部组合期读取） ----------------
private var themeDark by mutableStateOf(false)

/** 当前是否深色模式 */
val IsDark: Boolean get() = themeDark

fun updateThemeDark(dark: Boolean) {
    themeDark = dark
}

// ---------------- 画布 / 卡片 ----------------
val SageBg: Color get() = if (themeDark) Color(0xFF060608) else Color(0xFFF5F5F7)
val CardWhite: Color get() = if (themeDark) Color(0xFF1C1C20) else Color(0xFFFFFFFF)
val Hairline: Color get() = if (themeDark) Color(0x24FFFFFF) else Color(0xFFE0E0E0)

// ---------------- 文字（iOS 语义色：label / secondary / tertiary） ----------------
val InkDark: Color get() = if (themeDark) Color(0xF5FFFFFF) else Color(0xFF1D1D1F)
// 次级文字也承载教室和时间；固定前景色，避免在渐变和玻璃卡片上叠加透明度。
val InkMid: Color get() = if (themeDark) Color(0xFFCCD3DE) else Color(0xFF505B6F)
val InkGray: Color get() = if (themeDark) Color(0xFFAEBBD1) else Color(0xFF606B7D)

// ---------------- 泥石主强调色：RGB 23 / 75 / 142 ----------------
val BrandGreen: Color get() = Color(0xFF174B8E)
/**
 * 品牌色用于“前景”（文字、图标、细线、进度条）时用这个：深色模式下 #174B8E 落在深色卡片上对比度只有 ~1.6:1，
 * 这里换成同色相的浅蓝，保证 ≥ 4.5:1。浅色模式与 BrandGreen 完全相同。
 * BrandGreen 本身继续用于填充背景（配白字）。
 */
val BrandInk: Color get() = if (themeDark) Color(0xFF8AB4F8) else Color(0xFF174B8E)
/** 放在 BrandInk 填充背景上的文字色 */
val OnBrandInk: Color get() = if (themeDark) Color(0xFF0B1F3A) else Color.White

/** 放在 InkDark 填充背景（深色模式下接近白色）上的文字/图标色，避免“白字白底”。 */
val OnInkDark: Color get() = if (themeDark) Color(0xFF1D1D1F) else Color.White

/** 卡片内的浅色胶囊/小块底色：浅色模式保持原来的半透明白，深色模式用深灰，配 InkDark/InkMid 文字。 */
val ChipSurface: Color get() = if (themeDark) Color(0xFF2E2E35) else Color.White.copy(alpha = 0.9f)

val BrandGreenSoft: Color get() = if (themeDark) Color(0xFF132C4F) else Color(0xFFE8EDF4)

internal val CampusCard: Color get() = if (themeDark) Color(0xFF1D2635) else Color.White
internal val CampusCardEdge: Color get() = if (themeDark) Color(0xFF303E52) else Color(0xFFDCE5F1)
internal val CampusHighlightInk = Color(0xFF142C53)
internal val CampusHighlightMuted = Color(0xFF395379)

internal fun campusBackground(): Brush = if (themeDark)
    Brush.verticalGradient(0f to Color(0xFF293C58), 0.42f to Color(0xFF111824), 1f to Color(0xFF111824))
else
    Brush.verticalGradient(0f to Color(0xFFEAF1FD), 0.46f to Color(0xFFF5F7FB), 1f to Color(0xFFF5F7FB))

internal fun campusHighlight(): Brush = Brush.horizontalGradient(
    listOf(Color(0xFFD8E8FC), Color(0xFFB9CFF0)),
)

// ---------------- 玻璃材质分层（亮：白系；暗：深灰 tile 系） ----------------
val GlassSurfaceColor: Color get() = if (themeDark) Color(0xFF222228) else Color.White
val GlassControlColor: Color get() = if (themeDark) Color(0xFF2E2E35) else Color(0xFFF3F5F8)
val GlassElevatedColor: Color get() = if (themeDark) Color(0xFF303038) else Color.White
val GlassSelectedColor: Color get() = if (themeDark) Color(0xFF3A3A44) else Color(0xFFE8F2EC)
val GlassEdge: Color get() = if (themeDark) Color.White.copy(alpha = 0.18f) else Color(0xFFE2E8F0)
val SheetColor: Color get() = if (themeDark) Color(0xF62A2A31) else Color.White.copy(alpha = 0.97f)

/** 玻璃高光描边（三段：顶亮 / 中弱 / 底亮） */
fun glassRim(): Brush = if (themeDark)
    Brush.verticalGradient(
        listOf(
            Color.White.copy(alpha = 0.34f),
            Color.White.copy(alpha = 0.08f),
            Color.White.copy(alpha = 0.22f),
        )
    )
else
    Brush.verticalGradient(
        listOf(
            Color.White.copy(alpha = 0.95f),
            Color.White.copy(alpha = 0.25f),
            Color.White.copy(alpha = 0.55f),
        )
    )

/** 应用画布：纯净灰白 #F7F7F9（深色 #08080B），不做渐变 */
fun appBackground(): Brush = if (themeDark)
    SolidColor(Color(0xFF08080B))
else
    SolidColor(Color(0xFFF7F7F9))

/** Shared icon surfaces use the same solid brand color as the SVG. */
fun brandGradient(): Brush = SolidColor(BrandGreen)

// ---------------- 课程色（Apple 系统色降饱和 50%，明暗通用） ----------------
data class CoursePalette(
    val container: Color,
    val title: Color,
    val body: Color,
    val dot: Color,
)

/**
 * 保留课程底色和色相；不同色相相同的 HSL 明度不等于相同的视觉亮度。
 * 预先按色相校准小字，兼顾课表的半透明教室文字（见 CourseContrastTest）。
 */
private fun macaron(h: Float, bodyLightness: Float) = CoursePalette(
    container = Color.hsl(h, 0.68f, 0.90f),
    title = Color.hsl(h, 0.52f, bodyLightness - 0.03f),
    body = Color.hsl(h, 0.46f, bodyLightness),
    dot = Color.hsl(h, 0.52f, 0.36f),
)

val CoursePalettes = listOf(
    macaron(0f, 0.39f), macaron(25f, 0.32f), macaron(50f, 0.26f),
    macaron(85f, 0.25f), macaron(130f, 0.27f), macaron(165f, 0.26f),
    macaron(195f, 0.29f), macaron(225f, 0.40f), macaron(265f, 0.42f),
    macaron(300f, 0.36f), macaron(330f, 0.38f), macaron(355f, 0.39f),
)

/**
 * 按学期课程表分配颜色：同一周内出现的两门不同课程绝不撞色（贪心选第一个不冲突色）。
 * 排序保证分配结果稳定，同名课跨页面/周次同色。
 */
fun paletteMapForCourses(courses: List<com.fengkao.timetable.data.model.CourseBlock>): Map<String, CoursePalette> {
    val byName = courses.groupBy { it.name }
    val sortedNames = byName.keys.sorted()
    val weeksByName = byName.mapValues { (_, list) ->
        buildSet {
            for (course in list) addAll(course.weeks)
        }
    }
    val assignedIndex = linkedMapOf<String, Int>()
    val result = linkedMapOf<String, CoursePalette>()
    val paletteCount = CoursePalettes.size
    sortedNames.forEachIndexed { order, name ->
        val weeks = weeksByName[name].orEmpty()
        val used = BooleanArray(paletteCount)
        assignedIndex.forEach { (other, idx) ->
            val otherWeeks = weeksByName[other].orEmpty()
            if (otherWeeks.any { it in weeks }) used[idx] = true
        }
        val fallback = ((order % paletteCount) + paletteCount) % paletteCount
        val idx = (0 until paletteCount).firstOrNull { !used[it] } ?: fallback
        assignedIndex[name] = idx
        result[name] = CoursePalettes[idx]
    }
    return result
}

/** 按索引直接取色（星期图例、环形图等固定顺序场景） */
fun paletteAt(index: Int): CoursePalette {
    val idx = ((index % CoursePalettes.size) + CoursePalettes.size) % CoursePalettes.size
    return CoursePalettes[idx]
}

/**
 * 为一批课程名分配互不相同的颜色（≤12 门时绝不撞色；超出按名排序循环）。
 * 排序保证同一门课在不同页面/周次颜色稳定。
 */
fun paletteMapFor(names: Collection<String>): Map<String, CoursePalette> =
    names.distinct().sorted().mapIndexed { i, n -> n to paletteAt(i) }.toMap()

fun paletteFor(name: String): CoursePalette {
    val idx = ((name.hashCode() % CoursePalettes.size) + CoursePalettes.size) % CoursePalettes.size
    return CoursePalettes[idx]
}
