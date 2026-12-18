package com.fengkao.timetable.ui.pickup

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.ui.theme.BrandGreen
import com.fengkao.timetable.ui.theme.IsDark

/**
 * 快递/身份码视觉令牌：主强调色统一走主 App 主题色（随深浅模式动态切换），
 * 仅保留各快递平台（淘宝/拼多多/京东/顺丰/如意邻里）的品牌识别色。
 */
object PickupBrand {
    val Indigo: Color get() = BrandGreen
    val Violet: Color get() = if (IsDark) Color(0xFF6B93CC) else Color(0xFF2F5E9E)
    val Amber = Color(0xFFFFA43D)
    val IndigoDeep: Color get() = if (IsDark) Color(0xFF4D88E5) else Color(0xFF1F4D8C)
    val Blue: Color get() = BrandGreen
    val Cyan: Color get() = if (IsDark) Color(0xFF6EA8FE) else Color(0xFF4F8FF7)

    val Gradient: Brush get() = Brush.horizontalGradient(listOf(Blue, Cyan))
    val GradientVertical: Brush get() = Brush.verticalGradient(listOf(Blue, Cyan))

    /** 各平台品牌色（胶囊选中底色、登录态标识） */
    val PlatformColor: Map<Platform, Color>
        get() = mapOf(
            Platform.PDD to Color(0xFFE02E24),
            Platform.TAOBAO to Color(0xFFFF6A00),
            Platform.JD to Color(0xFFE1251B),
            Platform.SF to if (IsDark) Color(0xFF4B8FE2) else Color(0xFF00396F),
            Platform.RYLL to Color(0xFF00A0E9),
        )
}
