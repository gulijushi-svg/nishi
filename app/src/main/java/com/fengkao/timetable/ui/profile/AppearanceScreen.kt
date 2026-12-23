package com.fengkao.timetable.ui.profile

import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BrightnessAuto
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.ThemePaletteId
import com.fengkao.timetable.data.local.WallpaperConfig
import com.fengkao.timetable.ui.MainViewModel
import com.fengkao.timetable.ui.schedule.ScheduleWallpaperLayer
import com.fengkao.timetable.ui.schedule.axisBackground
import com.fengkao.timetable.ui.schedule.courseInk
import com.fengkao.timetable.ui.schedule.courseLabel
import com.fengkao.timetable.ui.schedule.courseSurface
import com.fengkao.timetable.ui.theme.*
import java.io.File
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val PanelShape = RoundedCornerShape(22.dp)

@Composable
internal fun AppearanceScreen(
    name: String,
    avatarFile: File?,
    settings: AppSettings,
    viewModel: MainViewModel,
    onEditAvatar: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().wrapContentWidth().widthIn(max = 640.dp).fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(22.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().clip(PanelShape)
                .background(Brush.linearGradient(listOf(CardWhite, lerp(CardWhite, BrandGreenSoft, 0.55f))))
                .border(0.6.dp, Hairline, PanelShape).padding(horizontal = 14.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            StudentAvatar(
                name, avatarFile = avatarFile, avatarRevision = settings.avatarRevision,
                showEditBadge = true, onClick = onEditAvatar,
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    name, color = InkDark, fontSize = 18.sp, fontWeight = FontWeight.Bold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Text("点击更换头像 · 仅保存于本机", color = InkMid, fontSize = 12.sp, lineHeight = 17.sp)
            }
            FilledTonalButton(
                onClick = onEditAvatar,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = BrandGreenSoft, contentColor = currentTheme.onSoft,
                ),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 7.dp),
            ) { Text("更换", fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
        }

        AppearanceSection("明暗外观") {
            ThemeModeControl(ThemePreference.mode, viewModel::setThemeMode)
        }
        AppearanceSection("成套主题") {
            ThemePaletteGrid(ThemePreference.palette, viewModel::setThemePalette)
        }
        AppearanceSection("课表自定义背景") {
            WallpaperSettings(settings.wallpaperConfig(), viewModel)
        }
    }
}

@Composable
private fun AppearanceSection(title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            title, Modifier.padding(start = 3.dp).semantics { heading() },
            fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = InkDark,
        )
        content()
    }
}

@Composable
private fun ThemeModeControl(mode: ThemeMode, onSelect: (ThemeMode) -> Unit) {
    BoxWithConstraints(
        Modifier.fillMaxWidth().clip(CircleShape).background(lerp(CardWhite, Hairline, 0.56f))
            .border(0.6.dp, Hairline, CircleShape).padding(4.dp),
    ) {
        val segment = maxWidth / ThemeMode.entries.size
        val offset by animateDpAsState(
            segment * mode.ordinal, spring(dampingRatio = 0.86f, stiffness = 510f), label = "明暗外观",
        )
        val showIcons = segment >= 94.dp && LocalDensity.current.fontScale <= 1.2f
        Box(Modifier.matchParentSize()) {
            Box(
                Modifier.offset { IntOffset(offset.roundToPx(), 0) }
                    .width(segment).fillMaxHeight().shadow(2.dp, CircleShape)
                    .background(CardWhite, CircleShape),
            )
        }
        Row(Modifier.fillMaxWidth().selectableGroup()) {
            ThemeMode.entries.forEach { option ->
                val selected = mode == option
                val ink = if (selected) BrandInk else InkMid
                Row(
                    Modifier.weight(1f).clip(CircleShape)
                        .selectable(selected, role = Role.RadioButton) { onSelect(option) }
                        .heightIn(min = 44.dp).padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                ) {
                    if (showIcons) {
                        val icon = when (option) {
                            ThemeMode.System -> Icons.Outlined.BrightnessAuto
                            ThemeMode.Light -> Icons.Outlined.LightMode
                            ThemeMode.Dark -> Icons.Outlined.DarkMode
                        }
                        Icon(icon, null, Modifier.size(16.dp), tint = ink)
                    }
                    Text(
                        option.label, fontSize = 13.sp, color = ink,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    )
                }
            }
        }
    }
}

