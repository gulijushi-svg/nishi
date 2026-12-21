package com.fengkao.timetable.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Test

class CourseContrastTest {
    @After fun resetTheme() = updateThemeDark(false)

    @Test fun smallCourseTextStaysLegibleOnEveryPalette() = checkPalettes(dark = false)

    @Test fun smallCourseTextStaysLegibleOnEveryDarkPalette() = checkPalettes(dark = true)

    @Test fun accentsAndInkStayLegibleOnEverySurface() {
        listOf(false, true).forEach { dark ->
            updateThemeDark(dark)
            val mode = if (dark) "深色" else "浅色"
            listOf(
                "品牌" to Accents.Brand, "喝水" to Accents.Water, "洗衣" to Accents.Laundry,
                "电费" to Accents.Power, "成绩" to Accents.Grades, "考试" to Accents.Exams,
                "口袋" to Accents.Pocket, "学习" to Accents.Learning, "快递" to Accents.Express, "危险" to Accents.Danger,
            ).forEach { (name, accent) ->
                checkContrast("$mode $name 浅底", accent.fg, accent.soft)
                checkContrast("$mode $name 卡片", accent.fg, CardWhite)
                checkContrast("$mode $name 画布", accent.fg, SageBg)
            }
            listOf("主文字" to InkDark, "次级文字" to InkMid, "辅助文字" to InkGray).forEach { (name, ink) ->
                checkContrast("$mode $name 卡片", ink, CardWhite)
                checkContrast("$mode $name 画布", ink, SageBg)
                checkContrast("$mode $name 内嵌块", ink, SurfaceMuted)
            }
            checkContrast("$mode 主视觉卡次级文字", CampusHighlightMuted, CampusHighlightTop)
            checkContrast("$mode 主视觉卡按钮文字", CampusHighlightOnInk, CampusHighlightInk)
        }
    }

    private fun checkPalettes(dark: Boolean) {
        updateThemeDark(dark)
        CoursePalettes.forEachIndexed { index, palette ->
            checkContrast("课程 $index", palette.title, palette.container)
            checkContrast("周视图教室 $index", palette.body, palette.container)
            val roomBackground = palette.footer.compositeOver(palette.container)
            val roomText = palette.body.copy(alpha = 0.85f).compositeOver(roomBackground)
            checkContrast("课表教室 $index", roomText, roomBackground)
        }
    }

    private fun checkContrast(label: String, text: Color, background: Color) {
        val lighter = maxOf(text.luminance(), background.luminance())
        val darker = minOf(text.luminance(), background.luminance())
        val ratio = (lighter + 0.05f) / (darker + 0.05f)
        assertTrue("$label 对比度 $ratio，不足 4.5:1", ratio >= 4.5f)
    }
}
