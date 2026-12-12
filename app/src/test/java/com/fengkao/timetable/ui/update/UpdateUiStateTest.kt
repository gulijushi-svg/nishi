package com.fengkao.timetable.ui.update

import com.fengkao.timetable.data.update.UpdateInfo
import org.junit.Assert.*
import org.junit.Test

class UpdateUiStateTest {
    private val release = UpdateInfo("2.0", "版本", "", "", null, newer = true)

    @Test fun automaticCheckOnlyPromptsForANewUnskippedRelease() {
        assertEquals(UpdateUiState(), updateResult(null, "", manual = false))
        assertEquals(UpdateUiState(), updateResult(release.copy(newer = false), "", manual = false))
        assertEquals(UpdateUiState(), updateResult(release, "2.0", manual = false))
        assertEquals(release, updateResult(release, "1.5", manual = false).available)
    }

    @Test fun manualCheckExplainsFailureAndSkippedVersion() {
        val failure = updateResult(null, "", manual = true)
        assertTrue(failure.hintError)
        assertNotNull(failure.hint)
        val skipped = updateResult(release, "2.0", manual = true)
        assertNull(skipped.available)
        assertTrue(skipped.hint.orEmpty().contains("2.0"))
        assertFalse(skipped.hintError)
    }

    @Test fun manualCheckDistinguishesAnAvailableUpdateFromTheCurrentVersion() {
        val current = updateResult(release.copy(newer = false), "", manual = true)
        assertFalse(current.hintError)
        assertNotNull(current.hint)
        assertNull(current.available)
        assertEquals(release, updateResult(release, "", manual = true).available)
    }
}