@Composable
private fun ThemePaletteGrid(selected: ThemePaletteId, onSelect: (ThemePaletteId) -> Unit) {
    val systemLight = rememberDynamicScheme(dark = false)
    val systemDark = rememberDynamicScheme(dark = true)
    val active = if (selected == ThemePaletteId.DYNAMIC && systemLight == null) ThemePaletteId.PINE else selected
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ThemePaletteId.entries.chunked(2).forEach { pair ->
            Row(
                Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                pair.forEach { palette ->
                    val light = remember(palette, systemLight) { themeSpecFor(palette, false, systemLight) }
                    val dark = remember(palette, systemDark) { themeSpecFor(palette, true, systemDark) }
                    val enabled = palette != ThemePaletteId.DYNAMIC || systemLight != null
                    PaletteCard(
                        palette = palette, light = light, dark = dark,
                        selected = palette == active, enabled = enabled,
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                        onSelect = { onSelect(palette) },
                    )
                }
            }
        }
    }
}

@Composable
private fun PaletteCard(
    palette: ThemePaletteId,
    light: ThemeSpec,
    dark: ThemeSpec,
    selected: Boolean,
    enabled: Boolean,
    modifier: Modifier,
    onSelect: () -> Unit,
) {
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier.clip(shape).background(CardWhite)
            .border(if (selected) 1.6.dp else 0.6.dp, if (selected) BrandInk else Hairline, shape)
            .selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onSelect)
            .padding(12.dp),
    ) {
        // 两半分别使用真实的浅色和深色画布、卡片与主色。
        Row(
            Modifier.fillMaxWidth().height(48.dp).clip(CircleShape)
                .border(0.6.dp, Hairline, CircleShape),
        ) {
            SwatchHalf(light, light.accent, Modifier.weight(1f).background(light.canvas).padding(start = 5.dp))
            SwatchHalf(dark, dark.ink, Modifier.weight(1f).background(dark.canvas).padding(end = 5.dp))
        }
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                palette.label, Modifier.weight(1f), color = if (enabled) InkDark else InkGray,
                fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
            )
            AnimatedVisibility(selected, enter = fadeIn() + scaleIn(), exit = fadeOut() + scaleOut()) {
                Box(Modifier.size(19.dp).background(BrandInk, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Check, null, Modifier.size(14.dp), tint = OnBrandInk)
                }
            }
        }
        val subtitle = when {
            !enabled -> "需 Android 12 或更高版本"
            palette == ThemePaletteId.DYNAMIC -> "Android 12+ 壁纸取色"
            else -> palette.subtitle
        }
        Text(subtitle, Modifier.padding(top = 3.dp), color = InkGray, fontSize = 12.sp, lineHeight = 17.sp)
    }
}

@Composable
private fun SwatchHalf(spec: ThemeSpec, accent: Color, modifier: Modifier) {
    val tile = RoundedCornerShape(8.dp)
    Box(modifier.fillMaxHeight().padding(horizontal = 7.dp, vertical = 9.dp)) {
        Row(
            Modifier.fillMaxSize().shadow(1.dp, tile).background(spec.card, tile)
                .border(0.5.dp, spec.hairline, tile).padding(5.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(12.dp).fillMaxHeight().background(accent, RoundedCornerShape(4.dp)))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Spacer(Modifier.fillMaxWidth().height(3.dp).background(spec.ink.copy(alpha = 0.46f), CircleShape))
                Spacer(Modifier.fillMaxWidth(0.65f).height(3.dp).background(spec.hairline, CircleShape))
            }
        }
    }
}

