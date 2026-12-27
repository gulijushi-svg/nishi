package com.fengkao.timetable.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.structuralEqualityPolicy
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.lerp
import com.fengkao.timetable.data.local.ThemePaletteId

/** 高光卡片也用 ink 作白字按钮的底色，明暗模式共用一组浅渐变与深墨色。 */
internal data class Highlight(val start: Color, val end: Color, val ink: Color, val muted: Color)

/** 同一套颜色供应用、Material 组件和外观页的样片使用。accent 一律配白字，ink 用于前景。 */
internal data class ThemeSpec(
    val canvas: Color,
    val card: Color,
    val hairline: Color,
    val accent: Color,
    val soft: Color,
    val glow: Color,
    val highlight: Highlight,
    val ink: Color = accent,
    val onInk: Color = Color.White,
    val onSoft: Color = ink,
    val surfaceVariant: Color = soft,
    val campusBase: Color = canvas,
    val campusCard: Color = card,
    val campusEdge: Color = hairline,
    val appBase: Color = canvas,
)

private val pine = ThemeSpec(
    canvas = Color(0xFFF6F5F2), card = Color.White, hairline = Color(0xFFE6E4DD),
    accent = Color(0xFF0F766E), soft = Color(0xFFE6F3F1), glow = Color(0xFFE4F2EF),
    highlight = Highlight(Color(0xFFD8EFEA), Color(0xFFBCE3DC), Color(0xFF0B4A45), Color(0xFF2B6862)),
)
private val pineDark = ThemeSpec(
    canvas = Color(0xFF0C0E11), card = Color(0xFF161A1E), hairline = Color(0xFF2B3437),
    accent = pine.accent, soft = Color(0xFF112D2B), glow = Color(0xFF153331),
    ink = Color(0xFF5EEAD4), onInk = Color(0xFF042F2E), highlight = pine.highlight,
)

private val mist = ThemeSpec(
    canvas = Color(0xFFF4F6FA), card = Color.White, hairline = Color(0xFFE0E4EF),
    accent = Color(0xFF4F5BD5), soft = Color(0xFFEAEBFD), glow = Color(0xFFE7ECFD),
    highlight = Highlight(Color(0xFFE0E5FD), Color(0xFFC8D2FA), Color(0xFF232B78), Color(0xFF464F94)),
)
private val mistDark = ThemeSpec(
    canvas = Color(0xFF0C0E15), card = Color(0xFF171A24), hairline = Color(0xFF303545),
    accent = mist.accent, soft = Color(0xFF1C2147), glow = Color(0xFF1E2548),
    ink = Color(0xFFA5B4FC), onInk = Color(0xFF161B4A), highlight = mist.highlight,
)

private val paper = ThemeSpec(
    canvas = Color(0xFFFAF7F2), card = Color.White, hairline = Color(0xFFEBE1D8),
    accent = Color(0xFFB85A3A), soft = Color(0xFFF8EAE4), glow = Color(0xFFF5E8E0),
    // 陶土色填充配白字为 4.60:1；在象牙底上用更深的同色相文字。
    ink = Color(0xFFA34B2F),
    highlight = Highlight(Color(0xFFF7E3D8), Color(0xFFEFCAB8), Color(0xFF5E2512), Color(0xFF7A422C)),
)
private val paperDark = ThemeSpec(
    canvas = Color(0xFF110E0C), card = Color(0xFF1D1815), hairline = Color(0xFF3B302B),
    accent = paper.accent, soft = Color(0xFF351D15), glow = Color(0xFF341F17),
    ink = Color(0xFFF5A98E), onInk = Color(0xFF3C1609), highlight = paper.highlight,
)

private val obsidian = ThemeSpec(
    canvas = Color(0xFFF5F5F7), card = Color.White, hairline = Color(0xFFE1E3E8),
    accent = Color(0xFF1F242D), soft = Color(0xFFE8EBF0), glow = Color(0xFFE9ECF2),
    highlight = Highlight(Color(0xFFE4E7EE), Color(0xFFD2D7E2), Color(0xFF111418), Color(0xFF485161)),
)
private val obsidianDark = ThemeSpec(
    canvas = Color(0xFF090A0D), card = Color(0xFF15171C), hairline = Color(0xFF30333C),
    accent = Color(0xFF252A34), soft = Color(0xFF18242B), glow = Color(0xFF162328),
    ink = Color(0xFF67E8F9), onInk = Color(0xFF06282E), highlight = obsidian.highlight,
)

