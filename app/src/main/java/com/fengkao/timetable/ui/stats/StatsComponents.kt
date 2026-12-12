package com.fengkao.timetable.ui.stats

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.ui.theme.IsDark

// 中性
private val PAGE_CARD: Color get() = if (IsDark) Color(0xFF1C1C20) else Color(0xFFFFFFFF)
internal val TEXT_MAIN: Color get() = if (IsDark) Color(0xFFE8E9EE) else Color(0xFF1F2430)
internal val TEXT_SUB: Color get() = if (IsDark) Color(0xFFA9B0BC) else Color(0xFF5B6472)
internal val TEXT_WEAK: Color get() = if (IsDark) Color(0xFF828A9A) else Color(0xFF9AA3B2)
internal val TRACK: Color get() = if (IsDark) Color(0xFF2A2D36) else Color(0xFFEDF0F5)

/** 次级浅底（建议条 / 面板内小卡） */
internal val SURFACE_ALT: Color get() = if (IsDark) Color(0xFF23252B) else Color(0xFFF6F7F9)

/** 选择器未选中底 */
internal val SELECTOR_IDLE: Color get() = if (IsDark) Color(0xFF2A2D36) else Color(0xFFF2F4F8)

// 品牌主色：靛蓝
internal val INDIGO = Color(0xFF4E6EF2)
internal val INDIGO_SOFT: Color get() = if (IsDark) Color(0xFF232A45) else Color(0xFFECEEFE)
internal val INDIGO_DEEP: Color get() = if (IsDark) Color(0xFFA8BDF8) else Color(0xFF3A54D4)

// 语义色（主色双模式通用；浅底/深字随主题切换）
internal val GREEN = Color(0xFF2EBE86)
internal val GREEN_SOFT: Color get() = if (IsDark) Color(0xFF173428) else Color(0xFFE4F7EF)
internal val GREEN_DEEP: Color get() = if (IsDark) Color(0xFF7FDCA8) else Color(0xFF179669)
internal val AMBER = Color(0xFFF5A623)
internal val AMBER_SOFT: Color get() = if (IsDark) Color(0xFF3A2E14) else Color(0xFFFEF3E0)
internal val AMBER_DEEP: Color get() = if (IsDark) Color(0xFFFFC96B) else Color(0xFFB7791F)
internal val PURPLE = Color(0xFF8B6CF0)
internal val PURPLE_SOFT: Color get() = if (IsDark) Color(0xFF292348) else Color(0xFFF0ECFD)
internal val PURPLE_DEEP: Color get() = if (IsDark) Color(0xFFBBA6F5) else Color(0xFF6B4BD4)
internal val RED = Color(0xFFF25757)
internal val RED_SOFT: Color get() = if (IsDark) Color(0xFF3A1F1F) else Color(0xFFFDECEC)
internal val RED_DEEP: Color get() = if (IsDark) Color(0xFFF19994) else Color(0xFFD43C3C)

internal val BUSY_TRACK: Color get() = if (IsDark) Color(0xFF2A2D36) else Color(0xFFE3E7EF)

internal val DAY_NAMES = listOf("一", "二", "三", "四", "五", "六", "日")

/** 统计数字统一等宽数字轴（tnum）：多行数值天然纵向对齐 */
internal val NUM_STYLE = TextStyle(fontFeatureSettings = "tnum")

/** 进度类元素的单次入场补间（600ms，只在数据变化时重放；无循环动画） */
@Composable
internal fun animateFraction(target: Float): androidx.compose.runtime.State<Float> {
    val frac = remember { Animatable(0f) }
    LaunchedEffect(target) {
        frac.snapTo(0f)
        frac.animateTo(target.coerceIn(0f, 1f), tween(600, easing = FastOutSlowInEasing))
    }
    return frac.asState()
}

/** 程度色阶：0–40 绿 / 40–70 琥珀 / 70–100 红（分数越高越严重时使用） */
internal fun degreeColor(score: Int): Color = when {
    score <= 40 -> GREEN
    score <= 70 -> AMBER
    else -> RED
}

internal fun deepOf(base: Color): Color = when (base) {
    GREEN -> GREEN_DEEP
    AMBER -> AMBER_DEEP
    RED -> RED_DEEP
    PURPLE -> PURPLE_DEEP
    else -> INDIGO_DEEP
}

internal fun softOf(base: Color): Color = when (base) {
    GREEN -> GREEN_SOFT
    AMBER -> AMBER_SOFT
    RED -> RED_SOFT
    PURPLE -> PURPLE_SOFT
    else -> INDIGO_SOFT
}

/** 统一卡片：白底 16dp 圆角 + 图标标题 */
@Composable
internal fun StatCard(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    iconColor: Color,
    trailing: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null,
    content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit,
) {
    Column(
        Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(PAGE_CARD)
            .padding(16.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, Modifier.size(22.dp), tint = iconColor)
            Spacer(Modifier.width(8.dp))
            Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = TEXT_MAIN, modifier = Modifier.weight(1f))
            trailing?.invoke(this)
        }
        Spacer(Modifier.height(12.dp))
        content()
    }
}

/** 评价胶囊：浅底 + 同色系深字（可带小图标） */
@Composable
internal fun SoftPill(
    text: String,
    soft: Color,
    deep: Color,
    icon: androidx.compose.ui.graphics.vector.ImageVector? = null,
) {
    Row(
        Modifier
            .clip(RoundedCornerShape(99.dp))
            .background(soft)
            .padding(horizontal = 9.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, Modifier.size(11.dp), tint = deep)
            Spacer(Modifier.width(4.dp))
        }
        Text(text, fontSize = 10.sp, fontWeight = FontWeight.Medium, color = deep)
    }
}

/** 数据行：左标签 + 右对齐数值（隐形右轴），解释小字排在数值下方 */
@Composable
internal fun StatLine(
    label: String,
    value: String,
    sub: String,
    valueColor: Color = TEXT_MAIN,
    dot: Color? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (dot != null) {
            Box(Modifier.size(7.dp).clip(CircleShape).background(dot))
            Spacer(Modifier.width(7.dp))
        }
        Text(label, fontSize = 13.sp, color = TEXT_SUB, modifier = Modifier.weight(1f))
        Column(horizontalAlignment = Alignment.End) {
            Text(
                value,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = valueColor,
                style = NUM_STYLE,
            )
            Text(sub, fontSize = 10.sp, color = TEXT_WEAK, modifier = Modifier.padding(top = 1.dp))
        }
    }
}

/** 横向条形：轨道 #EDF0F5 / 8dp 高 / 全圆角，填充可带渐变 */
@Composable
internal fun HBar(
    fraction: Float,
    fill: Brush,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier
            .height(8.dp)
            .clip(RoundedCornerShape(99.dp))
            .background(TRACK)
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraction.coerceIn(0f, 1f))
                .height(8.dp)
                .clip(RoundedCornerShape(99.dp))
                .background(fill)
        )
    }
}

@Composable
internal fun EmptyCard(text: String) {
    Column(
        Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(PAGE_CARD)
            .padding(vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text, fontSize = 14.sp, color = TEXT_WEAK, lineHeight = 22.sp)
    }
}