@Composable
private fun WallpaperSettings(saved: WallpaperConfig, viewModel: MainViewModel) {
    val file = rememberPhotoFile(saved.revision, viewModel::wallpaperFile)
    val scope = rememberCoroutineScope()
    var importing by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            importing = true
            failed = false
            scope.launch {
                try {
                    // 即使用户此时返回上一级，也要让文件和对应版本号一起落盘。
                    failed = !withContext(NonCancellable) { viewModel.saveWallpaperFromUri(uri) }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    failed = true
                } finally {
                    importing = false
                }
            }
        }
    }
    // 拖动只更新预览，松手后各写一次。其他设置的回流不会打断当前操作。
    var enabled by remember(saved.enabled, file) { mutableStateOf(saved.enabled && file != null) }
    var scrim by remember(saved.scrimPercent) { mutableIntStateOf(saved.scrimPercent) }
    var blur by remember(saved.blurDp) { mutableIntStateOf(saved.blurDp) }
    var opacity by remember(saved.cardAlphaPercent) { mutableIntStateOf(saved.cardAlphaPercent) }
    val preview = saved.copy(enabled = enabled, scrimPercent = scrim, blurDp = blur, cardAlphaPercent = opacity)
    val canBlur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val canToggle = file != null && !importing

    Column(
        Modifier.fillMaxWidth().clip(PanelShape).background(CardWhite).border(0.6.dp, Hairline, PanelShape)
            .padding(horizontal = 14.dp, vertical = 14.dp),
    ) {
        MiniTimetable(file, preview)
        Row(
            Modifier.fillMaxWidth().padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            FilledTonalButton(
                onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                enabled = !importing,
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp),
            ) {
                if (importing) CircularProgressIndicator(Modifier.size(17.dp), strokeWidth = 2.dp)
                else Icon(Icons.Outlined.PhotoLibrary, null, Modifier.size(17.dp))
                Spacer(Modifier.width(7.dp))
                Text(if (importing) "正在处理…" else "选择背景图", fontSize = 14.sp)
            }
            if (saved.revision > 0L) {
                TextButton(onClick = {
                    failed = false
                    viewModel.clearWallpaper()
                }, enabled = !importing) { Text("恢复默认", color = InkMid, fontSize = 13.sp) }
            }
        }
        if (failed) SettingsHint("无法保存这张图片，请检查存储空间或换一张照片", error = true)
        Row(
            Modifier.fillMaxWidth().toggleable(
                value = enabled, enabled = canToggle, role = Role.Switch,
                onValueChange = {
                    enabled = it
                    viewModel.setWallpaperEnabled(it)
                },
            ).heightIn(min = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("启用课表背景", Modifier.weight(1f), color = InkDark, fontSize = 15.sp, fontWeight = FontWeight.Medium)
            Switch(checked = enabled, onCheckedChange = null, enabled = canToggle)
        }
        HorizontalDivider(color = Hairline, thickness = 0.6.dp)
        Spacer(Modifier.height(16.dp))
        WallpaperSlider(
            "背景遮罩", scrim, "%", 0..85,
            onChange = { scrim = it }, onFinished = { viewModel.setWallpaperScrim(scrim) },
        )
        WallpaperSlider(
            "背景模糊", blur, " dp", 0..24, enabled = canBlur,
            onChange = { blur = it }, onFinished = { viewModel.setWallpaperBlur(blur) },
        )
        if (!canBlur) {
            Text(
                "背景模糊需 Android 12 及以上版本，仍可调整遮罩。", color = InkGray, fontSize = 12.sp,
                modifier = Modifier.padding(bottom = 12.dp),
            )
        }
        WallpaperSlider(
            "卡片不透明度", opacity, "%", 45..100,
            onChange = { opacity = it }, onFinished = { viewModel.setScheduleCardAlpha(opacity) },
        )
    }
}

@Composable
private fun WallpaperSlider(
    label: String,
    value: Int,
    suffix: String,
    range: IntRange,
    enabled: Boolean = true,
    onChange: (Int) -> Unit,
    onFinished: () -> Unit,
) {
    val valueText = "$value$suffix"
    Row(Modifier.fillMaxWidth().clearAndSetSemantics { }, verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), color = if (enabled) InkDark else InkGray, fontSize = 14.sp)
        Text(
            valueText, color = if (enabled) BrandInk else InkGray,
            style = MaterialTheme.typography.labelMedium.copy(
                fontSize = 13.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum",
            ),
        )
    }
    AppearanceSlider(
        label = label, valueText = valueText, value = value.toFloat(), enabled = enabled,
        range = range.first.toFloat()..range.last.toFloat(), steps = range.last - range.first - 1,
        onChange = { onChange(it.roundToInt()) }, onFinished = onFinished,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AppearanceSlider(
    label: String,
    valueText: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    enabled: Boolean,
    onChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    steps: Int = 0,
    onFinished: (() -> Unit)? = null,
) {
    val ink = if (enabled) BrandInk else InkGray.copy(alpha = 0.4f)
    Slider(
        value = value, onValueChange = onChange, valueRange = range, enabled = enabled, steps = steps,
        onValueChangeFinished = onFinished,
        modifier = modifier.heightIn(min = 48.dp).semantics {
            contentDescription = label
            stateDescription = valueText
        },
        thumb = {
            Box(
                Modifier.size(22.dp).shadow(2.dp, CircleShape).background(CardWhite, CircleShape)
                    .border(1.5.dp, ink, CircleShape),
                contentAlignment = Alignment.Center,
            ) { Spacer(Modifier.size(6.dp).background(ink, CircleShape)) }
        },
        track = { state ->
            val fraction = (state.value - range.start) / (range.endInclusive - range.start)
            Box(Modifier.fillMaxWidth().height(3.dp).clip(CircleShape).background(Hairline)) {
                Spacer(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).fillMaxHeight().background(ink))
            }
        },
    )
}