private val classic = ThemeSpec(
    canvas = Color(0xFFF5F5F7), card = Color.White, hairline = Color(0xFFE0E0E0),
    accent = Color(0xFF174B8E), soft = Color(0xFFE8EDF4), glow = Color(0xFFEAF1FD),
    highlight = Highlight(Color(0xFFD8E8FC), Color(0xFFB9CFF0), Color(0xFF142C53), Color(0xFF395379)),
    surfaceVariant = Color(0xFFE6ECFA), campusBase = Color(0xFFF5F7FB),
    campusEdge = Color(0xFFDCE5F1), appBase = Color(0xFFF7F7F9),
)
private val classicDark = ThemeSpec(
    canvas = Color(0xFF060608), card = Color(0xFF1C1C20), hairline = Color(0x24FFFFFF),
    accent = classic.accent, soft = Color(0xFF132C4F), glow = Color(0xFF293C58),
    ink = Color(0xFF8AB4F8), onInk = Color(0xFF0B1F3A), onSoft = Color(0xFFA8CFFF),
    highlight = classic.highlight, surfaceVariant = Color(0xFF23262E),
    campusBase = Color(0xFF111824), campusCard = Color(0xFF1D2635),
    campusEdge = Color(0xFF303E52), appBase = Color(0xFF08080B),
)

internal fun themeSpecFor(
    palette: ThemePaletteId,
    dark: Boolean,
    dynamicScheme: ColorScheme? = null,
): ThemeSpec = when (palette) {
    ThemePaletteId.PINE -> if (dark) pineDark else pine
    ThemePaletteId.MIST -> if (dark) mistDark else mist
    ThemePaletteId.PAPER -> if (dark) paperDark else paper
    ThemePaletteId.OBSIDIAN -> if (dark) obsidianDark else obsidian
    ThemePaletteId.CLASSIC -> if (dark) classicDark else classic
    ThemePaletteId.DYNAMIC -> dynamicScheme?.let { scheme ->
        val neutral = if (dark) obsidianDark else obsidian
        val highlight = if (dark) scheme.primary else scheme.primaryContainer
        val ink = if (dark) scheme.onPrimary else scheme.onPrimaryContainer
        neutral.copy(
            accent = if (dark) scheme.onPrimary else scheme.primary,
            ink = scheme.primary, onInk = scheme.onPrimary,
            soft = scheme.primaryContainer, onSoft = scheme.onPrimaryContainer,
            surfaceVariant = scheme.surfaceVariant,
            glow = lerp(neutral.canvas, scheme.primaryContainer, 0.52f),
            highlight = Highlight(lerp(highlight, Color.White, 0.38f), highlight, ink, ink),
        )
    } ?: if (dark) pineDark else pine
}

private var themeDark by mutableStateOf(false)
private var themePalette by mutableStateOf(ThemePaletteId.PINE)
private var systemScheme by mutableStateOf<ColorScheme?>(null)
internal val currentTheme by derivedStateOf(structuralEqualityPolicy()) {
    themeSpecFor(themePalette, themeDark, systemScheme)
}

val IsDark: Boolean get() = themeDark

fun updateThemeDark(dark: Boolean) {
    themeDark = dark
}

fun updateThemePalette(palette: ThemePaletteId, dynamicScheme: ColorScheme? = null) {
    themePalette = palette
    systemScheme = dynamicScheme
}

val SageBg: Color get() = currentTheme.canvas
val CardWhite: Color get() = currentTheme.card
val Hairline: Color get() = currentTheme.hairline

// 固定前景避免在半透明玻璃上重复叠加 alpha。
val InkDark: Color get() = if (IsDark) Color(0xF5FFFFFF) else Color(0xFF1D1D1F)
val InkMid: Color get() = if (IsDark) Color(0xFFCCD3DE) else Color(0xFF505B6F)
val InkGray: Color get() = if (IsDark) Color(0xFFAEBBD1) else Color(0xFF5C6679)
val BrandGreen: Color get() = currentTheme.accent
val BrandInk: Color get() = currentTheme.ink
val OnBrandInk: Color get() = currentTheme.onInk
val OnInkDark: Color get() = if (IsDark) Color(0xFF1D1D1F) else Color.White
val ChipSurface: Color get() = if (IsDark) GlassControlColor else CardWhite.copy(alpha = 0.9f)
val BrandGreenSoft: Color get() = currentTheme.soft

internal val CampusCard: Color get() = currentTheme.campusCard
internal val CampusCardEdge: Color get() = currentTheme.campusEdge
internal val CampusHighlightInk: Color get() = currentTheme.highlight.ink
internal val CampusHighlightMuted: Color get() = currentTheme.highlight.muted

internal fun campusBackground(): Brush = with(currentTheme) {
    Brush.verticalGradient(0f to glow, (if (IsDark) 0.42f else 0.46f) to campusBase, 1f to campusBase)
}

internal fun campusHighlight(): Brush = with(currentTheme.highlight) {
    Brush.horizontalGradient(listOf(start, end))
}

val GlassSurfaceColor: Color get() = if (IsDark) lerp(CardWhite, Color.White, 0.035f) else CardWhite
val GlassControlColor: Color get() = if (IsDark) lerp(CardWhite, Color.White, 0.09f) else SageBg
val GlassElevatedColor: Color get() = if (IsDark) lerp(CardWhite, Color.White, 0.10f) else CardWhite
val GlassSelectedColor: Color get() = BrandGreenSoft
val GlassEdge: Color get() = if (IsDark) Color.White.copy(alpha = 0.18f) else Hairline
val SheetColor: Color get() = GlassElevatedColor.copy(alpha = 0.97f)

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

fun appBackground(): Brush = SolidColor(currentTheme.appBase)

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
