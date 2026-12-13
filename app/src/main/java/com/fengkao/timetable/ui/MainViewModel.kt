package com.fengkao.timetable.ui

import android.app.Application
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.SyncScheduler
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.widget.WidgetUpdater
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.LocalDate

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val container get() = (getApplication() as TimetableApp).container

    private val _state = MutableStateFlow(MainUiState())
    val state: StateFlow<MainUiState> = _state.asStateFlow()

    private val today: LocalDate get() = TermCalculator.today()
    private var scheduleJob: Job? = null

    init {
        bootstrap()
        observeStoredSettings()
        viewModelScope.launch {
            container.backgroundSyncError.collect { error ->
                _state.update { it.copy(backgroundSyncError = error) }
            }
        }
        viewModelScope.launch {
            WorkManager.getInstance(app).getWorkInfosForUniqueWorkFlow(SyncScheduler.WORK_NAME).collect { work ->
                _state.update { it.copy(backgroundSyncing = work.any { item -> item.state == WorkInfo.State.RUNNING } && it.settings.autoSync && it.loggedIn) }
            }
        }
    }

    /** 观察原有设置与后台同步结果，不创建新的同步任务。 */
    private fun observeStoredSettings() = viewModelScope.launch {
        state.filter { it.bootstrapped }.first()
        container.settings.flow.collect { settings ->
            com.fengkao.timetable.ui.theme.ThemePreference.mode =
                com.fengkao.timetable.ui.theme.ThemeMode.of(settings.themeMode)
            val previous = _state.value.settings
            val fresh = if (settings.lastSyncAt > 0 && settings.lastSyncAt != previous.lastSyncAt &&
                settings.account == previous.account
            ) container.schedules.cached() else null
            _state.update { it.observeSchedule(settings, fresh, today) }
        }
    }

    fun loadCourseChanges() = viewModelScope.launch {
        val changes = withContext(Dispatchers.IO) { container.changes.load() }
        _state.update { it.copy(courseChanges = changes, courseChangesLoaded = true) }
    }

    private fun bootstrap() = viewModelScope.launch {
        container.settings.migrateTermWeeksDefault18()
        container.settings.migratePeriodTimesDefault13()
        var s = container.settings.first()
        val schedule = container.schedules.cached()
        if (!s.welcomeInitialized) {
            container.settings.initializeWelcome(s.account.isNotBlank() || schedule != null)
            s = container.settings.first()
        }
        val calendarTerm = TermCalculator.autoTerm(today)
        val term = schedule?.let { TermSpec(it.xnm, it.term) } ?: calendarTerm
        _state.update {
            it.copy(
                bootstrapped = true,
                loggedIn = s.account.isNotBlank() || !schedule?.courses.isNullOrEmpty(),
                settings = s,
                term = term,
                week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
                schedule = schedule,
            )
        }
        updateSyncWork(s)
        refreshWidgets()
    }

    private fun updateSyncWork(settings: AppSettings) {
        if (settings.autoSync && settings.account.isNotBlank() && settings.passwordEnc.isNotBlank()) {
            SyncScheduler.ensure(getApplication())
        } else {
            SyncScheduler.cancel(getApplication())
        }
    }

    /** 课表/设置变化后同步桌面 Widget 显示 */
    private fun refreshWidgets() = WidgetUpdater.requestUpdateAll(getApplication())

    fun setWelcomeStep(step: Int) = viewModelScope.launch {
        try {
            container.settings.setWelcomeStep(step)
            _state.update { it.copy(welcomeError = null) }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (_: Exception) { _state.update { it.copy(welcomeError = "引导进度保存失败，请重试") } }
    }

    fun finishWelcome() {
        if (_state.value.welcomeSaving) return
        _state.update { it.copy(welcomeSaving = true, welcomeError = null) }
        viewModelScope.launch {
            try {
                container.settings.completeWelcome()
                val settings = container.settings.first()
                _state.update { it.copy(settings = settings, selectedTab = 0) }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (_: Exception) { _state.update { it.copy(welcomeError = "设置完成状态保存失败，请重试") } }
            finally { _state.update { it.copy(welcomeSaving = false) } }
        }
    }

    fun reopenWelcome() = viewModelScope.launch {
        container.settings.restartWelcome()
        val settings = container.settings.first()
        _state.update { it.copy(settings = settings, welcomeError = null) }
    }

    fun termStartOf(s: AppSettings, term: TermSpec): LocalDate =
        s.termStartFor(term)

    // ------------------------------------------------------------ 登录/登出

    fun login(account: String, password: String, baseUrl: String, remember: Boolean) {
        if (_state.value.loginBusy || _state.value.firstFetchActive || _state.value.syncing) return
        if (account.isBlank() || password.isBlank()) {
            _state.update { it.copy(loginError = "请输入学号和密码") }
            return
        }
        _state.update {
            it.copy(
                loginBusy = true, loginError = null,
                firstFetchActive = true, firstFetchFailed = false, fetchLogs = emptyList(),
            )
        }
        scheduleJob = viewModelScope.launch {
            _state.update { it.copy(fetchLogs = listOf("连接教务系统，登录账号…")) }
            try {
                val imported = container.schedules.signIn(account.trim(), password, baseUrl, remember)
                val preferences = container.settings.first()
                val message = when {
                    remember && preferences.passwordEnc.isBlank() -> "课表已导入，但密码未能安全保存，自动同步不可用"
                    !imported.hasGrades -> "课表已导入，成绩暂未公布"
                    else -> "课表和成绩已导入"
                }
                _state.update {
                    it.showSchedule(imported.schedule, preferences, today, message, manualSelection = false).copy(
                        loginBusy = false, firstFetchActive = false, firstFetchFailed = false, fetchLogs = emptyList(),
                    )
                }
                updateSyncWork(preferences)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                val error = failure.message ?: "无法读取课表"
                _state.update {
                    it.copy(
                        loginBusy = false, firstFetchActive = false, firstFetchFailed = true, loginError = error,
                        fetchLogs = it.fetchLogs + "获取失败：$error",
                    )
                }
            }
        }
    }

    fun retryFirstFetch() {
        if (!_state.value.firstFetchActive) refresh()
    }

    fun skipFirstFetch() = _state.update { it.copy(firstFetchActive = false, firstFetchFailed = false) }

    fun reloadAfterWebImport(term: TermSpec) {
        SyncScheduler.cancel(getApplication())
        launchRefresh("课表已从教务网页导入", manualSelection = term != TermCalculator.autoTerm()) {
            container.schedules.cached(term) ?: throw java.io.IOException("无法读取已导入的课表")
        }
    }

    fun importXuexitongSchedule() {
        if (_state.value.syncing || _state.value.loginBusy) return
        launchRefresh(manualSelection = false) { container.schedules.importXuexitong() }
    }

    fun logout() {
        scheduleJob?.cancel()
        SyncScheduler.cancel(getApplication())
        viewModelScope.launch {
            container.backgroundSyncError.value = null
            container.schedules.clear()
            container.academicSession.clear()
            withContext(Dispatchers.IO) { container.electricityStore.clear() }
            val settings = container.settings.first()
            _state.value = MainUiState(bootstrapped = true, settings = settings)
            refreshWidgets()
        }
    }

    fun refresh() {
        val state = _state.value
        if (state.syncing || state.loginBusy) return
        val requested = state.term.takeIf { state.manualTermSelection }
        launchRefresh { container.schedules.refresh(requested) }
    }

    fun selectTerm(term: TermSpec) {
        val state = _state.value
        if (state.loginBusy || (state.term == term && !state.syncing)) return
        launchRefresh(manualSelection = true) {
            val cached = container.schedules.cached(term)
            if (cached != null) {
                _state.update { it.showSchedule(cached, it.settings, today, manualSelection = true) }
                if (_state.value.settings.passwordEnc.isBlank()) return@launchRefresh cached
            }
            container.schedules.refresh(term)
        }
    }

    private fun launchRefresh(
        message: String? = null,
        manualSelection: Boolean = state.value.manualTermSelection,
        load: suspend () -> CachedSchedule,
    ) {
        scheduleJob?.cancel()
        _state.update { it.copy(syncing = true, syncMessage = null, syncError = null, loginError = null) }
        scheduleJob = viewModelScope.launch {
            try {
                val schedule = load()
                val preferences = container.settings.first()
                _state.update {
                    it.showSchedule(schedule, preferences, today, message, manualSelection).copy(
                        syncing = false, firstFetchActive = false, firstFetchFailed = false, loginBusy = false,
                    )
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                val error = failure.message ?: "课表同步失败，请稍后重试"
                _state.update {
                    it.copy(syncing = false, loginError = if (it.firstFetchFailed) error else null, syncError = error)
                }
            }
        }
    }

    // ------------------------------------------------------------ UI 状态操作

    fun setTab(index: Int) = _state.update { it.selectTab(index) }

    /** 桌面 Widget 点击课程 → 打开详情 */
    fun openCourseFromWidget(key: String) =
        _state.update { it.copy(widgetCourseKey = key, selectedTab = 1, visitedTabs = it.visitedTabs + 1) }

    fun consumeWidgetCourseKey() =
        _state.update { it.copy(widgetCourseKey = null) }

    /** 系统通知点击 → 首页打开学习通通知中心 */
    fun requestOpenNotices() = _state.update {
        it.resetTab(0).copy(
            selectedTab = 0,
            visitedTabs = it.visitedTabs + 0,
            openNoticesRequested = true,
        )
    }

    fun consumeOpenNotices() = _state.update { it.copy(openNoticesRequested = false) }

    /** 笔记提醒通知点击 → 首页打开该课程详情 */
    fun openNotesForCourse(course: String) =
        _state.update {
            it.copy(selectedTab = 1, visitedTabs = it.visitedTabs + 1, noteCourseRequested = course)
        }

    fun consumeNoteCourseRequest() =
        _state.update { it.copy(noteCourseRequested = null) }

    fun openPocketActivity(id: Long) = _state.update { it.openPocketActivity(id) }

    fun consumePocketActivity() = _state.update { it.copy(pendingPocketActivityId = null) }

    fun selectWeek(week: Int) =
        _state.update { it.copy(week = TermCalculator.clampWeek(week, it.settings.termWeeks), syncMessage = null, syncError = null) }

    fun changeWeek(delta: Int) = selectWeek(_state.value.week + delta)

    fun jumpToday() {
        val s = _state.value.settings
        val term = _state.value.term ?: return
        _state.update {
            it.copy(week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks))
        }
    }

    fun setAutoSync(value: Boolean) {
        viewModelScope.launch {
            container.settings.setAutoSync(value)
            val s = container.settings.first()
            updateSyncWork(s)
            reloadSettings()
        }
    }

    fun setPredictiveBack(value: Boolean) = viewModelScope.launch {
        container.settings.setPredictiveBack(value)
    }

    fun setThemeMode(mode: com.fengkao.timetable.ui.theme.ThemeMode) {
        // 先落内存偏好，界面立即切换；随后写入设置供冷启动读取。
        com.fengkao.timetable.ui.theme.ThemePreference.mode = mode
        viewModelScope.launch { container.settings.setThemeMode(mode.stored) }
    }

    fun setBaseUrl(value: String) {
        viewModelScope.launch {
            container.settings.setBaseUrl(value.trim())
            reloadSettings()
        }
    }

    fun setTermStartEpochDay(value: Long) {
        viewModelScope.launch {
            val term = _state.value.term ?: TermCalculator.autoTerm()
            container.settings.setTermStartEpochDay(value, term)
            reloadSettings()
            jumpToday()
        }
    }

    fun setPeriodTimes(list: List<PeriodTime>) {
        viewModelScope.launch {
            container.settings.setPeriodTimes(list)
            reloadSettings()
        }
    }

    /** 学期周数（4..30），调整后回到“当前周” */
    fun setTermWeeks(weeks: Int) {
        viewModelScope.launch {
            container.settings.setTermWeeks(weeks)
            reloadSettings()
            jumpToday()
        }
    }

    /** 是否在课表中显示周六周日 */
    fun setShowWeekend(value: Boolean) {
        viewModelScope.launch {
            container.settings.setShowWeekend(value)
            reloadSettings()
        }
    }

    /** 隐藏/恢复一门课（仅本地显示，不影响同步） */
    fun toggleCourseHidden(key: String) {
        viewModelScope.launch {
            val s = container.settings.first()
            val next = if (key in s.hiddenCourses) s.hiddenCourses - key else s.hiddenCourses + key
            container.settings.setHiddenCourses(next)
            reloadSettings()
        }
    }

    /** 统计页：设置课程标签（类型/学分/硬核） */
    fun setCourseMeta(fullName: String, meta: com.fengkao.timetable.data.model.CourseMeta) = viewModelScope.launch {
        container.settings.setCourseMeta(fullName, meta)
        reloadSettings()
    }

    /** 统计页：设置总学费（元） */
    fun setTuitionFee(fee: Int) = viewModelScope.launch {
        container.settings.setTuitionFee(fee)
        reloadSettings()
    }

    /** 添加用户手动课程（本地存储，与教务课表合并显示） */
    fun addCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = viewModelScope.launch {
        container.settings.addCustomCourse(c)
        reloadSettings()
    }

    /** 删除用户手动课程 */
    fun removeCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = viewModelScope.launch {
        container.settings.removeCustomCourse(c)
        reloadSettings()
    }

    /** 恢复全部被隐藏的课程 */
    fun restoreAllCourses() {
        viewModelScope.launch {
            container.settings.setHiddenCourses(emptySet())
            reloadSettings()
        }
    }

    /** 统计页「空闲时间块分析」：添加每周重复的事务占用 */
    fun addBusyBlock(title: String, dayOfWeek: Int, startMin: Int, endMin: Int) {
        if (title.isBlank() || endMin <= startMin) return
        viewModelScope.launch {
            val s = container.settings.first()
            val nextId = (s.busyBlocks.maxOfOrNull { it.id } ?: 0L) + 1
            val block = com.fengkao.timetable.data.model.BusyBlock(
                id = nextId,
                title = title.trim(),
                dayOfWeek = dayOfWeek.coerceIn(1, 7),
                startMin = startMin.coerceIn(0, 24 * 60),
                endMin = endMin.coerceIn(0, 24 * 60),
            )
            container.settings.setBusyBlocks(s.busyBlocks + block)
            reloadSettings()
        }
    }

    /** 统计页「空闲时间块分析」：删除事务占用 */
    fun removeBusyBlock(id: Long) {
        viewModelScope.launch {
            val s = container.settings.first()
            container.settings.setBusyBlocks(s.busyBlocks.filterNot { it.id == id })
            reloadSettings()
        }
    }

    private suspend fun reloadSettings() {
        val s = container.settings.first()
        _state.update { it.copy(settings = s) }
        refreshWidgets()
    }
}
