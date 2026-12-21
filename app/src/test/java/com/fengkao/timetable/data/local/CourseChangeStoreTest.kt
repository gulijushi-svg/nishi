package com.fengkao.timetable.data.local

import com.fengkao.timetable.data.model.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class CourseChangeStoreTest {
    @get:Rule val folder = TemporaryFolder()
    private val slot = CourseBlock("课程", "A", "", "", 1, 1, 2, listOf(1, 2), "")
    private val old = CachedSchedule(2026, 1, 1, StudentInfo(studentId = "A"), listOf(slot))
    private val next = old.copy(courses = listOf(slot.copy(place = "B")), fetchedAt = 2)

    @Test fun diffIsWrittenOnceAndResetOnLogout() {
        val cache = ScheduleCache(folder.root)
        val history = CourseChangeStore(folder.root)
        cache.save(old)
        assertTrue(history.load().isEmpty())
        cache.save(next)
        val delta = history.load().single()
        assertEquals(ChangeType.CHANGED, delta.type)
        assertTrue("A" in delta.detail && "B" in delta.detail)
        cache.save(next.copy(courses = emptyList()))
        assertEquals(next, cache.load())
        cache.clear()
        assertTrue(history.load().isEmpty())
        assertNull(cache.load())
    }

    @Test fun crossAccountSourceTermAndFirstSyncDontEmitChanges() {
        for (other in listOf(next.copy(term = 2), next.copy(source = "xuexitong"),
            next.copy(student = StudentInfo(studentId = "B")), next.copy(courses = emptyList()))) {
            assertTrue(scheduleChanges(old, other).isEmpty())
        }
        val more = next.copy(courses = old.courses + next.courses)
        assertEquals(ChangeType.ADDED, scheduleChanges(old, more).single().type)
        assertEquals(ChangeType.REMOVED, scheduleChanges(more, old).single().type)
        assertTrue(scheduleChanges(more, more.copy(courses = more.courses.reversed())).isEmpty())
    }

    @Test fun hiddenKeysDisambiguateManualAndOfficialSlots() {
        val custom = CustomCourse("课程", "A", "", 1, 1, 2, 1, 2).toCourseBlock()
        assertNotEquals(slot.stableKey, custom.stableKey)
        assertNotEquals(slot.stableKey, slot.copy(place = "B").stableKey)
        assertEquals(setOf(slot.stableKey), setOf(slot.legacyKey).resolveCourseKeys(listOf(slot, custom)))
    }
}
