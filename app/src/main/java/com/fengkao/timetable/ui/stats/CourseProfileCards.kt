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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.WbTwilight
import androidx.compose.material3.ModalBottomSheet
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.data.model.CourseMeta
import com.fengkao.timetable.data.model.CourseType
import com.fengkao.timetable.ui.theme.IsDark

private val LEGEND_OFF: Color get() = if (IsDark) Color(0xFF5A6170) else Color(0xFFC2C9D6)

private val typeColor: (String) -> Color = { t ->
    when (t) {
        CourseType.MAJOR -> INDIGO
        CourseType.PUB -> GREEN
        CourseType.ELE -> PURPLE
        else -> AMBER
    }
}

private val typeDeep: (String) -> Color = { t -> deepOf(typeColor(t)) }

/** 两段式趣味标签：灰色小前缀 + 评价胶囊 */
@Composable
private fun EvalTag(prefix: String, value: String, base: Color) {
    Column {
        Text(prefix, fontSize = 10.sp, color = TEXT_WEAK)
        Spacer(Modifier.height(4.dp))
        SoftPill(value, softOf(base), deepOf(base))
    }
}

/** 时段分布画像卡：趣味标签 → 饼图 → 连堂/空档 */
@Composable
internal fun PeriodProfileCard(b: StatsCalculator.Bundle) {
    val total = b.morningLessons + b.afternoonLessons + b.eveningLessons
    StatCard(Icons.Outlined.WbTwilight, "时段分布画像", INDIGO) {
        // 趣味标签（评价胶囊）
        Row(verticalAlignment = Alignment.CenterVertically) {
            EvalTag("早八受害者指数 ${b.earlyPercent}%", b.earlyLevel, degreeColor(b.earlyPercent))
            Spacer(Modifier.width(8.dp))
            EvalTag("熬夜课等级", b.lateLevel, if ("从不" in b.lateLevel) GREEN else PURPLE)
        }
        Spacer(Modifier.height(14.dp))

        // 饼图 + 图例（0 值扇区不绘制，图例置灰）
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(120.dp)) {
                    val stroke = 24.dp.toPx()
                    val inset = stroke / 2
                    val rect = Size(size.width - inset * 2, size.height - inset * 2)
                    val segs = listOf(
                        b.morningLessons to INDIGO,
                        b.afternoonLessons to AMBER,
                        b.eveningLessons to PURPLE,
                    )
                    var startAngle = -90f
                    segs.forEach { (n, color) ->
                        val sweep = n * 360f / total.coerceAtLeast(1)
                        if (sweep > 0.5f) {
                            drawArc(
                                color = color,
                                startAngle = startAngle,
                                sweepAngle = sweep,
                                useCenter = false,
                                topLeft = Offset(inset, inset),
                                size = rect,
                                style = Stroke(stroke),
                            )
                        }
                        startAngle += sweep
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("$total", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = TEXT_MAIN)
                    Text("节 / 周", fontSize = 9.sp, color = TEXT_WEAK)
                }
            }
            Spacer(Modifier.width(18.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                LegendRow(INDIGO, "上午", b.morningLessons, total)
                LegendRow(AMBER, "下午", b.afternoonLessons, total)
                LegendRow(PURPLE, "晚间", b.eveningLessons, total)
            }
        }

        Spacer(Modifier.height(14.dp))

        // 连堂 / 空档
        StatLine("最长连堂", "${b.maxConsecutive} 节", "出现 ${b.consecutiveCount} 次连堂")
        StatLine("尴尬空档", "${b.gapCount} 次", "累计 ${b.gapMinutes} 分钟")
    }
}

