package com.fengkao.timetable.ui.theme

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset

// ---------------- 动态主题状态（TimetableTheme 按 system dark 更新，全部组合期读取） ----------------
private var themeDark by mutableStateOf(false)

/** 当前是否深色模式 */
val IsDark: Boolean get() = themeDark

fun updateThemeDark(dark: Boolean) {
    themeDark = dark
}

/*
 * 泥石视觉系统
 *
 * 三层表面：画布 SageBg → 卡片 CardWhite → 内嵌 SurfaceMuted，靠明度差而不是粗描边分层。
 * 品牌蓝 #174B8E 只做「填充」，前景一律用 BrandInk（深色下是同色相浅蓝）。
 * 功能色相（喝水 / 洗衣 / 电费 / 成绩 / 考试 / 口袋）集中在 Accents，每个色相都有
 * 前景 fg 和浅底 soft 两档，深浅模式各自校准到 ≥ 4.5:1（见 CourseContrastTest）。
 */

// ---------------- 画布 / 表面 ----------------
/** 页面画布。 */
val SageBg: Color get() = if (themeDark) Color(0xFF0B0D12) else Color(0xFFF3F5F9)
/** 卡片、列表组、底栏。 */
val CardWhite: Color get() = if (themeDark) Color(0xFF161A22) else Color(0xFFFFFFFF)
/** 卡片里的内嵌块：输入框底、分段控件轨道、次级按钮。 */
val SurfaceMuted: Color get() = if (themeDark) Color(0xFF202632) else Color(0xFFF0F3F8)
/** 浮在卡片之上的表面：弹层、菜单、选中的分段。 */
val SurfaceRaised: Color get() = if (themeDark) Color(0xFF2B3342) else Color(0xFFFFFFFF)
/** 1px 发丝线：卡片描边、列表分隔。 */
val Hairline: Color get() = if (themeDark) Color(0x17FFFFFF) else Color(0xFFE4E8EF)
/** 需要更明确边界的控件描边（输入框、次级按钮）。 */
val HairlineStrong: Color get() = if (themeDark) Color(0x2BFFFFFF) else Color(0xFFD3DAE5)

// ---------------- 文字 ----------------
val InkDark: Color get() = if (themeDark) Color(0xFFF3F5F9) else Color(0xFF111827)
// 次级文字也承载教室和时间；固定前景色，避免在渐变和玻璃卡片上叠加透明度。
val InkMid: Color get() = if (themeDark) Color(0xFFC3CBD9) else Color(0xFF465164)
val InkGray: Color get() = if (themeDark) Color(0xFF9EA9BC) else Color(0xFF5E697B)
/** 只用于非文字：占位图标、轨道、箭头。 */
val InkFaint: Color get() = if (themeDark) Color(0xFF5B6576) else Color(0xFFA9B2C1)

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
val OnInkDark: Color get() = if (themeDark) Color(0xFF111827) else Color.White

/** 卡片内的浅色胶囊/小块底色。 */
val ChipSurface: Color get() = if (themeDark) Color(0xFF2A3140) else Color.White.copy(alpha = 0.9f)

val BrandGreenSoft: Color get() = if (themeDark) Color(0xFF172A4A) else Color(0xFFE7EEF9)

internal val CampusCard: Color get() = CardWhite
internal val CampusCardEdge: Color get() = Hairline

/** 主视觉卡（今日课程、成绩概览、饮水）上的文字：卡片是品牌蓝渐变，深浅模式同一套。 */
internal val CampusHighlightInk = Color.White
internal val CampusHighlightMuted = Color(0xFFDCE8FA)
/** 主视觉卡上的实心按钮：白底蓝字。 */
internal val CampusHighlightOnInk = Color(0xFF123D76)
/** 主视觉卡渐变最亮的一端，对比度测试以它为底。 */
internal val CampusHighlightTop = Color(0xFF2565BC)

