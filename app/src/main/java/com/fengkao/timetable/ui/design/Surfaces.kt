package com.fengkao.timetable.ui.design

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.fengkao.timetable.ui.theme.Accent
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.AppType
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.campusHighlight

/** 卡片表面：底色 + 1px 发丝线。不加阴影，层次靠画布和卡片的明度差。 */
fun Modifier.cardSurface(
    shape: Shape = AppShape.card,
    color: Color = CardWhite,
    edge: Color = Hairline,
): Modifier = clip(shape).background(color).border(1.dp, edge, shape)

/** 给 Material Surface 用的同一条发丝线。 */
val CardBorder: BorderStroke get() = BorderStroke(1.dp, Hairline)

/**
 * 主视觉卡：品牌蓝渐变，右上一组同心水纹，呼应应用图标里的波纹。
 * 卡片上的文字用 CampusHighlightInk / CampusHighlightMuted。
 */
@Composable
fun HeroCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    shape: Shape = AppShape.hero,
    contentPadding: PaddingValues = PaddingValues(20.dp),
    content: @Composable BoxScope.() -> Unit,
) {
    val body: @Composable () -> Unit = {
        Box(
            Modifier.background(campusHighlight()).drawBehind { drawRipples() }.padding(contentPadding),
            content = content,
        )
    }
    if (onClick != null) {
        Surface(onClick = onClick, modifier = modifier, shape = shape, color = Color.Transparent, content = body)
    } else {
        Surface(modifier = modifier, shape = shape, color = Color.Transparent, content = body)
    }
}

private fun DrawScope.drawRipples() {
    val center = Offset(size.width - 26.dp.toPx(), 18.dp.toPx())
    drawCircle(
        Brush.radialGradient(
            listOf(Color.White.copy(alpha = 0.20f), Color.Transparent),
            center = center,
            radius = size.minDimension * 1.05f,
        ),
        radius = size.minDimension * 1.05f,
        center = center,
    )
    listOf(46.dp, 84.dp, 126.dp).forEachIndexed { index, radius ->
        drawCircle(
            Color.White.copy(alpha = 0.13f - index * 0.03f),
            radius = radius.toPx(),
            center = center,
            style = Stroke(1.dp.toPx()),
        )
    }
    val wave = Path().apply {
        val h = size.height
        val w = size.width
        moveTo(0f, h - 18.dp.toPx())
        cubicTo(w * 0.28f, h - 44.dp.toPx(), w * 0.52f, h + 10.dp.toPx(), w, h - 30.dp.toPx())
        lineTo(w, h)
        lineTo(0f, h)
        close()
    }
    drawPath(wave, Color.White.copy(alpha = 0.06f))
}

/** 图标徽标：功能色浅底 + 功能色图标。首页入口、列表行、空状态共用。 */
@Composable
fun IconBadge(
    icon: ImageVector,
    accent: Accent,
    modifier: Modifier = Modifier,
    size: Dp = 40.dp,
    shape: Shape = AppShape.badge,
) {
    Box(modifier.size(size).clip(shape).background(accent.soft), contentAlignment = Alignment.Center) {
        Icon(icon, contentDescription = null, tint = accent.fg, modifier = Modifier.size(size * 0.52f))
    }
}

/** 分区标题：左边标题，右边可放一个次要动作。 */
@Composable
fun SectionTitle(
    title: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 28.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            title,
            modifier = Modifier.weight(1f).semantics { heading() },
            style = AppType.title3,
            color = InkDark,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        trailing?.invoke(this)
    }
}

/** 胶囊标签：状态、周次、数量。 */
@Composable
fun Pill(
    text: String,
    accent: Accent,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    Row(
        modifier.clip(AppShape.pill).background(accent.soft).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        icon?.let { Icon(it, null, tint = accent.fg, modifier = Modifier.size(14.dp)) }
        Text(text, style = AppType.caption, color = accent.fg, maxLines = 1)
    }
}
