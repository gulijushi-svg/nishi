package com.fengkao.timetable.ui.schedule

import org.junit.Assert.assertEquals
import org.junit.Test

class AgendaLogicTest {
    @Test fun locationDropsRedundantSchoolName() {
        assertEquals(
            "东校区 明理楼 A201",
            courseLocationText("郑州师范学院 · 东校区", "明理楼 A201"),
        )
    }

    @Test fun locationKeepsDistrictOnlyCampus() {
        assertEquals("东校区 明理楼 A201", courseLocationText("东校区", "明理楼 A201"))
    }

    @Test fun locationSkipsBlankParts() {
        assertEquals("明理楼 A201", courseLocationText("郑州师范学院", "明理楼 A201"))
        assertEquals("东校区", courseLocationText(" 东校区 ", "  "))
        assertEquals("", courseLocationText("", ""))
    }
}
