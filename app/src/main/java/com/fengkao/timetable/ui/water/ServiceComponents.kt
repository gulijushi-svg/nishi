package com.fengkao.timetable.ui.water

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.fengkao.timetable.ui.profile.SettingsItem
import com.fengkao.timetable.ui.profile.SettingsSection
import com.fengkao.timetable.ui.theme.*

@Composable
internal fun ServiceActionButton(label: String, icon: ImageVector, enabled: Boolean, onClick: () -> Unit,
    kind: ServiceKind = ServiceKind.Drinking, busy: Boolean = false) {
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    // 颜色只表达「可用/按压」：可用时恒为品牌色（busy 也不变色，只换转圈图标），
    // 按压时同色加深；灰色只留给 Material 默认的禁用态（真的不可用时）。
    Button(onClick = onClick, enabled = enabled, interactionSource = interactionSource,
        modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
        shape = AppShape.control,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (pressed) kind.actionPressed else kind.action,
            contentColor = androidx.compose.ui.graphics.Color.White,
            disabledContainerColor = SurfaceMuted,
            disabledContentColor = InkGray)) {
        if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = LocalContentColor.current)
        else Icon(icon, null, Modifier.size(22.dp))
        Spacer(Modifier.width(8.dp))
        Text(label, style = AppType.headline)
    }
}

@Composable
internal fun DeviceManagementEntry(kind: ServiceKind = ServiceKind.Drinking, title: String = "设备管理",
    subtitle: String = "绑定、更换与设备信息", onClick: () -> Unit) {
    SettingsSection { SettingsItem(title, Icons.Outlined.Settings, subtitle, iconTint = kind.ink, onClick = onClick) }
}

@Composable
internal fun DeviceManagementHeader(title: String = "设备管理", onBack: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回", tint = InkDark) }
        Text(title, style = AppType.title2, color = InkDark)
    }
}

@Composable
internal fun ServiceMessage(message: String?, error: Boolean, retry: Boolean = false, busy: Boolean = false, onRetry: () -> Unit = {}) {
    if (message != null) {
        val accent = if (error) Accents.Danger else Accents.Brand
        Row(Modifier.fillMaxWidth().clip(AppShape.tile).background(accent.soft).padding(start = 14.dp, end = 6.dp)
            .heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(if (error) Icons.Outlined.ErrorOutline else Icons.Outlined.Info, null, Modifier.size(18.dp), tint = accent.fg)
            Text(message, color = accent.fg, style = AppType.callout, modifier = Modifier.weight(1f).padding(vertical = 12.dp))
            if (retry) TextButton(onClick = onRetry, enabled = !busy) { Text("重试", color = accent.fg, style = AppType.callout) }
            else Spacer(Modifier.width(2.dp))
        }
    }
}
