package com.fengkao.timetable.ui.stats

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.LocalFireDepartment
import androidx.compose.material.icons.automirrored.outlined.TrendingUp
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** 学期进度追踪卡：进度条 + 满课天数换算 + 考试周倒计时 + 学费回本 */
@Composable
internal fun SemesterCard(
    b: StatsCalculator.SemesterProgress,
    tuition: Int,
) {
    val perLesson = if (b.totalLessons > 0) tuition.toDouble() / b.totalLessons else 0.0
    val consumed = perLesson * b.doneLessons
    StatCard(Icons.AutoMirrored.Outlined.TrendingUp, "学期进度追踪", INDIGO) {
        Spacer(Modifier.height(4.dp))

        // 进度条：与「课程类型画像 · 专业课 vs 水课」同款——双极渐变条 + 白描边滑块
        // 左端 = 开学，右端 = 期末；滑块停在「已上百分比」处（600ms 入场补间）
        val frac = animateFraction(b.percent / 100f)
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
            val x = (size.width * frac.value).coerceIn(6.dp.toPx(), size.width - 6.dp.toPx())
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
                "已上 ${b.doneLessons} 节 · ${b.percent}%",
                fontSize = 10.sp,
                color = INDIGO_DEEP,
                style = NUM_STYLE,
                modifier = Modifier.weight(1f),
            )
            Text(
                "剩 ${b.remainLessons} 节",
                fontSize = 10.sp,
                color = GREEN_DEEP,
                style = NUM_STYLE,
            )
        }

        Spacer(Modifier.height(8.dp))
        StatLine("相当于全天满课", "${b.daysEquivalent} 天", "按每天 8 节满课换算")
        StatLine("考试周倒计时", "${b.weeksToExam} 周后", "考前还剩 ${b.remainBeforeExam} 节")
        StatLine(
            "学费回本进度",
            "¥${kotlin.math.floor(consumed).toInt()}",
            "每节约 ¥${"%.1f".format(perLesson)}",
            valueColor = AMBER,
        )
    }
}

/** 学费换算卡：每节课价值大数字 + 本周每日价值排行 + 学费燃烧进度条 + 趣味文案 */
@Composable
internal fun TuitionCard(
    daily: List<Int>,
    progress: StatsCalculator.SemesterProgress,
    tuition: Int,
) {
    val perLesson = if (progress.totalLessons > 0) tuition.toDouble() / progress.totalLessons else 0.0

    val todayIdx = (java.time.LocalDate.now().dayOfWeek.value - 1)
    val todayLessons = daily.getOrElse(todayIdx) { 0 }
    val todayValue = todayLessons * perLesson
    val maxValue = (daily.maxOrNull() ?: 0) * perLesson

    StatCard(Icons.Outlined.AccountBalanceWallet, "学费换算", AMBER) {
        Spacer(Modifier.height(2.dp))

        // 每节课价值（大数字，金额固定琥珀）
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                "%.1f".format(perLesson),
                fontSize = 40.sp,
                fontWeight = FontWeight.ExtraBold,
                color = AMBER,
                lineHeight = 44.sp,
                letterSpacing = (-0.5).sp,
                style = NUM_STYLE,
            )
            Text(
                " 元 / 节",
                fontSize = 13.sp,
                color = TEXT_WEAK,
                modifier = Modifier.padding(bottom = 7.dp),
            )
        }
        Text(
            "总学费 ¥$tuition ÷ ${progress.totalLessons} 节课",
            fontSize = 10.sp,
            color = TEXT_WEAK,
        )

        Spacer(Modifier.height(12.dp))

        // 本周每日上课价值排行（琥珀序列条形图）
        Text("本周每日上课价值", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = TEXT_MAIN)
        Spacer(Modifier.height(8.dp))
        val sorted = daily.indices.filter { daily[it] > 0 }.sortedByDescending { daily[it] }
        sorted.forEach { d ->
            val value = daily[d] * perLesson
            val isToday = d == todayIdx
            Row(
                Modifier.fillMaxWidth().padding(vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "周${DAY_NAMES[d]}" + if (isToday) " ·今天" else "",
                    fontSize = 11.sp,
                    fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal,
                    color = if (isToday) AMBER_DEEP else TEXT_SUB,
                    modifier = Modifier.width(78.dp),
                )
                HBar(
                    if (maxValue > 0) (value / maxValue).toFloat() else 0f,
                    Brush.horizontalGradient(
                        if (isToday) listOf(Color(0xFFFFD666), Color(0xFFE8890C))
                        else listOf(AMBER.copy(alpha = 0.55f), AMBER)
                    ),
                    Modifier.weight(1f),
                )
                Text(
                    "¥%.0f".format(value),
                    fontSize = 10.sp,
                    color = TEXT_WEAK,
                    modifier = Modifier.width(48.dp),
                    textAlign = TextAlign.End,
                )
            }
        }
        if (sorted.isEmpty()) {
            Text("本周没有课，一分钱都不用上", fontSize = 11.sp, color = TEXT_WEAK)
        }

        Spacer(Modifier.height(14.dp))

        // 学费燃烧进度条（琥珀渐变 + 火焰图标）
        val consumed = perLesson * progress.doneLessons
        val burn = animateFraction(progress.percent / 100f)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                Icons.Outlined.LocalFireDepartment,
                contentDescription = null,
                Modifier.size(14.dp),
                tint = AMBER,
            )
            Spacer(Modifier.width(6.dp))
            HBar(burn.value, Brush.horizontalGradient(listOf(Color(0xFFFFD666), Color(0xFFE8890C))), Modifier.weight(1f))
            Text(
                " ${progress.percent}%",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = AMBER_DEEP,
            )
        }
        Spacer(Modifier.height(6.dp))
        Text(
            buildString {
                append("已燃烧 ¥${kotlin.math.floor(consumed).toInt()} / ¥$tuition")
                append('\n')
                append(
                    when {
                        todayLessons == 0 -> "今天没课，学费一分没烧，纯赚"
                        else -> "今天上了 $todayLessons 节课，赚回 ¥${"%.0f".format(todayValue)} 学费"
                    }
                )
            },
            fontSize = 11.sp,
            color = TEXT_SUB,
            lineHeight = 17.sp,
        )
    }
}
