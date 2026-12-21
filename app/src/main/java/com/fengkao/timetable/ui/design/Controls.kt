package com.fengkao.timetable.ui.design

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.fengkao.timetable.ui.theme.Accent
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.SurfaceMuted
import com.fengkao.timetable.ui.theme.SurfaceRaised

/** 主按钮：品牌蓝实心，52dp 高。禁用态保留淡化的品牌色，在卡片上仍然看得出是按钮。 */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    icon: ImageVector? = null,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 52.dp),
        shape = AppShape.control,
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = BrandGreen,
            contentColor = Color.White,
            disabledContainerColor = BrandGreen.copy(alpha = if (IsDark) 0.45f else 0.38f),
            disabledContentColor = Color.White.copy(alpha = 0.85f),
        ),
    ) {
        icon?.let { Icon(it, null, Modifier.size(18.dp)) }
        Text(
            text,
            style = AppType.headline,
            modifier = Modifier.padding(start = if (icon != null) 8.dp else 0.dp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** 次级按钮：浅底、同色相文字，不和主按钮抢视线。 */
@Composable
fun SoftButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    icon: ImageVector? = null,
    accent: Accent = Accents.Brand,
    minHeight: Dp = 48.dp,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = minHeight),
        shape = AppShape.control,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = accent.soft,
            contentColor = accent.fg,
            disabledContainerColor = SurfaceMuted,
            disabledContentColor = InkGray,
        ),
    ) {
        icon?.let { Icon(it, null, Modifier.size(18.dp)) }
        Text(
            text,
            style = AppType.callout.copy(fontWeight = FontWeight.SemiBold),
            modifier = Modifier.padding(start = if (icon != null) 6.dp else 0.dp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** 页面顶部的圆形图标按钮（搜索、添加）。 */
@Composable
fun CircleIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    container: Color = CardWhite,
    tint: Color = InkDark,
    size: Dp = 44.dp,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.size(size),
        shape = AppShape.pill,
        color = container,
        border = if (container == CardWhite) CardBorder else null,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription, tint = tint, modifier = Modifier.size(22.dp))
        }
    }
}

/**
 * 分段控件：滑块跟着选中项走。选项文字过长时各段等宽并截断。
 * 每段是一个 Role.Tab，读屏会播报「已选中」。
 */
@Composable
fun SegmentedTabs(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 44.dp,
) {
    BoxWithConstraints(
        modifier
            .fillMaxWidth()
            .height(height)
            .clip(AppShape.pill)
            .background(SurfaceMuted)
            .padding(4.dp),
    ) {
        val segment = maxWidth / options.size.coerceAtLeast(1)
        val offset by animateDpAsState(
            segment * selectedIndex.coerceIn(0, (options.size - 1).coerceAtLeast(0)),
            spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow),
            label = "segment",
        )
        Surface(
            modifier = Modifier.offset(x = offset).width(segment).height(height - 8.dp),
            shape = AppShape.pill,
            color = SurfaceRaised,
            shadowElevation = if (IsDark) 0.dp else 1.dp,
        ) {}
        Row(Modifier.selectableGroup()) {
            options.forEachIndexed { index, label ->
                val selected = index == selectedIndex
                val ink by animateColorAsState(if (selected) InkDark else InkMid, label = "segmentInk")
                Box(
                    Modifier
                        .weight(1f)
                        .height(height - 8.dp)
                        .clip(AppShape.pill)
                        .selectable(selected = selected, role = Role.Tab) { onSelect(index) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        style = AppType.callout,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                        color = ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
