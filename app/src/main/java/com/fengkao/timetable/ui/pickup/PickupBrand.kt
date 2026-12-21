package com.fengkao.timetable.ui.pickup

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.fengkao.timetable.data.pickup.model.Platform

/** 品牌色只用于平台标记。码值、按钮、状态和进度跟随应用的明暗主题。 */
internal object PickupBrand {
    @Composable
    fun color(platform: Platform): Color {
        val dark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
        return when (platform) {
            Platform.PDD -> if (dark) Color(0xFFFF9D96) else Color(0xFFB4231B)
            Platform.TAOBAO -> if (dark) Color(0xFFFFB36F) else Color(0xFFA94700)
            Platform.SF -> if (dark) Color(0xFF8AB4F8) else Color(0xFF00396F)
        }
    }
}
