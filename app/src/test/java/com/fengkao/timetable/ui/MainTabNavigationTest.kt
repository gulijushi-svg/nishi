package com.fengkao.timetable.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class MainTabNavigationTest {
    @Test
    fun switchingTabsKeepsThePageVersions() {
        val state = MainUiState().selectTab(2).selectTab(0).selectTab(2)

        assertEquals(2, state.selectedTab)
        assertEquals(setOf(0, 2), state.visitedTabs)
        assertEquals(emptyMap<Int, Int>(), state.tabResetVersions)
    }

    @Test
    fun reselectingATabResetsOnlyThatTab() {
        val state = MainUiState().selectTab(2).selectTab(2).selectTab(1).selectTab(1)

        assertEquals(1, state.selectedTab)
        assertEquals(mapOf(2 to 1, 1 to 1), state.tabResetVersions)
        assertEquals(state.tabResetVersions, state.selectTab(2).tabResetVersions)
    }

    @Test
    fun shareLinkSelectsHomeAndKeepsTheActivityId() {
        val state = MainUiState(selectedTab = 2, visitedTabs = setOf(2)).openPocketActivity(392549955928069L)

        assertEquals(0, state.selectedTab)
        assertEquals(setOf(0, 2), state.visitedTabs)
        assertEquals(392549955928069L, state.pendingPocketActivityId)
    }
}
