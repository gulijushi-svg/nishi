package com.fengkao.timetable.ui.stats

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.DirectionsWalk
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.NightsStay
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.model.BusyBlock

// 空闲时间轴绿序列
private val FREE_BIG = Color(0xFF2EBE86)
private val FREE_SHORT = Color(0xFF8FDCC0)
private val FREE_FRAG = Color(0xFFF5C451)

private val TIME_RE = Regex("""^([01]?\d|2[0-3]):([0-5]\d)$""")

private fun fmtDur(min: Int): String = when {
    min <= 0 -> "0 分钟"
    min < 60 -> "$min 分钟"
    else -> {
        val h = min / 60
        val m = min % 60
        if (m == 0) "$h 小时" else "$h 小时 $m 分"
    }
}

internal fun busyDayLabel(dayOfWeek: Int): String =
    DAY_NAMES.getOrNull(dayOfWeek - 1)?.let { "周$it" } ?: "星期无效"

private fun fmtClock(min: Int): String = "%02d:%02d".format(min / 60, min % 60)

/** 推荐用途胶囊配色 + 图标：午休=琥珀+月亮 / 自习=靛蓝+书本 / 外出=紫+脚步 */
private fun tagStyle(tag: String): Triple<Color, Color, androidx.compose.ui.graphics.vector.ImageVector> = when {
    "午休" in tag -> Triple(AMBER_SOFT, AMBER_DEEP, Icons.Outlined.NightsStay)
    "自习" in tag -> Triple(INDIGO_SOFT, INDIGO_DEEP, Icons.AutoMirrored.Outlined.MenuBook)
    else -> Triple(PURPLE_SOFT, PURPLE_DEEP, Icons.AutoMirrored.Outlined.DirectionsWalk)
}

/**
 * 空闲时间块分析卡：周总/日均空闲 + 每日时间轴（绿序列空闲、灰占用）
 * + 三档分类统计 + 大段明细（自动标注推荐用途）+ 用户事务占用管理。
 */
@Composable
internal fun FreeTimeCard(
    analysis: StatsCalculator.FreeBlockAnalysis,
    busyBlocks: List<BusyBlock>,
    weekDays: Int,
    onAdd: () -> Unit,
    onRemove: (Long) -> Unit,
) {
    StatCard(Icons.Outlined.HourglassEmpty, "空闲时间块分析", GREEN) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "本周空闲 ${fmtDur(analysis.totalFreeMinutes)} · 日均 ${fmtDur(analysis.avgFreeMinutes)}",
                fontSize = 11.sp,
                color = TEXT_WEAK,
                modifier = Modifier.weight(1f),
            )
            Text(
                "添加事务",
                fontSize = 10.sp,
                color = INDIGO,
                modifier = Modifier.clickable(onClick = onAdd).padding(2.dp),
            )
        }
        Spacer(Modifier.height(12.dp))

        // 每日时间轴：窗口 [dayWindowStart, dayWindowEnd]，灰色 = 占用（上课 + 事务）
        val span = (analysis.dayWindowEnd - analysis.dayWindowStart).coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (d in 1..weekDays) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("周${DAY_NAMES[d - 1]}", fontSize = 10.sp, color = TEXT_WEAK, modifier = Modifier.width(26.dp))
                    Canvas(Modifier.weight(1f).height(16.dp)) {
                        drawRoundRect(
                            color = BUSY_TRACK,
                            topLeft = Offset.Zero,
                            size = size,
                            cornerRadius = CornerRadius(8.dp.toPx()),
                        )
                        analysis.blocks.filter { it.dayOfWeek == d }.forEach { b ->
                            val x = (b.startMin - analysis.dayWindowStart) * size.width / span
                            val w = b.minutes * size.width / span
                            when (b.category) {
                                StatsCalculator.BIG -> drawRoundRect(
                                    color = FREE_BIG,
                                    topLeft = Offset(x, 0f),
                                    size = Size(w.coerceAtLeast(2f), size.height),
                                    cornerRadius = CornerRadius(8.dp.toPx()),
                                )
                                StatsCalculator.SHORT -> drawRoundRect(
                                    color = FREE_SHORT,
                                    topLeft = Offset(x, 0f),
                                    size = Size(w.coerceAtLeast(2f), size.height),
                                    cornerRadius = CornerRadius(8.dp.toPx()),
                                )
                                else -> drawRoundRect(
                                    color = FREE_FRAG,
                                    topLeft = Offset(x, (size.height - 4.dp.toPx()) / 2),
                                    size = Size(w.coerceAtLeast(4.dp.toPx()), 4.dp.toPx()),
                                    cornerRadius = CornerRadius(2.dp.toPx()),
                                )
                            }
                        }
                    }
                }
            }
        }
        Text(
            "${fmtClock(analysis.dayWindowStart)} – ${fmtClock(analysis.dayWindowEnd)} · 窗口跟随作息表",
            fontSize = 9.sp,
            color = TEXT_WEAK,
            modifier = Modifier.padding(top = 4.dp).align(Alignment.End),
        )
        Spacer(Modifier.height(10.dp))

        // 三档分类统计（前缀圆点与时间轴颜色一一对应）
        StatLine(
            "完整大段空闲",
            "${analysis.bigCount} 段",
            "共 ${fmtDur(analysis.bigMinutes)} · 2 小时以上",
            dot = FREE_BIG,
        )
        StatLine(
            "短空闲",
            "${analysis.shortCount} 段",
            "共 ${fmtDur(analysis.shortMinutes)} · 30 分钟 – 2 小时",
            dot = FREE_SHORT,
        )
        StatLine(
            "碎片化时间",
            "${analysis.fragCount} 段",
            "共 ${fmtDur(analysis.fragMinutes)} · 30 分钟以内",
            dot = FREE_FRAG,
        )

        // 大段明细（含推荐标注）；超过 4 段时默认折叠，点「展开」查看全部
        val bigs = analysis.blocks.filter { it.category == StatsCalculator.BIG }
        if (bigs.isNotEmpty()) {
            var expanded by remember { mutableStateOf(false) }
            Spacer(Modifier.height(8.dp))
            Text("大段空闲推荐", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = TEXT_MAIN)
            Spacer(Modifier.height(4.dp))
            (if (expanded) bigs else bigs.take(4)).forEach { b ->
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "周${DAY_NAMES[b.dayOfWeek - 1]} ${fmtClock(b.startMin)}–${fmtClock(b.endMin)}",
                        fontSize = 11.sp,
                        color = TEXT_SUB,
                        modifier = Modifier.weight(1f),
                    )
                    Text(fmtDur(b.minutes), fontSize = 10.sp, color = TEXT_WEAK)
                    Spacer(Modifier.width(8.dp))
                    b.tag?.let {
                        val (soft, deep, icon) = tagStyle(it)
                        SoftPill(it, soft, deep, icon)
                    }
                }
            }
            if (bigs.size > 4) {
                Text(
                    if (expanded) "收起" else "展开全部 ${bigs.size} 段空闲时间",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    color = INDIGO,
                    modifier = Modifier
                        .clickable { expanded = !expanded }
                        .padding(top = 4.dp, bottom = 2.dp),
                )
            }
        }

        // 已添加的事务占用
        if (busyBlocks.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text("已添加事务（每周重复）", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = TEXT_MAIN)
            Spacer(Modifier.height(4.dp))
            busyBlocks.forEach { blk ->
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(BUSY_TRACK))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        blk.title,
                        fontSize = 11.sp,
                        color = TEXT_MAIN,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "${busyDayLabel(blk.dayOfWeek)} ${fmtClock(blk.startMin)}–${fmtClock(blk.endMin)}",
                        fontSize = 10.sp,
                        color = TEXT_WEAK,
                        modifier = Modifier.weight(1f),
                        textAlign = TextAlign.End,
                    )
                    Text(
                        "删除",
                        fontSize = 10.sp,
                        color = RED_DEEP,
                        modifier = Modifier
                            .clickable { onRemove(blk.id) }
                            .padding(start = 8.dp, top = 2.dp, bottom = 2.dp),
                    )
                }
            }
        }
    }
}

