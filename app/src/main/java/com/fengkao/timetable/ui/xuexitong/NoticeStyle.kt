package com.fengkao.timetable.ui.xuexitong

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.xuexitong.NoticeCategory
import com.fengkao.timetable.data.xuexitong.NoticeFormat
import com.fengkao.timetable.data.xuexitong.XuexitongNotice
import com.fengkao.timetable.ui.theme.Accents
import com.fengkao.timetable.ui.theme.AppShape
import com.fengkao.timetable.ui.theme.BrandGreenSoft
import com.fengkao.timetable.ui.theme.BrandInk
import com.fengkao.timetable.ui.theme.CardWhite
import com.fengkao.timetable.ui.theme.Hairline
import com.fengkao.timetable.ui.theme.InkDark
import com.fengkao.timetable.ui.theme.InkFaint
import com.fengkao.timetable.ui.theme.InkGray
import com.fengkao.timetable.ui.theme.InkMid
import com.fengkao.timetable.ui.theme.IsDark
import com.fengkao.timetable.ui.theme.SageBg
import com.fengkao.timetable.ui.theme.SurfaceMuted
import com.fengkao.timetable.ui.theme.paletteFor

// 通知中心沿用应用的表面、文字和强调色，只保留自己的语义名。
val NoticeBlue: Color get() = BrandInk
val NoticeBlueSoft: Color get() = BrandGreenSoft
val NoticeBg: Color get() = SageBg
val NoticeCard: Color get() = CardWhite
val NoticeHairline: Color get() = Hairline
val NoticeCapsule: Color get() = SurfaceMuted
val NoticeInk: Color get() = InkDark
val NoticeSub: Color get() = InkMid

// 11–12sp 的 meta 文字按 WCAG AA 要 4.5:1；InkGray 在卡片、画布和内嵌块上都过线（见 CourseContrastTest）。
val NoticeMeta: Color get() = InkGray

// 只用于「非文字」场景（图标 tint、轨道、占位装饰）。任何会被阅读的小字都不该用它。
val NoticeFaint: Color get() = InkFaint

val NoticeDangerFg: Color get() = Accents.Danger.fg
val NoticeDangerBg: Color get() = Accents.Danger.soft
val NoticeDangerBorder: Color get() = Accents.Danger.fg.copy(alpha = 0.32f)
val NoticeNeutral: Color get() = InkFaint

/** 玻璃卡外缘描边：和卡片同一条发丝线。 */
val GlassEdgeShadow: Color get() = Hairline

val NoticeCardShape = AppShape.card
val NoticeSheetShape = AppShape.sheet

data class NoticeCourseVisual(
    val courseName: String,
    val base: Color,
    val pillBg: Color,
    val pillText: Color,
)

/** 设计稿指定的课表马卡龙联动色；其余课程沿用应用既有课程色。 */
fun courseBaseColor(courseName: String): Color = when {
    courseName.isBlank() -> NoticeNeutral
    courseName.contains("软件工程") -> Color(0xFFF4B8B8)
    courseName.contains("WEB应用开发", ignoreCase = true) ||
        courseName.contains("WEB 应用开发", ignoreCase = true) -> Color(0xFFF2C6B6)
    courseName.contains("计算机网络") -> Color(0xFFE9B8D2)
    courseName.contains("操作系统") -> Color(0xFFC3CEEA)
    else -> paletteFor(courseName).container
}

fun noticeCourseVisual(notice: XuexitongNotice, courses: List<CourseBlock>): NoticeCourseVisual {
    val name = NoticeFormat.matchCourseName(
        notice.title,
        notice.content,
        courses.map { it.name },
    )
    val base = courseBaseColor(name)
    return NoticeCourseVisual(
        courseName = name,
        base = base,
        pillBg = if (IsDark) lerp(base, Color.Black, 0.55f) else lerp(base, Color.White, 0.55f),
        pillText = if (IsDark) lerp(base, Color.White, 0.40f) else lerp(base, Color.Black, 0.48f),
    )
}

data class CategoryStyle(val bg: Color, val fg: Color, val border: Color)

fun categoryStyle(category: NoticeCategory): CategoryStyle = when (category) {
    NoticeCategory.HOMEWORK -> CategoryStyle(NoticeDangerBg, NoticeDangerFg, NoticeDangerBorder)
    NoticeCategory.SIGNIN -> CategoryStyle(NoticeBlueSoft, NoticeBlue, NoticeBlue.copy(alpha = 0.35f))
    NoticeCategory.ANNOUNCEMENT -> CategoryStyle(NoticeCapsule, NoticeSub, NoticeHairline)
    NoticeCategory.OTHER -> CategoryStyle(NoticeCapsule, NoticeMeta, NoticeHairline)
}
