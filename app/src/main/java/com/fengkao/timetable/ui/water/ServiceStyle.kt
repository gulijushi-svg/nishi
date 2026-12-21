package com.fengkao.timetable.ui.water

import androidx.compose.ui.graphics.Color
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.BrandGreen


/** 校园服务的局部识别色；外框仍使用「泥石」品牌。 */
internal enum class ServiceKind {
    Drinking, Laundry;

    /** 实心主按钮的底色，配白字。 */
    val action: Color get() = when (this) {
        Drinking -> BrandGreen
        Laundry -> Color(0xFF5B42C4)
    }
    /** 按压态：action 同色加深约两成。灰色在本界面表示「不可用」，不用于按压反馈。 */
    val actionPressed: Color get() = when (this) {
        Drinking -> Color(0xFF123B73)
        Laundry -> Color(0xFF4A35A3)
    }
    val ink: Color get() = when (this) {
        Drinking -> Accents.Water.fg
        Laundry -> Accents.Laundry.fg
    }
    val soft: Color get() = when (this) {
        Drinking -> Accents.Water.soft
        Laundry -> Accents.Laundry.soft
    }
}
