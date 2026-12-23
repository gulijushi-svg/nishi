package com.fengkao.timetable.ui.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import com.fengkao.timetable.data.local.ThemePaletteId

/** 系统只提供强调色和辅助面色。背景、状态色与文字仍由应用控制。 */
@Composable
internal fun rememberDynamicScheme(dark: Boolean): ColorScheme? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    return remember(context, configuration, dark) {
        if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    }
}

private fun materialColors(spec: ThemeSpec, dark: Boolean): ColorScheme {
    val base = if (dark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = spec.ink, onPrimary = spec.onInk,
        primaryContainer = spec.soft, onPrimaryContainer = spec.onSoft,
        secondary = InkMid, onSecondary = OnInkDark,
        secondaryContainer = spec.soft, onSecondaryContainer = spec.onSoft,
        tertiary = spec.ink, onTertiary = spec.onInk,
        tertiaryContainer = spec.soft, onTertiaryContainer = spec.onSoft,
        background = spec.canvas, onBackground = InkDark,
        surface = spec.card, onSurface = InkDark,
        surfaceTint = spec.ink, surfaceVariant = spec.surfaceVariant, onSurfaceVariant = InkMid,
        surfaceBright = GlassElevatedColor, surfaceDim = spec.canvas,
        surfaceContainerLowest = spec.canvas, surfaceContainerLow = spec.card,
        surfaceContainer = GlassSurfaceColor, surfaceContainerHigh = GlassControlColor,
        surfaceContainerHighest = if (dark) GlassElevatedColor else spec.surfaceVariant,
        outline = InkGray, outlineVariant = spec.hairline,
        error = if (dark) Color(0xFFFF6B61) else Color(0xFFD64541),
    )
}

private val AppTypography = Typography(
    titleLarge = TextStyle(fontWeight = FontWeight.Bold, fontSize = 22.sp, lineHeight = 28.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp),
    titleSmall = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 20.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 17.sp),
    labelMedium = TextStyle(fontSize = 12.sp),
    labelSmall = TextStyle(fontSize = 11.sp),
)

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

/** 外观模式：跟随系统 / 固定浅色 / 固定深色。 */
enum class ThemeMode(val stored: String, val label: String) {
    System("system", "跟随系统"),
    Light("light", "浅色"),
    Dark("dark", "深色");

    companion object {
        fun of(stored: String?): ThemeMode = entries.firstOrNull { it.stored == stored } ?: System
    }
}

/** 当前外观偏好，由设置页写入，TimetableTheme 读取。 */
object ThemePreference {
    var mode by mutableStateOf(ThemeMode.System)
    var palette by mutableStateOf(ThemePaletteId.PINE)
}

@Composable
fun TimetableTheme(content: @Composable () -> Unit) {
    val systemDark = isSystemInDarkTheme()
    val dark = when (ThemePreference.mode) {
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
        ThemeMode.System -> systemDark
    }
    val view = LocalView.current
    val context = LocalContext.current
    val palette = ThemePreference.palette
    val dynamic = if (palette == ThemePaletteId.DYNAMIC) rememberDynamicScheme(dark) else null
    // 在组合阶段同步写入（而不是 LaunchedEffect），保证本帧所有读取 IsDark / InkDark 等 getter 的组件
    // 一开始就拿到正确的明暗值，避免冷启动先闪一帧浅色。值没变时这是无操作。
    updateThemeDark(dark)
    updateThemePalette(palette, dynamic)
    val spec = currentTheme
    val scheme = remember(spec, dark) { materialColors(spec, dark) }
    LaunchedEffect(dark) {
        // 强制浅色/深色时同步系统栏图标明暗，避免深色页面配深色状态栏文字。
        val window = (context as? Activity)?.window ?: return@LaunchedEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
    MaterialTheme(
        colorScheme = scheme,
        typography = AppTypography,
        shapes = AppShapes,
        content = content,
    )
}
