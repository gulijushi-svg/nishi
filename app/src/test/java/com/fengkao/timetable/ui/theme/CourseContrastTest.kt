package com.fengkao.timetable.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.assertTrue
import org.junit.Test

class CourseContrastTest {
    @Test fun smallCourseTextStaysLegibleOnEveryPalette() {
        CoursePalettes.forEachIndexed { index, palette ->
            checkContrast("课程 $index", palette.title, palette.container)
            checkContrast("周视图教室 $index", palette.body, palette.container)
            val roomBackground = Color.White.copy(alpha = 0.5f).compositeOver(palette.container)
            val roomText = palette.body.copy(alpha = 0.85f).compositeOver(roomBackground)
            checkContrast("课表教室 $index", roomText, roomBackground)
        }
    }

    private fun checkContrast(label: String, text: Color, background: Color) {
        val ratio = (background.luminance() + 0.05f) / (text.luminance() + 0.05f)
        assertTrue("$label 对比度 $ratio，不足 4.5:1", ratio >= 4.5f)
    }
}
