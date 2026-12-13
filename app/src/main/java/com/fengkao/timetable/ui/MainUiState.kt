package com.fengkao.timetable.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseChange
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.time.LocalDate

data class MainUiState(
    val bootstrapped: Boolean = false,
    val loggedIn: Boolean = false,
    val selectedTab: Int = 0,
    /** 重选当前 Tab 或打开首页通知时，仅重置目标页面。 */
    val tabResetVersions: Map<Int, Int> = emptyMap(),
    /** 已经打开过的首页 Tab；保活已访问页面，同时避免冷启动初始化全部服务。 */
    val visitedTabs: Set<Int> = setOf(0),
    val settings: AppSettings = AppSettings(),
    /** 当前展示的学期 */
    val term: TermSpec? = null,
    /** 当前展示的周次 */
    val week: Int = 1,
    val manualTermSelection: Boolean = false,
    /** 当前学期的课表缓存 */
    val schedule: CachedSchedule? = null,
    val syncing: Boolean = false,
    val backgroundSyncing: Boolean = false,
    val backgroundSyncError: String? = null,
    val courseChanges: List<CourseChange> = emptyList(),
    val courseChangesLoaded: Boolean = false,
    val syncMessage: String? = null,
    val syncError: String? = null,
    val loginBusy: Boolean = false,
    val loginError: String? = null,
    /** 登录后的首次课表获取：进行中（获取完才进入主界面） */
    val firstFetchActive: Boolean = false,
    /** 首次获取失败（停留进度页，可重试/跳过） */
    val firstFetchFailed: Boolean = false,
    /** 获取过程日志（进度页展示） */
    val fetchLogs: List<String> = emptyList(),
    /** 来自桌面 Widget 深链的课程 stableKey，打开详情后即消费置空 */
    val widgetCourseKey: String? = null,
    /** 点击学习通通知 → 首页自动打开通知中心抽屉 */
    val openNoticesRequested: Boolean = false,
    /** 点击笔记提醒 → 打开对应课程详情（值为课程名） */
    val noteCourseRequested: String? = null,
    /** PU 口袋分享链接里的活动编号。活动页打开后清空。 */
    val pendingPocketActivityId: Long? = null,
    val welcomeSaving: Boolean = false,
    val welcomeError: String? = null,
) {
    val syncFailure: String? get() = syncError ?: backgroundSyncError

    internal fun selectTab(index: Int): MainUiState {
        val tab = index.coerceIn(0, 3)
        return if (tab == selectedTab) resetTab(tab)
        else copy(selectedTab = tab, visitedTabs = visitedTabs + tab)
    }

    internal fun resetTab(tab: Int): MainUiState =
        copy(tabResetVersions = tabResetVersions + (tab to ((tabResetVersions[tab] ?: 0) + 1)))

    /** 分享链接把首页切到 PU 口袋，并记下要打开的活动。 */
    internal fun openPocketActivity(id: Long): MainUiState = copy(
        selectedTab = 0,
        visitedTabs = visitedTabs + 0,
        pendingPocketActivityId = id,
    )
}

internal fun MainUiState.showSchedule(
    incoming: CachedSchedule,
    preferences: AppSettings,
    today: LocalDate,
    message: String? = null,
    manualSelection: Boolean = manualTermSelection,
): MainUiState {
    val target = TermSpec(incoming.xnm, incoming.term)
    val shownWeek = if (term == target && schedule != null) week
        else TermCalculator.weekOf(preferences.termStartFor(target), today)
    return copy(
        loggedIn = true,
        settings = preferences,
        term = target,
        manualTermSelection = manualSelection,
        week = TermCalculator.clampWeek(shownWeek, preferences.termWeeks),
        schedule = incoming,
        syncMessage = message,
        syncError = null,
    )
}

internal fun MainUiState.observeSchedule(
    preferences: AppSettings,
    incoming: CachedSchedule?,
    today: LocalDate,
): MainUiState {
    val calendarChanged = term != null && (settings.termWeeks != preferences.termWeeks ||
        settings.termStartFor(term) != preferences.termStartFor(term))
    val current = copy(
        settings = preferences,
        week = if (calendarChanged) {
            TermCalculator.clampWeek(TermCalculator.weekOf(preferences.termStartFor(term), today), preferences.termWeeks)
        } else week,
    )
    if (incoming == null || syncing || loginBusy) return current
    val candidate = TermSpec(incoming.xnm, incoming.term)
    val advance = !manualTermSelection && (term == null || candidate.rank > term.rank)
    if (candidate != term && !advance) return current
    if (candidate == term && schedule != null && schedule.fetchedAt >= incoming.fetchedAt) return current
    return current.showSchedule(incoming, preferences, today)
}

private fun MainUiState.pageState(observeWeek: Boolean): MainUiState = copy(
    selectedTab = 0,
    visitedTabs = emptySet(),
    tabResetVersions = emptyMap(),
    week = if (observeWeek) week else 1,
)

@Composable
fun MainViewModel.collectMainPageState(observeWeek: Boolean = true): MainUiState {
    val flow = remember(this, observeWeek) {
        state.map { it.pageState(observeWeek) }.distinctUntilChanged()
    }
    val initial = remember(this, observeWeek) { state.value.pageState(observeWeek) }
    return flow.collectAsStateWithLifecycle(initialValue = initial).value
}
