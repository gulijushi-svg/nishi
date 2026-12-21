package com.fengkao.timetable.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

import androidx.core.view.WindowCompat
import android.app.Activity

// 注意：配色方案里只能用固定色值，不能引用 SageBg / InkDark 这类按 themeDark 计算的 getter。
// 旧实现把 getter 放进顶层 val，在首次访问（此时 themeDark 还是 false）时就被定格成浅色值，
// 导致深色模式下 Material 组件（对话框、输入框、按钮等）全部拿到浅色配色。
private val LightScheme = lightColorScheme(
    primary = Color(0xFF174B8E),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE7EEF9),
    onPrimaryContainer = Color(0xFF174B8E),
    secondary = Color(0xFF465164),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE7EEF9),
    onSecondaryContainer = Color(0xFF174B8E),
    tertiary = Color(0xFF0B6F94),
    background = Color(0xFFF3F5F9),
    onBackground = Color(0xFF111827),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF111827),
    surfaceVariant = Color(0xFFF0F3F8),
    onSurfaceVariant = Color(0xFF465164),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFFFFFF),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFFFFFFF),
    surfaceContainerHighest = Color(0xFFF0F3F8),
    surfaceTint = Color(0xFF174B8E),
    outline = Color(0xFF8792A4),
    outlineVariant = Color(0xFFE4E8EF),
    error = Color(0xFFB9302A),
    onError = Color.White,
    errorContainer = Color(0xFFFDECEB),
    onErrorContainer = Color(0xFF7E1C18),
    scrim = Color(0x66070B14),
)

private val DarkScheme = darkColorScheme(
    // 深色下主色用同色相的浅蓝：#174B8E 作为文字/按钮前景在深色底上对比度不足。
    primary = Color(0xFF8AB4F8),
    onPrimary = Color(0xFF0B1F3A),
    primaryContainer = Color(0xFF172A4A),
    onPrimaryContainer = Color(0xFFB5D2FF),
    secondary = Color(0xFFC3CBD9),
    onSecondary = Color(0xFF111827),
    secondaryContainer = Color(0xFF172A4A),
    onSecondaryContainer = Color(0xFFB5D2FF),
    tertiary = Color(0xFF6FD3F2),
    background = Color(0xFF0B0D12),
    onBackground = Color(0xFFF3F5F9),
    surface = Color(0xFF161A22),
    onSurface = Color(0xFFF3F5F9),
    surfaceVariant = Color(0xFF202632),
    onSurfaceVariant = Color(0xFFC3CBD9),
    surfaceContainerLowest = Color(0xFF0B0D12),
    surfaceContainerLow = Color(0xFF161A22),
    surfaceContainer = Color(0xFF1A1F29),
    surfaceContainerHigh = Color(0xFF1F2530),
    surfaceContainerHighest = Color(0xFF262D3A),
    surfaceTint = Color(0xFF8AB4F8),
    outline = Color(0xFF6C778A),
    outlineVariant = Color(0xFF2A313E),
    error = Color(0xFFFF9C94),
    onError = Color(0xFF3D1A18),
    errorContainer = Color(0xFF3D1A18),
    onErrorContainer = Color(0xFFFFD2CE),
    scrim = Color(0x99000000),
)

private val AppTypography = Typography(
    headlineMedium = AppType.title1,
    headlineSmall = AppType.title2,
    titleLarge = AppType.title2,
    titleMedium = AppType.headline,
    titleSmall = AppType.callout.copy(fontWeight = FontWeight.SemiBold),
    bodyLarge = AppType.body,
    bodyMedium = AppType.callout,
    bodySmall = AppType.footnote,
    labelLarge = AppType.callout.copy(fontWeight = FontWeight.SemiBold),
    labelMedium = AppType.caption,
    labelSmall = AppType.micro,
)

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(10.dp),
    small = AppShape.control,
    medium = AppShape.tile,
    large = AppShape.card,
    extraLarge = AppShape.hero,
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
    // 在组合阶段同步写入（而不是 LaunchedEffect），保证本帧所有读取 IsDark / InkDark 等 getter 的组件
    // 一开始就拿到正确的明暗值，避免冷启动先闪一帧浅色。值没变时这是无操作。
    updateThemeDark(dark)
    LaunchedEffect(dark) {
        // 强制浅色/深色时同步系统栏图标明暗，避免深色页面配深色状态栏文字。
        val window = (context as? Activity)?.window ?: return@LaunchedEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
    MaterialTheme(
        colorScheme = if (dark) DarkScheme else LightScheme,
        typography = AppTypography,
        shapes = AppShapes,
        content = content,
    )
}
