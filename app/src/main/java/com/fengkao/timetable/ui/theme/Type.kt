package com.fengkao.timetable.ui.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/**
 * 字号阶梯。大标题靠字重和负字距立住，正文 15sp，辅助信息不低于 12sp。
 * 颜色不写在样式里，由调用处按语义（InkDark / InkMid / InkGray）给。
 */
object AppType {
    /** 首页问候、数字主视觉。 */
    val display = TextStyle(fontSize = 32.sp, lineHeight = 40.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.02).em)
    /** 一级页面大标题。 */
    val title1 = TextStyle(fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.015).em)
    /** 二级页面标题、卡片里的主信息。 */
    val title2 = TextStyle(fontSize = 22.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.01).em)
    /** 分区标题、弹层标题。 */
    val title3 = TextStyle(fontSize = 18.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)
    /** 列表行标题、按钮。 */
    val headline = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold)
    val body = TextStyle(fontSize = 15.sp, lineHeight = 22.sp)
    val callout = TextStyle(fontSize = 14.sp, lineHeight = 20.sp)
    val footnote = TextStyle(fontSize = 13.sp, lineHeight = 19.sp)
    val caption = TextStyle(fontSize = 12.sp, lineHeight = 17.sp)
    /** 角标、图例。只给不承载关键信息的文字用。 */
    val micro = TextStyle(fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium)

    /** 等宽数字：余额、绩点、倒计时这类会跳动或要对齐的数。 */
    const val TabularNumbers = "tnum"
}

/** 圆角阶梯：越大的容器圆角越大，内层比外层小一档。 */
object AppShape {
    val sheet = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    val hero = RoundedCornerShape(28.dp)
    val card = RoundedCornerShape(22.dp)
    val tile = RoundedCornerShape(18.dp)
    val control = RoundedCornerShape(14.dp)
    val badge = RoundedCornerShape(12.dp)
    val pill = CircleShape
}