@Composable
private fun MiniTimetable(file: File?, config: WallpaperConfig) {
    val shape = RoundedCornerShape(15.dp)
    Box(
        Modifier.fillMaxWidth().height(160.dp).clip(shape).border(0.6.dp, Hairline, shape)
            .clearAndSetSemantics { contentDescription = "课表背景预览" },
    ) {
        ScheduleWallpaperLayer(file, config, Modifier.matchParentSize()) {
            val spec = currentTheme
            val start = if (IsDark) spec.soft else spec.highlight.start
            val end = if (IsDark) spec.canvas else spec.highlight.end
            Canvas(Modifier.fillMaxSize()) {
                drawRect(Brush.linearGradient(listOf(start, end)))
                drawCircle(spec.ink.copy(alpha = 0.14f), size.width * 0.32f, Offset(size.width * 0.88f, size.height))
                drawCircle(Color.White.copy(alpha = 0.18f), size.width * 0.28f, Offset(size.width * 0.36f, 0f))
            }
        }
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier.fillMaxWidth().height(30.dp).background(config.axisBackground()),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                for (day in "一二三四五") {
                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        val selected = day == '三'
                        Text(
                            day.toString(), fontSize = 11.sp, lineHeight = 14.sp,
                            fontWeight = FontWeight.SemiBold, color = if (selected) OnBrandInk else InkMid,
                            modifier = Modifier.background(if (selected) BrandInk else Color.Transparent, CircleShape)
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        )
                    }
                }
            }
            Box(Modifier.fillMaxSize()) {
                Canvas(Modifier.matchParentSize()) {
                    val line = InkDark.copy(alpha = 0.12f)
                    for (index in 1..4) {
                        val x = size.width * index / 5f
                        drawLine(line, Offset(x, 0f), Offset(x, size.height), 0.6.dp.toPx())
                    }
                    for (index in 1..3) {
                        val y = size.height * index / 4f
                        drawLine(line, Offset(0f, y), Offset(size.width, y), 0.6.dp.toPx())
                    }
                }
                Row(Modifier.fillMaxSize()) {
                    SampleCourse("高数", "A201", paletteAt(5), config, Modifier.weight(1f).offset(y = 4.dp))
                    Spacer(Modifier.weight(1f))
                    SampleCourse("英语", "B302", paletteAt(7), config, Modifier.weight(1f).offset(y = 36.dp))
                    Spacer(Modifier.weight(1f))
                    SampleCourse("设计", "C105", paletteAt(1), config, Modifier.weight(1f).offset(y = 68.dp))
                }
            }
        }
    }
}

@Composable
private fun SampleCourse(
    name: String,
    room: String,
    palette: CoursePalette,
    config: WallpaperConfig,
    modifier: Modifier,
) {
    Column(
        modifier.height(58.dp).padding(horizontal = 3.dp)
            .courseSurface(palette.container, RoundedCornerShape(7.dp), config).padding(5.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            name, Modifier.courseLabel(config), fontSize = 12.sp, lineHeight = 14.sp,
            fontWeight = FontWeight.Bold, color = palette.title.courseInk(config), maxLines = 1,
        )
        Text(
            room, Modifier.courseLabel(config), fontSize = 10.sp, lineHeight = 12.sp,
            color = palette.body.courseInk(config), maxLines = 1,
        )
    }
}
