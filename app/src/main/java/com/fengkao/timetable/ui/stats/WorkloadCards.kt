package com.fengkao.timetable.ui.stats

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Eco
import androidx.compose.material.icons.outlined.Equalizer
import androidx.compose.material.icons.outlined.EventSeat
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fengkao.timetable.ui.theme.IsDark

private val ZERO_GRAY: Color get() = if (IsDark) Color(0xFF3A3E4A) else Color(0xFFD7DCE5)

// 柱状图主色明度序列（低 → 高）
private val BAR_RAMP = listOf(Color(0xFFC9D4FB), Color(0xFF93A8F6), Color(0xFF4E6EF2), Color(0xFF3A54D4))

/** 反向程度（分数越高越健康）：70+ 绿 / 40–69 琥珀 / <40 红 */
private fun healthColor(score: Int): Color = when {
    score >= 70 -> GREEN
    score >= 40 -> AMBER
    else -> RED
}

/** 周度密度卡：柱状图 + 死亡/快乐日 + 单双周对比 + 课间换算 */
@Composable
internal fun WeekDensityCard(b: StatsCalculator.Bundle) {
    StatCard(Icons.Outlined.Equalizer, "周度密度", INDIGO) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            b.deathDay?.let { SoftPill("死亡星期${DAY_NAMES[it]}", RED_SOFT, RED_DEEP) }
            b.happyDay?.let { SoftPill("快乐星期${DAY_NAMES[it]}", GREEN_SOFT, GREEN_DEEP) }
        }
        Spacer(Modifier.height(8.dp))

        // 柱状图：蓝色明度序列编码节数；最大值红 / 最小值绿；0 值灰点
        // 顶部预留 20dp 给数值标签，避免与上方胶囊重叠
        val maxV = (b.dailyLessons.maxOrNull() ?: 0).coerceAtLeast(1)
        val minV = b.dailyLessons.filter { it > 0 }.minOrNull() ?: -1
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(132.dp)
        ) {
            val gap = 14.dp.toPx()
            val plotH = size.height - 20.dp.toPx()
            val barW = (size.width - gap * 6) / 7
            for (d in 0 until 7) {
                val v = b.dailyLessons[d]
                val x = d * (barW + gap)
                val color = when {
                    v == 0 -> ZERO_GRAY
                    v == maxV -> RED
                    v == minV -> GREEN
                    else -> when {
                        v * 100 / maxV <= 25 -> BAR_RAMP[0]
                        v * 100 / maxV <= 50 -> BAR_RAMP[1]
                        v * 100 / maxV <= 75 -> BAR_RAMP[2]
                        else -> BAR_RAMP[3]
                    }
                }
                if (v == 0) {
                    // 0 值：基线短虚线小圆点 + 「0」
                    drawRoundRect(
                        color = ZERO_GRAY,
                        topLeft = Offset(x + barW / 2 - 4.dp.toPx() / 2, size.height - 3.dp.toPx()),
                        size = Size(4.dp.toPx(), 3.dp.toPx()),
                        cornerRadius = CornerRadius(2.dp.toPx()),
                    )
                    drawContext.canvas.nativeCanvas.drawText(
                        "0", x + barW / 2, size.height - 8.dp.toPx(),
                        android.graphics.Paint().apply {
                            setColor(android.graphics.Color.argb(255, 0xC2, 0xC9, 0xD6))
                            textAlign = android.graphics.Paint.Align.CENTER
                            textSize = 10.sp.toPx()
                            isAntiAlias = true
                        },
                    )
                } else {
                    val h = plotH * v / maxV
                    // 顶部 4dp 圆角（底部平齐：矩形下延后裁切）
                    clipRect(left = x, top = 0f, right = x + barW, bottom = size.height) {
                        drawRoundRect(
                            color = color,
                            topLeft = Offset(x, size.height - h),
                            size = Size(barW, h + 4.dp.toPx()),
                            cornerRadius = CornerRadius(4.dp.toPx()),
                        )
                    }
                    drawContext.canvas.nativeCanvas.drawText(
                        "$v", x + barW / 2, size.height - h - 8.dp.toPx(),
                        android.graphics.Paint().apply {
                            setColor(android.graphics.Color.argb(255, 0x1F, 0x24, 0x30))
                            textAlign = android.graphics.Paint.Align.CENTER
                            textSize = 10.sp.toPx()
                            isAntiAlias = true
                        },
                    )
                }
                // 星期标签（与柱同 x，保证对齐）
                drawContext.canvas.nativeCanvas.drawText(
                    DAY_NAMES[d], x + barW / 2, size.height + 12.sp.toPx(),
                    android.graphics.Paint().apply {
                        setColor(android.graphics.Color.argb(255, 0x9A, 0xA3, 0xB2))
                        textAlign = android.graphics.Paint.Align.CENTER
                        textSize = 10.sp.toPx()
                        isAntiAlias = true
                    },
                )
            }
        }
        Spacer(Modifier.height(18.dp))

        // 单双周对比
        StatLine(
            "单周 / 双周",
            "${b.oddLessons} 节 / ${b.evenLessons} 节",
            when {
                b.oddLessons == b.evenLessons -> "单双周一样多"
                else -> {
                    val diff = b.oddLessons - b.evenLessons
                    val base = b.evenLessons.coerceAtLeast(1)
                    val pct = (kotlin.math.abs(diff) * 100 + base / 2) / base
                    (if (diff > 0) "单周多 " else "双周多 ") + "$pct%"
                }
            },
        )

        // 课间换算
        StatLine(
            "周课间累计",
            "${b.breakMinutes} 分钟",
            "≈ 短视频 ${b.breakMinutes * 60 / 15} 条 · 课间餐 ${b.breakMinutes / 20} 份",
        )
    }
}