/** 页面画布：顶部一抹很淡的品牌色，往下收成纯画布色。所有一级页面共用。 */
fun appBackground(): Brush = if (themeDark)
    Brush.verticalGradient(0f to Color(0xFF131C2D), 0.34f to Color(0xFF0B0D12), 1f to Color(0xFF0B0D12))
else
    Brush.verticalGradient(0f to Color(0xFFE6EEFB), 0.34f to Color(0xFFF3F5F9), 1f to Color(0xFFF3F5F9))



/** 主视觉卡渐变：左上偏亮、右下收深，和应用图标同一块蓝。 */
internal fun campusHighlight(): Brush = Brush.linearGradient(
    colors = listOf(CampusHighlightTop, Color(0xFF174B8E), Color(0xFF113A72)),
    start = Offset.Zero,
    end = Offset.Infinite,
)

// ---------------- 玻璃分层：与表面层同值 ----------------
val GlassSurfaceColor: Color get() = CardWhite
val GlassControlColor: Color get() = SurfaceMuted
val GlassElevatedColor: Color get() = SurfaceRaised
val GlassSelectedColor: Color get() = BrandGreenSoft
val GlassEdge: Color get() = Hairline
val SheetColor: Color get() = if (themeDark) Color(0xFF1A1F29) else Color(0xFFFFFFFF)

