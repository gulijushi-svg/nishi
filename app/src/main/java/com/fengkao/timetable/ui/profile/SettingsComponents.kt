package com.fengkao.timetable.ui.profile

import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.ui.theme.*
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.fengkao.timetable.ui.design.cardSurface

internal val DangerBg: Color get() = Accents.Danger.soft
internal val DangerFg: Color get() = Accents.Danger.fg

@Composable
internal fun SettingsTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = MaterialTheme.colorScheme.copy(primary = BrandInk, onPrimary = OnBrandInk,
        surface = CardWhite, onSurface = InkDark, onSurfaceVariant = InkMid, background = SageBg, onBackground = InkDark), content = content)
}

/**
 * 设置类页面骨架：顶部标题（一级页面是大标题，二级页面带返回），下面是一组组卡片。
 * 和首页、日程用同一块画布和同样的 20dp 页边距。
 */
@Composable
internal fun SettingsPage(title: String, onBack: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(appBackground()).statusBarsPadding().imePadding()
        .padding(bottom = bottomBarClearance())
        .verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = if (onBack == null) 14.dp else 6.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onBack != null) IconButton(onClick = onBack, modifier = Modifier.offset(x = (-12).dp)) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = InkDark, modifier = Modifier.size(24.dp))
            }
            Text(title, color = InkDark, style = if (onBack == null) AppType.title1 else AppType.title2,
                modifier = Modifier.then(if (onBack != null) Modifier.offset(x = (-8).dp) else Modifier).semantics { heading() })
        }
        content()
    }
}

@Composable
internal fun SettingsSection(title: String? = null, danger: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    Column {
        if (title != null) Text(title, color = InkGray, style = AppType.footnote, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 6.dp, top = 2.dp, bottom = 8.dp).semantics { heading() })
        Column(
            Modifier.fillMaxWidth().cardSurface(AppShape.card, if (danger) DangerBg else CardWhite,
                if (danger) DangerFg.copy(alpha = 0.18f) else Hairline),
            content = content,
        )
    }
}

@Composable
internal fun SettingsItem(title: String, icon: ImageVector, subtitle: String? = null, value: String? = null,
    enabled: Boolean = true, danger: Boolean = false, divider: Boolean = false,
    valueColor: Color = InkGray, iconTint: Color = BrandInk, onClick: () -> Unit) {
    SettingsRow(title, icon, subtitle, enabled, danger, onClick, iconTint = iconTint) {
        if (value != null) Text(value, color = valueColor, style = AppType.footnote)
        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = if (danger) DangerFg else InkFaint, modifier = Modifier.size(20.dp))
    }
    if (divider) SettingsDivider()
}

@Composable
internal fun SettingsSwitchItem(title: String, icon: ImageVector, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit,
    enabled: Boolean = true, divider: Boolean = false, subtitleColor: Color = InkGray) {
    SettingsRow(title, icon, subtitle, enabled, false, { onChange(!checked) }, subtitleColor, role = null) {
        Switch(checked, onChange, enabled = enabled, colors = SwitchDefaults.colors(
            checkedThumbColor = Color.White, checkedTrackColor = BrandGreen, checkedBorderColor = BrandGreen,
            uncheckedThumbColor = InkGray, uncheckedTrackColor = SurfaceMuted, uncheckedBorderColor = HairlineStrong))
    }
    if (divider) SettingsDivider()
}

@Composable
internal fun AccountItem(title: String, icon: ImageVector, account: String, loggedIn: Boolean, busy: Boolean, onClick: () -> Unit, divider: Boolean = false) {
    SettingsRow(title, icon, account.ifBlank { "未登录" }, true, false, onClick) {
        val accent = if (loggedIn) Accents.Success else Accents.Neutral
        if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = BrandInk)
        else Text(if (loggedIn) "已登录" else "未登录", color = accent.fg, style = AppType.caption,
            modifier = Modifier.clip(CircleShape).background(accent.soft).padding(horizontal = 10.dp, vertical = 4.dp))
        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null, tint = InkFaint, modifier = Modifier.size(20.dp))
    }
    if (divider) SettingsDivider()
}

@Composable
private fun SettingsRow(title: String, icon: ImageVector, subtitle: String?, enabled: Boolean, danger: Boolean,
    onClick: () -> Unit, subtitleColor: Color = InkGray, iconTint: Color = BrandInk, role: Role? = Role.Button,
    trailing: @Composable RowScope.() -> Unit) {
    // 默认声明为按钮，读屏会播报“按钮”；开关行由 Switch 自己承担语义（role = null）。
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, role = role, onClick = onClick).heightIn(min = if (subtitle == null) 60.dp else 72.dp)
        .padding(horizontal = 16.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        val tint = (if (danger) DangerFg else iconTint).copy(alpha = if (enabled) 1f else .45f)
        // 图标坐在同色相的浅底里，一列看下来是整齐的色块而不是零散的线条。
        Box(Modifier.size(36.dp).background(tint.copy(alpha = if (IsDark) 0.16f else 0.10f), RoundedCornerShape(11.dp)),
            contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = AppType.body, fontWeight = FontWeight.Medium,
                color = (if (danger) DangerFg else InkDark).copy(alpha = if (enabled) 1f else .55f))
            if (!subtitle.isNullOrBlank()) Text(subtitle, style = AppType.caption, color = subtitleColor, modifier = Modifier.padding(top = 2.dp))
        }
        trailing()
    }
}

@Composable
internal fun SettingsDivider() { HorizontalDivider(Modifier.padding(start = 66.dp), thickness = 1.dp, color = Hairline) }

@Composable
internal fun SettingsValue(label: String, value: String, valueColor: Color = InkGray) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = InkMid, style = AppType.callout, modifier = Modifier.weight(1f))
        Text(value.ifBlank { "暂无信息" }, color = valueColor, style = AppType.callout, modifier = Modifier.weight(1.5f))
    }
}

@Composable
internal fun SettingsHint(text: String, error: Boolean = false) {
    Text(text, color = if (error) MaterialTheme.colorScheme.error else InkGray, style = AppType.caption.copy(lineHeight = 18.sp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp))
}

@Composable
internal fun StudentAvatar(name: String, large: Boolean = false) {
    Box(Modifier.size(if (large) 76.dp else 56.dp).clip(CircleShape).background(campusHighlight()), contentAlignment = Alignment.Center) {
        Text(name.trim().take(1).ifBlank { "学" }, color = Color.White, fontSize = if (large) 30.sp else 23.sp, fontWeight = FontWeight.Bold)
    }
}