private fun nightTone(level: Int): Color = when (level) {
    0 -> GREEN
    1 -> AMBER
    else -> PURPLE
}

/** 作息健康指数卡：健康评分环 + 早餐缺失率 / 熬夜风险 / 喘息半天 + 个性化建议 */
@Composable
internal fun HealthIndexCard(h: StatsCalculator.HealthIndex) {
    val color = healthColor(h.score)
    StatCard(Icons.Outlined.Eco, "作息健康指数", GREEN) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            ScoreRing(h.score, color, "健康分")
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                SoftPill(h.level, softOf(color), deepOf(color))
                Spacer(Modifier.height(7.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    SoftPill(h.breakfastTag, GREEN_SOFT, GREEN_DEEP)
                    SoftPill("熬夜${h.nightRisk}", softOf(nightTone(h.nightRiskLevel)), deepOf(nightTone(h.nightRiskLevel)))
                }
                Spacer(Modifier.height(7.dp))
                Text(
                    "一周 ${h.weekDays} 天里，有 ${h.breathHalfDays} 个半天能喘口气",
                    fontSize = 11.sp,
                    color = TEXT_WEAK,
                    lineHeight = 16.sp,
                )
            }
        }

        Spacer(Modifier.height(12.dp))
        StatLine(
            "早餐缺失率",
            "${h.breakfastMissRate}%",
            if (h.earlyDays == 0) "本周没有早八，早餐自由"
            else "${h.earlyDays} 天有早八 · 最早 ${h.earliestStartText}",
        )
        StatLine(
            "最晚下课",
            h.latestEndText,
            if (h.latestDay != null) "周${DAY_NAMES[h.latestDay]} · 熬夜${h.nightRisk}"
            else "本周无课，完全不熬夜",
        )
        StatLine(
            "喘息半天",
            "${h.breathHalfDays} 个",
            "共 ${h.totalHalfDays} 个半天 · 空闲 ${h.breathHalfDays * 100 / h.totalHalfDays.coerceAtLeast(1)}%",
        )

        Spacer(Modifier.height(10.dp))
        AdviceBlock(h.advice)
    }
}