/** 玻璃高光描边（三段：顶亮 / 中弱 / 底亮） */
fun glassRim(): Brush = if (themeDark)
    Brush.verticalGradient(
        listOf(
            Color.White.copy(alpha = 0.22f),
            Color.White.copy(alpha = 0.06f),
            Color.White.copy(alpha = 0.14f),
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

/** Shared icon surfaces use the same solid brand color as the SVG. */
fun brandGradient(): Brush = SolidColor(BrandGreen)

// ---------------- 功能色相 ----------------
/**
 * 一个功能色相的两档：[fg] 画图标和强调文字，[soft] 做图标底和浅色胶囊。
 * fg 落在 soft、卡片和画布上都 ≥ 4.5:1。
 */
data class Accent(val fg: Color, val soft: Color)

object Accents {
    val Brand: Accent get() = Accent(BrandInk, BrandGreenSoft)
    val Water: Accent get() = if (themeDark) Accent(Color(0xFF6FD3F2), Color(0xFF0F2F3B)) else Accent(Color(0xFF0B6F94), Color(0xFFE0F3FA))
    val Laundry: Accent get() = if (themeDark) Accent(Color(0xFFB9A9FF), Color(0xFF272048)) else Accent(Color(0xFF5B42C4), Color(0xFFEEEAFD))
    val Power: Accent get() = if (themeDark) Accent(Color(0xFFFFC766), Color(0xFF3A2A0C)) else Accent(Color(0xFF8F5600), Color(0xFFFFF1D6))
    val Grades: Accent get() = if (themeDark) Accent(Color(0xFF6EE0AE), Color(0xFF0F3326)) else Accent(Color(0xFF0B7550), Color(0xFFE0F5EB))
    val Exams: Accent get() = if (themeDark) Accent(Color(0xFFFF9DB5), Color(0xFF3D1724)) else Accent(Color(0xFFB4304F), Color(0xFFFDE8EE))
    val Pocket: Accent get() = if (themeDark) Accent(Color(0xFFFFB38A), Color(0xFF3B2012)) else Accent(Color(0xFFB04A17), Color(0xFFFDEADC))
    val Express: Accent get() = if (themeDark) Accent(Color(0xFFFFB086), Color(0xFF3D2013)) else Accent(Color(0xFFB83D0B), Color(0xFFFFEDE3))
    val Learning: Accent get() = if (themeDark) Accent(Color(0xFF9DB8FF), Color(0xFF1B2750)) else Accent(Color(0xFF3550C8), Color(0xFFE8EDFD))
    val Danger: Accent get() = if (themeDark) Accent(Color(0xFFFF9C94), Color(0xFF3D1A18)) else Accent(Color(0xFFB9302A), Color(0xFFFDECEB))
    val Success: Accent get() = Grades
    val Warning: Accent get() = Power
    val Neutral: Accent get() = Accent(InkMid, SurfaceMuted)
}

// ---------------- 课程色 ----------------
/**
 * 一门课在课表里的颜色。浅色模式是马卡龙浅底配深字；
 * 深色模式换成同色相的深底配亮字，夜里看课表不再是一片发光的色块。
 */
class CoursePalette internal constructor(
    private val light: CourseTones,
    private val dark: CourseTones,
) {
    private val tones: CourseTones get() = if (themeDark) dark else light
    val container: Color get() = tones.container
    val title: Color get() = tones.title
    val body: Color get() = tones.body
    val dot: Color get() = tones.dot
    /** 课程块底部教室条的底色：浅色压一层白，深色压一层黑，和 [body] 配对。 */
    val footer: Color get() = if (themeDark) Color.Black.copy(alpha = 0.22f) else Color.White.copy(alpha = 0.5f)
}

internal data class CourseTones(val container: Color, val title: Color, val body: Color, val dot: Color)

/**
 * 保留课程底色和色相；不同色相相同的 HSL 明度不等于相同的视觉亮度。
 * 预先按色相校准小字，兼顾课表的半透明教室文字（见 CourseContrastTest）。
 */
private fun macaron(h: Float, bodyLightness: Float, darkContainerLightness: Float = 0.21f) = CoursePalette(
    light = CourseTones(
        container = Color.hsl(h, 0.68f, 0.90f),
        title = Color.hsl(h, 0.52f, bodyLightness - 0.03f),
        body = Color.hsl(h, 0.46f, bodyLightness),
        dot = Color.hsl(h, 0.52f, 0.36f),
    ),
    dark = CourseTones(
        container = Color.hsl(h, 0.40f, darkContainerLightness),
        title = Color.hsl(h, 0.85f, 0.90f),
        body = Color.hsl(h, 0.62f, 0.84f),
        dot = Color.hsl(h, 0.70f, 0.70f),
    ),
)

val CoursePalettes = listOf(
    macaron(0f, 0.39f), macaron(25f, 0.32f), macaron(50f, 0.26f, 0.17f),
    macaron(85f, 0.25f, 0.17f), macaron(130f, 0.27f, 0.18f), macaron(165f, 0.26f, 0.17f),
    macaron(195f, 0.29f, 0.19f), macaron(225f, 0.40f, 0.24f), macaron(265f, 0.42f, 0.25f),
    macaron(300f, 0.36f), macaron(330f, 0.38f), macaron(355f, 0.39f),
)

/**
 * 按学期课程表分配颜色：同一周内出现的两门不同课程绝不撞色（贪心选第一个不冲突色）。
 * 排序保证分配结果稳定，同名课跨页面/周次同色。
 */
fun paletteMapForCourses(courses: List<com.fengkao.timetable.data.model.CourseBlock>): Map<String, CoursePalette> {
    val byName = courses.groupBy { it.name }
    val result = linkedMapOf<String, CoursePalette>()
    byName.keys.sorted().forEach { name ->
        val weeks = byName[name]!!.fold(emptySet<Int>()) { a, b -> a + b.weeks }
        val used = mutableSetOf<Int>()
        result.forEach { (other, pal) ->
            val otherWeeks = byName[other]!!.fold(emptySet<Int>()) { a, b -> a + b.weeks }
            if (otherWeeks.intersect(weeks).isNotEmpty()) used += CoursePalettes.indexOf(pal)
        }
        val fallback = ((byName.keys.sorted().indexOf(name) % CoursePalettes.size) + CoursePalettes.size) % CoursePalettes.size
        val idx = (0 until CoursePalettes.size).firstOrNull { it !in used } ?: fallback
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