/** 图例行：8dp 圆角方块 + 名称，百分比右对齐；0 值整行置灰 */
@Composable
private fun LegendRow(color: Color, label: String, n: Int, total: Int) {
    val off = n == 0
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Box(
            Modifier
                .size(8.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(if (off) LEGEND_OFF else color)
        )
        Spacer(Modifier.width(8.dp))
        Text(
            "$label $n 节",
            fontSize = 12.sp,
            color = if (off) LEGEND_OFF else TEXT_MAIN,
            modifier = Modifier.weight(1f),
        )
        Text(
            if (total > 0) "${(n * 100 + total / 2) / total}%" else "0%",
            fontSize = 11.sp,
            color = if (off) LEGEND_OFF else TEXT_WEAK,
        )
    }
}

/** 课程类型画像卡：双饼图（课时/学分）+ 专业课 vs 水课滑块 + 学分含金量 */
@Composable
internal fun TypeCard(
    p: StatsCalculator.TypePortrait,
    onEdit: () -> Unit,
) {
    StatCard(
        Icons.AutoMirrored.Outlined.MenuBook,
        "课程类型画像",
        INDIGO,
        trailing = {
            Text(
                "调整标签",
                fontSize = 11.sp,
                color = INDIGO,
                modifier = Modifier.clickable(onClick = onEdit).padding(2.dp),
            )
        },
    ) {
        Spacer(Modifier.height(2.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            TypePie(p, by = "lessons", title = "课时占比")
            Spacer(Modifier.width(14.dp))
            TypePie(p, by = "credits", title = "学分占比")
        }
        Spacer(Modifier.height(12.dp))

        p.items.forEach { item ->
            Row(
                Modifier.fillMaxWidth().padding(vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(typeColor(item.type)))
                Spacer(Modifier.width(8.dp))
                Text(
                    com.fengkao.timetable.data.model.CourseType.label(item.type),
                    fontSize = 12.sp,
                    color = TEXT_MAIN,
                    modifier = Modifier.weight(1f),
                )
                Text("${item.lessons} 节", fontSize = 11.sp, color = TEXT_SUB)
                Spacer(Modifier.width(10.dp))
                Text(
                    if (item.credits > 0.0) "${"%.1f".format(item.credits)} 学分" else "学分未设",
                    fontSize = 11.sp,
                    color = TEXT_WEAK,
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        val total = (p.majorLessons + p.softLessons).coerceAtLeast(1)
        val majorPct = p.majorLessons * 100 / total
        Text("专业课 vs 水课", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = TEXT_MAIN)
        Spacer(Modifier.height(8.dp))

        // 双极渐变条 + 白描边滑块
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(8.dp)
        ) {
            drawRoundRect(
                brush = Brush.horizontalGradient(listOf(INDIGO, Color(0xFF8FDCC0))),
                cornerRadius = CornerRadius(4.dp.toPx()),
                size = size,
            )
            val x = (size.width * majorPct / 100f).coerceIn(6.dp.toPx(), size.width - 6.dp.toPx())
            drawCircle(Color.White, radius = 6.dp.toPx(), center = Offset(x, size.height / 2))
            drawCircle(
                TRACK,
                radius = 6.dp.toPx(),
                center = Offset(x, size.height / 2),
                style = Stroke(1.dp.toPx()),
            )
        }
        Spacer(Modifier.height(4.dp))
        Row {
            Text(
                "专业课 $majorPct%",
                fontSize = 10.sp,
                color = INDIGO_DEEP,
                modifier = Modifier.weight(1f),
            )
            Text("水课 ${100 - majorPct}%", fontSize = 10.sp, color = GREEN_DEEP)
        }

        Spacer(Modifier.height(10.dp))
        val review = when {
            p.creditsGold >= 22.0 -> "地狱修罗场，学分含金量拉满"
            p.creditsGold >= 18.0 -> "标准浓度，学分扎实"
            p.creditsGold >= 12.0 -> "还算轻松，稳步毕业"
            else -> "学分近乎白送，悠着点玩"
        }
        StatLine("学分含金量", "每学分 ≈ ${"%.1f".format(p.creditsGold)} 节课", review)
    }
}

@Composable
private fun TypePie(
    p: StatsCalculator.TypePortrait,
    by: String,
    title: String,
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(86.dp)) {
                val stroke = 12.dp.toPx()
                val inset = stroke / 2
                val rect = Size(size.width - inset * 2, size.height - inset * 2)
                val total = when (by) {
                    "credits" -> p.totalCredits.toFloat()
                    else -> p.totalLessons.toFloat()
                }.coerceAtLeast(0.001f)
                var startAngle = -90f
                p.items.forEach { item ->
                    val v = when (by) {
                        "credits" -> item.credits.toFloat()
                        else -> item.lessons.toFloat()
                    }
                    val sweep = v * 360f / total
                    if (sweep > 0.5f) {
                        drawArc(
                            color = typeColor(item.type),
                            startAngle = startAngle,
                            sweepAngle = sweep,
                            useCenter = false,
                            topLeft = Offset(inset, inset),
                            size = rect,
                            style = Stroke(stroke),
                        )
                    }
                    startAngle += sweep
                }
            }
        }
        Text(title, fontSize = 10.sp, color = TEXT_WEAK, modifier = Modifier.padding(top = 4.dp))
    }
}