/** 添加事务占用对话框：名称 + 星期 + 起止时间（HH:mm，每周重复） */
@Composable
internal fun BusyBlockDialog(
    weekDays: Int,
    onConfirm: (title: String, dayOfWeek: Int, startMin: Int, endMin: Int) -> Unit,
    onDismiss: () -> Unit,
) {
    var title by remember { mutableStateOf("") }
    var day by remember { mutableStateOf(1) }
    var startText by remember { mutableStateOf("") }
    var endText by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    fun toMin(t: String): Int? {
        val m = TIME_RE.matchEntire(t.trim()) ?: return null
        return m.groupValues[1].toInt() * 60 + m.groupValues[2].toInt()
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("添加事务占用", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = TEXT_MAIN) },
        text = {
            Column {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("事务名称（如：社团例会）") },
                    singleLine = true,
                )
                Spacer(Modifier.height(10.dp))
                Text("星期（每周重复）", fontSize = 12.sp, color = TEXT_WEAK)
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (d in 1..weekDays) {
                        val selected = d == day
                        Text(
                            DAY_NAMES[d - 1],
                            fontSize = 11.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                            color = if (selected) Color.White else TEXT_SUB,
                            modifier = Modifier
                                .clip(RoundedCornerShape(99.dp))
                                .background(if (selected) INDIGO else SELECTOR_IDLE)
                                .clickable { day = d }
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                Row {
                    OutlinedTextField(
                        value = startText,
                        onValueChange = { startText = it },
                        label = { Text("开始 HH:mm") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(10.dp))
                    OutlinedTextField(
                        value = endText,
                        onValueChange = { endText = it },
                        label = { Text("结束 HH:mm") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
                error?.let {
                    Spacer(Modifier.height(6.dp))
                    Text(it, fontSize = 12.sp, color = RED_DEEP)
                }
            }
        },
        confirmButton = {
            Text(
                "添加",
                fontWeight = FontWeight.Bold,
                color = INDIGO,
                modifier = Modifier.clickable {
                    val s = toMin(startText)
                    val e = toMin(endText)
                    when {
                        title.isBlank() -> error = "请填写事务名称"
                        s == null || e == null -> error = "时间格式应为 HH:mm，如 14:30"
                        e <= s -> error = "结束时间需晚于开始时间"
                        else -> {
                            onConfirm(title, day, s, e)
                            onDismiss()
                        }
                    }
                }.padding(horizontal = 8.dp, vertical = 4.dp),
            )
        },
        dismissButton = {
            Text("取消", color = TEXT_WEAK, modifier = Modifier.clickable(onClick = onDismiss).padding(8.dp))
        },
    )
}
