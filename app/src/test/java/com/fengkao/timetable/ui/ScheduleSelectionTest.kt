package com.fengkao.timetable.ui

import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Test

class ScheduleSelectionTest {
    private val date = LocalDate.of(2026, 12, 1)
    private val preferences = AppSettings(termWeeks = 18)
    private val historical = CachedSchedule(2024, 2, 100)
    private val latest = CachedSchedule(2026, 1, 200)
    private val browsing = MainUiState().showSchedule(historical, preferences, date).copy(week = 3, manualTermSelection = true)

    @Test fun switchingToHistoricalScheduleClampsWeekToTerm() {
        val shown = MainUiState().showSchedule(historical, preferences, date)
        assertEquals(TermSpec(2024, 2), shown.term)
        assertEquals(18, shown.week)
    }

    @Test fun backgroundRefreshDoesNotJumpAwayFromManualSelection() {
        assertEquals(browsing, browsing.observeSchedule(preferences, latest, date))
        assertEquals(latest, browsing.copy(manualTermSelection = false).observeSchedule(preferences, latest, date).schedule)
    }

    @Test fun newerResultsForTheSameTermDoNotResetTheWeek() {
        val refreshed = historical.copy(fetchedAt = 250)
        val shown = browsing.observeSchedule(preferences, refreshed, date)
        assertEquals(3, shown.week)
        assertEquals(refreshed, shown.schedule)
        assertEquals(shown, shown.observeSchedule(preferences, historical, date))
    }

    @Test fun pendingForegroundRequestTakesPriorityOverBackgroundResult() {
        val syncing = browsing.copy(syncing = true, manualTermSelection = false)
        assertEquals(syncing, syncing.observeSchedule(preferences, latest, date))
    }

    @Test fun newCalendarResetsWeekButUnrelatedSettingsKeepIt() {
        val changed = preferences.copy(termWeeks = 12)
        assertEquals(12, browsing.observeSchedule(changed, null, date).week)
        val unrelated = preferences.copy(showWeekend = false)
        assertEquals(3, browsing.observeSchedule(unrelated, null, date).week)
    }

    @Test fun successfulImportClearsFailureAndKeepsInformationalMessage() {
        val state = MainUiState(syncError = "读取失败")
            .showSchedule(latest, preferences, date, message = "课表已导入")
        assertNull(state.syncFailure)
        assertEquals("课表已导入", state.syncMessage)
        assertEquals("后台失败", state.copy(backgroundSyncError = "后台失败").syncFailure)
    }
}