/** 课程类型标签编辑面板（改动即时保存） */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
internal fun MetaSheet(
    courses: List<com.fengkao.timetable.data.model.CourseBlock>,
    metaMap: Map<String, CourseMeta>,
    onSave: (String, CourseMeta) -> Unit,
    onDismiss: () -> Unit,
) {
    val distinct = courses.distinctBy { it.name }.sortedBy { it.name }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.padding(horizontal = 18.dp).padding(bottom = 20.dp)) {
            Text("调整课程类型标签", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = TEXT_MAIN)
            Text(
                "类型影响画像饼图；学分默认按周学时估算",
                fontSize = 11.sp,
                color = TEXT_WEAK,
                modifier = Modifier.padding(top = 2.dp),
            )
            Spacer(Modifier.height(8.dp))
            LazyColumn {
                items(distinct.size) { i ->
                    val c = distinct[i]
                    val init = metaMap[c.name]
                        ?: CourseMeta(
                            type = CourseType.infer(c.name),
                            credits = (c.endPeriod - c.startPeriod + 1).toDouble(),
                        )
                    var type by remember { mutableStateOf(init.type) }
                    var creditsText by remember {
                        mutableStateOf(if (init.credits > 0.0) "%.1f".format(init.credits) else "")
                    }

                    // isHard 已废弃（专业课 vs 水课按类型自动划分），提交时保留原值兼容旧数据
                    fun commit(t: String = type, cr: Double = creditsText.toDoubleOrNull() ?: 0.0) {
                        onSave(c.name, CourseMeta(t, cr, init.isHard))
                    }

                    Column(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 8.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(SURFACE_ALT)
                            .padding(10.dp)
                    ) {
                        Text(
                            c.name,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = TEXT_MAIN,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            CourseType.ALL.forEach { t ->
                                val selected = t == type
                                Text(
                                    CourseType.label(t),
                                    fontSize = 10.sp,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                    color = if (selected) Color.White else TEXT_SUB,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(99.dp))
                                        .background(if (selected) INDIGO else SELECTOR_IDLE)
                                        .clickable {
                                            type = t
                                            commit(t = t)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 3.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("学分", fontSize = 11.sp, color = TEXT_WEAK)
                            OutlinedTextField(
                                value = creditsText,
                                onValueChange = {
                                    creditsText = it.filter { ch -> ch.isDigit() || ch == '.' }.take(5)
                                    creditsText.toDoubleOrNull()?.let { v -> commit(cr = v) }
                                },
                                singleLine = true,
                                textStyle = androidx.compose.ui.text.TextStyle(
                                    fontSize = 12.sp,
                                    color = TEXT_MAIN,
                                ),
                                modifier = Modifier
                                    .width(70.dp)
                                    .height(50.dp),
                            )
                            Spacer(Modifier.width(10.dp))
                        }
                    }
                }
            }
        }
    }
}