/** 环形评分：轨道 #EDF0F5 + 进度弧 + 中心大数字（深色系字） */
@Composable
private fun ScoreRing(score: Int, color: Color, label: String) {
    val sweepState = animateFraction(score / 100f)
    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(88.dp)) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 9.dp.toPx()
            val inset = stroke / 2f
            val rect = Size(size.width - inset * 2, size.height - inset * 2)
            drawArc(
                color = TRACK,
                startAngle = 0f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = rect,
                style = Stroke(stroke),
            )
            val sweep = 360f * sweepState.value
            if (sweep > 0.5f) {
                drawArc(
                    color = color,
                    startAngle = -90f,
                    sweepAngle = sweep,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = rect,
                    style = Stroke(stroke, cap = StrokeCap.Round),
                )
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "$score",
                fontSize = 30.sp,
                fontWeight = FontWeight.ExtraBold,
                color = deepOf(color),
                lineHeight = 32.sp,
                style = NUM_STYLE,
            )
            Text(label, fontSize = 9.sp, color = TEXT_WEAK)
        }
    }
}

/** 卡片底部的建议 / 吐槽块：#F6F7F9 浅灰圆角提示条 */
@Composable
private fun AdviceBlock(text: String) {
    Box(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(SURFACE_ALT)
            .padding(horizontal = 11.dp, vertical = 9.dp)
    ) {
        Text(text, fontSize = 11.5.sp, color = TEXT_SUB, lineHeight = 17.sp)
    }
}

/** 课程坐牢指数卡：指数大数字 + 一周坐牢日历 + 分类统计 + 连堂明细 + 吐槽文案 */
@Composable
internal fun PrisonIndexCard(p: StatsCalculator.PrisonIndex) {
    val color = degreeColor(p.score)
    StatCard(Icons.Outlined.EventSeat, "课程坐牢指数", RED) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                "${p.score}",
                fontSize = 46.sp,
                fontWeight = FontWeight.ExtraBold,
                color = color,
                lineHeight = 48.sp,
                letterSpacing = (-0.5).sp,
                style = NUM_STYLE,
            )
            Text(" 分", fontSize = 13.sp, color = TEXT_WEAK, modifier = Modifier.padding(bottom = 8.dp))
            Spacer(Modifier.weight(1f))
            SoftPill(p.level, softOf(color), deepOf(color))
        }
        Spacer(Modifier.height(10.dp))

        // 坐牢程度条（程度色阶）
        val prisonFill = animateFraction(p.score / 100f)
        HBar(prisonFill.value, Brush.horizontalGradient(listOf(color.copy(alpha = 0.55f), color)))

        Spacer(Modifier.height(14.dp))

        // 一周坐牢日历条（上午=靛蓝 / 下午=琥珀 / 全天=红）
        Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            p.dayFlags.forEachIndexed { d, flag ->
                val (bg, fg) = when (flag) {
                    StatsCalculator.DAY_FULL -> RED to Color.White
                    StatsCalculator.DAY_AM -> INDIGO to Color.White
                    StatsCalculator.DAY_PM -> AMBER to Color.White
                    StatsCalculator.DAY_BUSY -> BUSY_TRACK to TEXT_SUB
                    else -> Color(0xFFF2F4F8) to TEXT_WEAK
                }
                Box(
                    Modifier
                        .weight(1f)
                        .height(38.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(bg),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(DAY_NAMES[d], fontSize = 11.sp, fontWeight = FontWeight.Medium, color = fg)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            LegendDot(INDIGO, "上午坐牢 ${p.amPrisonDays} 天")
            LegendDot(AMBER, "下午坐牢 ${p.pmPrisonDays} 天")
            LegendDot(RED, "全天坐牢 ${p.fullPrisonDays} 天")
        }

        Spacer(Modifier.height(10.dp))
        StatLine(
            "4 节连堂",
            "${p.chain4Count} 次",
            if (p.chain4Count == 0) "没有连着 4 节的课，非常自由"
            else "一周有 ${p.chain4Count} 段连着 4 节以上",
        )
        StatLine(
            "最长连续上课",
            p.maxContinuousText,
            if (p.maxContinuousDay != null) "周${DAY_NAMES[p.maxContinuousDay]} · 连着 ${p.maxContinuousPeriods} 节（已扣午休）"
            else "本周无课",
        )

        Spacer(Modifier.height(10.dp))
        AdviceBlock(p.roast)
    }
}

@Composable
private fun LegendDot(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(color))
        Spacer(Modifier.width(4.dp))
        Text(text, fontSize = 10.sp, color = TEXT_WEAK)
    }
}
