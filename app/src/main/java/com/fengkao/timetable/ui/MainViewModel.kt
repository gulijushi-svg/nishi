package com.fengkao.timetable.ui

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.SyncScheduler
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.data.model.StudentInfo
import com.fengkao.timetable.data.model.CourseChange
import com.fengkao.timetable.data.xuexitong.XuexitongTimetable
import com.fengkao.timetable.data.xuexitong.compressWeeks
import com.fengkao.timetable.widget.WidgetUpdater
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.LocalDate

data class MainUiState(
    val bootstrapped: Boolean = false,
    val loggedIn: Boolean = false,
    val hasAcademicSession: Boolean = false,
    val selectedTab: Int = 0,
    /** 每个 Tab 独立的重置版本号，仅在再次点击当前 Tab 时递增对应那一个。 */
    val tabResetVersions: Map<Int, Int> = emptyMap(),
    /** 已经打开过的首页 Tab；保活已访问页面，同时避免冷启动初始化全部服务。 */
    val visitedTabs: Set<Int> = setOf(0),
    val settings: AppSettings = AppSettings(),
    /** 当前展示的学期 */
    val term: TermSpec? = null,
    /** 当前展示的周次 */
    val week: Int = 1,
    /** 当前学期的课表缓存 */
    val schedule: CachedSchedule? = null,
    val syncing: Boolean = false,
    val backgroundSyncing: Boolean = false,
    val backgroundSyncError: String? = null,
    val courseChanges: List<CourseChange> = emptyList(),
    val courseChangesLoaded: Boolean = false,
    /** 课程笔记（作业 / 笔记 / 考点），全量常驻：一门课几十条，没必要按需查盘 */
    val courseNotes: List<com.fengkao.timetable.data.model.CourseNote> = emptyList(),
    val courseNotesLoaded: Boolean = false,
    val syncMessage: String? = null,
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
    val welcomeSaving: Boolean = false,
    val welcomeError: String? = null,
    /** 正在检查更新 */
    val updateChecking: Boolean = false,
    /** 查到新版本且用户没选「不再提示」时才非空：驱动首页弹窗 */
    val updateAvailable: com.fengkao.timetable.data.update.UpdateInfo? = null,
    /** 手动检查更新的一次性提示（已是最新 / 检查失败），显示在关于页 */
    val updateHint: String? = null,
    /** 一次性提示是否为错误色 */
    val updateHintError: Boolean = false,
)

internal fun computeNextTabState(
    currentTab: Int,
    visitedTabs: Set<Int>,
    resetVersions: Map<Int, Int>,
    targetIndex: Int,
    resetIfReselected: Boolean = true,
): Triple<Int, Set<Int>, Map<Int, Int>> {
    val tab = targetIndex.coerceIn(0, 3)
    val nextReset = if (resetIfReselected && tab == currentTab) {
        resetVersions + (tab to ((resetVersions[tab] ?: 0) + 1))
    } else {
        resetVersions
    }
    return Triple(tab, visitedTabs + tab, nextReset)
}

/** 首页保活期间，Tab 切换不应让已经保留的页面再整体重组一次。 */
@Composable
fun MainViewModel.collectMainPageState(): MainUiState {
    val flow = remember(this) {
        state.map { it.copy(selectedTab = 0, visitedTabs = emptySet(), tabResetVersions = emptyMap()) }
            .distinctUntilChanged()
    }
    val initial = remember(this) {
        state.value.copy(selectedTab = 0, visitedTabs = emptySet(), tabResetVersions = emptyMap())
    }
    return flow.collectAsStateWithLifecycle(initialValue = initial).value
}

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val container get() = (getApplication() as TimetableApp).container

    private val _state = MutableStateFlow(MainUiState())
    val state: StateFlow<MainUiState> = _state.asStateFlow()

    private val today: LocalDate = TermCalculator.today()
    private var manualTermSelection = false
    private var pendingFirstFetchLogin: Triple<String, String, Boolean>? = null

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
            val fresh = if (settings.lastSyncAt > 0 && settings.lastSyncAt != previous.lastSyncAt && settings.account == previous.account) {
                withContext(Dispatchers.IO) { container.cache.load() }
            } else null
            _state.update {
                val selectedTerm = it.term
                val freshTerm = fresh?.let { schedule -> TermSpec(schedule.xnm, schedule.term) }
                val adopt = freshTerm != null && (selectedTerm == freshTerm ||
                    (!manualTermSelection && (selectedTerm == null || freshTerm.rank > selectedTerm.rank)))
                val shownTerm = if (adopt) freshTerm else selectedTerm
                it.copy(settings = settings, term = shownTerm,
                    week = freshTerm?.takeIf { adopt }?.let { term ->
                        TermCalculator.weekOf(termStartOf(settings, term), today).coerceIn(1, settings.termWeeks)
                    } ?: it.week,
                    schedule = if (adopt) fresh else it.schedule,
                    syncMessage = if (adopt) null else it.syncMessage)
            }
        }
    }

    fun loadCourseChanges() = viewModelScope.launch {
        val changes = withContext(Dispatchers.IO) { container.changes.load() }
        _state.update { it.copy(courseChanges = changes, courseChangesLoaded = true) }
    }

    fun loadCourseNotes() = viewModelScope.launch {
        val notes = withContext(Dispatchers.IO) { container.notes.all() }
        _state.update { it.copy(courseNotes = notes, courseNotesLoaded = true) }
    }

    /** 新增或覆盖一条课程笔记。 */
    fun saveCourseNote(note: com.fengkao.timetable.data.model.CourseNote) = viewModelScope.launch {
        withContext(Dispatchers.IO) {
            container.notes.upsert(note)
            // 提醒落库后立刻重排闹钟，否则设了提醒也不会响
            com.fengkao.timetable.notify.NoteReminders.reschedule(getApplication())
        }
        loadCourseNotes()
    }

    fun deleteCourseNote(id: String) = viewModelScope.launch {
        withContext(Dispatchers.IO) {
            container.notes.delete(id)
            com.fengkao.timetable.notify.NoteReminders.reschedule(getApplication())
        }
        loadCourseNotes()
    }

    fun setCourseNoteDone(id: String, done: Boolean) = viewModelScope.launch {
        withContext(Dispatchers.IO) {
            container.notes.setDone(id, done)
            // 已完成的提醒要撤掉，未完成的要重新排队
            com.fengkao.timetable.notify.NoteReminders.reschedule(getApplication())
        }
        loadCourseNotes()
    }

    /** 把相册选中的图片复制进私有目录，返回落盘后的绝对路径。 */
    suspend fun importNoteImage(bytes: ByteArray): String? =
        withContext(Dispatchers.IO) { container.notes.addImageBytes(bytes) }

    private fun bootstrap() = viewModelScope.launch {
        container.settings.migrateTermWeeksDefault18()
        container.settings.migratePeriodTimesDefault13()
        var s = container.settings.first()
        val cached = withContext(Dispatchers.IO) { container.cache.load() }
        if (!s.welcomeInitialized) {
            container.settings.initializeWelcome(s.account.isNotBlank() || cached != null)
            s = container.settings.first()
        }
        val calendarTerm = TermCalculator.autoTerm(today)
        val currentCache = cached?.takeIf { it.xnm == calendarTerm.xnm && it.term == calendarTerm.term }
            ?: withContext(Dispatchers.IO) { container.cache.load(calendarTerm) }
        // Keep showing the last good semester until the new one has actual courses.
        val schedule = listOfNotNull(currentCache?.takeIf { it.courses.isNotEmpty() }, cached)
            .maxWithOrNull(compareBy { schedule: CachedSchedule -> TermSpec(schedule.xnm, schedule.term).rank })
        val term = schedule?.let { TermSpec(it.xnm, it.term) } ?: calendarTerm
        val hasCookie = !container.academicSession.cookieHeader().isNullOrBlank()
        _state.update {
            it.copy(
                bootstrapped = true,
                loggedIn = s.account.isNotBlank() || !schedule?.courses.isNullOrEmpty(),
                hasAcademicSession = hasCookie,
                settings = s,
                term = term,
                week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
                schedule = schedule,
            )
        }
        if (s.account.isNotBlank() && s.autoSync && hasCookie) {
            // 自动同步只交给 30 分钟周期的后台任务，不在每次进入前台时同步。
            SyncScheduler.ensure(getApplication())
        } else {
            SyncScheduler.cancel(getApplication())
        }
        refreshWidgets()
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

    suspend fun loadRememberedPassword(): String =
        container.settings.rememberedPassword().orEmpty()

    fun login(account: String, password: String, baseUrl: String, remember: Boolean) {
        if (_state.value.loginBusy || _state.value.firstFetchActive || _state.value.syncing) return
        if (account.isBlank() || password.isBlank()) {
            _state.update { it.copy(loginError = "请输入学号和密码") }
            return
        }
        pendingFirstFetchLogin = Triple(account.trim(), password, remember)
        _state.update {
            it.copy(
                loginBusy = true, loginError = null,
                firstFetchActive = true, firstFetchFailed = false, fetchLogs = emptyList(),
            )
        }
        viewModelScope.launch {
            logTo("连接教务系统，登录账号…")
            when (val outcome = container.gradeRepository.loginAndFetch(account.trim(), password, includeSchedule = true)) {
                is GradeRepository.Outcome.Success -> {
                    val schedule = outcome.schedule
                    if (schedule == null) {
                        logTo("获取失败：没有读取到课表")
                        _state.update { it.copy(loginBusy = false, firstFetchActive = false, firstFetchFailed = true) }
                        return@launch
                    }
                    pendingFirstFetchLogin = null
                    withContext(Dispatchers.IO) {
                        container.cache.save(schedule)
                        outcome.snapshot?.let { container.grades.save(it) }
                    }
                    container.settings.saveCredentials(account.trim(), password.takeIf { remember }, baseUrl, remember)
                    container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                    container.settings.resetAcademicSyncFailures()
                    val s = container.settings.first()
                    val hasCookie = container.gradeRepository.hasSession() || !container.academicSession.cookieHeader().isNullOrBlank()
                    val term = TermSpec(schedule.xnm, schedule.term)
                    _state.update {
                        it.copy(
                            loggedIn = true,
                            hasAcademicSession = hasCookie,
                            loginBusy = false,
                            settings = s,
                            term = term,
                            week = TermCalculator.weekOf(termStartOf(s, term), today),
                            schedule = schedule,
                            firstFetchActive = false,
                            firstFetchFailed = false,
                            fetchLogs = emptyList(),
                            syncMessage = if (outcome.snapshot == null) "课表已导入，成绩暂未公布" else "课表和成绩已导入",
                        )
                    }
                    if (s.autoSync && hasCookie) {
                        SyncScheduler.ensure(getApplication())
                    } else {
                        SyncScheduler.cancel(getApplication())
                    }
                    refreshWidgets()
                }
                is GradeRepository.Outcome.Failure -> {
                    logTo("获取失败：${outcome.message}")
                    _state.update {
                        it.copy(
                            loginBusy = false,
                            firstFetchActive = false,
                            firstFetchFailed = true,
                            loginError = outcome.message,
                        )
                    }
                }
            }
        }
    }

    /** 首次获取失败后重试：仅重放本次手动登录尝试，或使用已有会话重试。 */
    fun retryFirstFetch() {
        if (_state.value.firstFetchActive) return
        val pending = pendingFirstFetchLogin
        if (pending != null) {
            login(pending.first, pending.second, _state.value.settings.baseUrl, pending.third)
        } else {
            refresh()
        }
    }

    /** 首次获取失败后跳过（使用本地缓存/空数据进入应用） */
    fun skipFirstFetch() {
        pendingFirstFetchLogin = null
        _state.update { it.copy(firstFetchActive = false, firstFetchFailed = false) }
    }

    /** 网页登录导入完成后，从已经写入的缓存重新装载状态。 */
    fun reloadAfterWebImport() = viewModelScope.launch {
        val settings = container.settings.first()
        val schedule = withContext(Dispatchers.IO) { container.cache.load() }
        val hasCookie = !container.academicSession.cookieHeader().isNullOrBlank()
        val term = schedule?.let { TermSpec(it.xnm, it.term) } ?: TermCalculator.autoTerm(today)
        _state.update {
            it.copy(
                loggedIn = settings.account.isNotBlank() || !schedule?.courses.isNullOrEmpty(),
                hasAcademicSession = hasCookie,
                settings = settings,
                term = term,
                week = TermCalculator.weekOf(termStartOf(settings, term), today)
                    .coerceIn(1, settings.termWeeks),
                schedule = schedule,
                firstFetchActive = false,
                firstFetchFailed = false,
                loginBusy = false,
                loginError = null,
                syncMessage = "课表已从教务网页导入",
            )
        }
        if (settings.autoSync && settings.account.isNotBlank() && hasCookie) {
            SyncScheduler.ensure(getApplication())
        } else {
            SyncScheduler.cancel(getApplication())
        }
        refreshWidgets()
    }

    private fun logTo(msg: String) =
        _state.update { s -> s.copy(fetchLogs = (s.fetchLogs + msg).takeLast(10)) }

    /**
     * 从已登录的学习通账户导入课表，作为默认课表来源。
     */
    fun importXuexitongSchedule() {
        if (getApplication<Application>().packageName.endsWith(".demo")) {
            _state.update { it.copy(loginError = "演示模式不连接真实学习通服务") }
            return
        }
        if (_state.value.syncing) return
        _state.update { it.copy(syncing = true, syncMessage = null, loginError = null) }
        viewModelScope.launch {
            try {
                val timetable = container.xuexitong.fetchTimetable()
                val term = xuexitongTerm(timetable)
                val now = System.currentTimeMillis()
                val cached = xuexitongSchedule(timetable, term, now)
                if (cached.courses.isEmpty()) throw java.io.IOException("学习通当前学期没有可导入的课程")
                container.cache.save(cached)
                if (timetable.firstWeekDate > 0) {
                    val firstDay = runCatching {
                        java.time.Instant.ofEpochMilli(timetable.firstWeekDate)
                            .atZone(java.time.ZoneId.systemDefault())
                            .toLocalDate()
                            .toEpochDay()
                    }.getOrNull()
                    if (firstDay != null) container.settings.setTermStartEpochDay(firstDay, term)
                }
                if (timetable.sectionTimes.isNotEmpty()) {
                    container.settings.setPeriodTimes(timetable.sectionTimes)
                }
                container.settings.setLastSync(term.xnm, term.term, now)
                val s = container.settings.first()
                _state.update {
                    it.copy(
                        syncing = false,
                        loggedIn = true,
                        settings = s,
                        term = term,
                        week = TermCalculator.weekOf(termStartOf(s, term), today),
                        schedule = cached,
                        firstFetchActive = false,
                        firstFetchFailed = false,
                        loginBusy = false,
                        loginError = null,
                        syncMessage = null,
                    )
                }
                refreshWidgets()
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        syncing = false,
                        loginBusy = false,
                        loginError = "学习通课表导入失败：${e.message ?: "请稍后重试"}",
                        syncMessage = "学习通课表导入失败：${e.message ?: "请稍后重试"}",
                    )
                }
            }
        }
    }

    private fun xuexitongTerm(timetable: XuexitongTimetable): TermSpec {
        val fallback = TermCalculator.autoTerm(today)
        val year = Regex("""(\d{4})""").find(timetable.schoolYear)?.value?.toIntOrNull()
            ?: fallback.xnm
        val semester = Regex("""\d+""").find(timetable.semester)?.value?.toIntOrNull()
            ?.takeIf { it in 1..3 }
            ?: 1
        return TermSpec(year, semester)
    }

    private fun xuexitongSchedule(
        timetable: XuexitongTimetable,
        term: TermSpec,
        now: Long,
    ): CachedSchedule {
        val courses = timetable.lessons.mapNotNull { lesson ->
            val weeks = lesson.weeks.filter { it > 0 }.sorted()
            if (lesson.name.isBlank() || lesson.dayOfWeek !in 1..7 ||
                lesson.beginNumber < 1 || weeks.isEmpty()
            ) return@mapNotNull null
            val end = (lesson.beginNumber + lesson.length - 1).coerceAtLeast(lesson.beginNumber)
            CourseBlock(
                name = lesson.name,
                place = lesson.location,
                teacher = lesson.teacher,
                campus = "",
                dayOfWeek = lesson.dayOfWeek,
                startPeriod = lesson.beginNumber,
                endPeriod = end,
                weeks = weeks,
                weeksText = compressWeeks(weeks),
                className = timetable.className,
            )
        }
        return CachedSchedule(
            xnm = term.xnm,
            term = term.term,
            fetchedAt = now,
            student = StudentInfo(
                name = timetable.userName,
                studentId = container.xuexitong.phone(),
                className = timetable.className,
            ),
            courses = courses,
        )
    }

    fun logout() {
        pendingFirstFetchLogin = null
        viewModelScope.launch {
            container.backgroundSyncError.value = null
            SyncScheduler.cancel(getApplication())
            container.settings.logout()
            container.gradeRepository.clearSession()
            container.academicSession.clear()
            container.cache.clear()
            container.grades.clear()
            container.electricityStore.clear()
            _state.update {
                MainUiState(
                    bootstrapped = true,
                    loggedIn = false,
                    hasAcademicSession = false,
                    settings = it.settings.copy(account = "", passwordEnc = ""),
                )
            }
            refreshWidgets()
        }
    }

    // ------------------------------------------------------------ 同步

    /** 刷新课表：仅使用已保存的加密会话 Cookie（或学习通），不读取保存密码。 */
    fun refresh() = sync(_state.value.term)

    fun selectTerm(term: TermSpec) {
        if (term == _state.value.term) return
        manualTermSelection = true
        viewModelScope.launch {
            val s = _state.value.settings
            val cached = withContext(Dispatchers.IO) { container.cache.load(term) }
            if (cached != null) {
                _state.update {
                    it.copy(
                        term = term,
                        week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
                        schedule = cached,
                        syncMessage = null,
                    )
                }
                refreshWidgets()
                return@launch
            }
            // Do not blank a working timetable while an uncached term is loading.
            sync(term)
        }
    }

    /** 同步指定学期或当前学期：优先使用已保存的教务 Cookie，其次回退学习通。 */
    fun sync(term: TermSpec? = null) {
        if (_state.value.syncing || _state.value.loginBusy) return
        val targetTerm = term ?: _state.value.term ?: TermCalculator.autoTerm(today)
        _state.update { it.copy(syncing = true, syncMessage = null) }
        viewModelScope.launch {
            val hasCookie = container.gradeRepository.hasSession() ||
                !container.academicSession.cookieHeader().isNullOrBlank()
            val canFallbackXuexitong = (term == null || targetTerm == TermCalculator.autoTerm(today)) &&
                container.xuexitong.hasSession()
            if (!hasCookie) {
                _state.update { it.copy(syncing = false, hasAcademicSession = false) }
                if (canFallbackXuexitong) {
                    importXuexitongSchedule()
                } else {
                    _state.update { it.copy(syncMessage = "教务会话未建立，请重新登录或使用学习通导入") }
                }
                return@launch
            }
            val includeGrades = targetTerm == TermCalculator.autoTerm(today)
            when (val outcome = container.gradeRepository.syncWithSession(targetTerm, includeGrades = includeGrades)) {
                is GradeRepository.Outcome.Success -> {
                    val schedule = outcome.schedule
                    if (schedule == null) {
                        _state.update { it.copy(syncing = false, syncMessage = "没有读取到该学期课表") }
                        return@launch
                    }
                    withContext(Dispatchers.IO) {
                        container.cache.save(schedule)
                        outcome.snapshot?.let { container.grades.save(it) }
                    }
                    container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                    container.settings.resetAcademicSyncFailures()
                    val s = container.settings.first()
                    val cookieStillValid = container.gradeRepository.hasSession() ||
                        !container.academicSession.cookieHeader().isNullOrBlank()
                    _state.update {
                        it.copy(
                            syncing = false,
                            loggedIn = true,
                            hasAcademicSession = cookieStillValid,
                            settings = s,
                            term = targetTerm,
                            week = TermCalculator.weekOf(termStartOf(s, targetTerm), today).coerceIn(1, s.termWeeks),
                            schedule = schedule,
                            syncMessage = null,
                        )
                    }
                    refreshWidgets()
                }
                is GradeRepository.Outcome.Failure -> {
                    val cookieStillValid = container.gradeRepository.hasSession() ||
                        !container.academicSession.cookieHeader().isNullOrBlank()
                    _state.update { it.copy(syncing = false, hasAcademicSession = cookieStillValid) }
                    if (canFallbackXuexitong) {
                        importXuexitongSchedule()
                    } else {
                        _state.update { it.copy(syncMessage = outcome.message) }
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------ UI 状态操作

    fun setTab(index: Int, resetIfReselected: Boolean = true) = _state.update {
        val (nextTab, nextVisited, nextReset) = computeNextTabState(
            currentTab = it.selectedTab,
            visitedTabs = it.visitedTabs,
            resetVersions = it.tabResetVersions,
            targetIndex = index,
            resetIfReselected = resetIfReselected,
        )
        it.copy(
            selectedTab = nextTab,
            visitedTabs = nextVisited,
            tabResetVersions = nextReset,
        )
    }

    /** 桌面 Widget 点击课程 → 打开详情 */
    fun openCourseFromWidget(key: String) =
        _state.update { it.copy(widgetCourseKey = key, selectedTab = 1, visitedTabs = it.visitedTabs + 1) }

    fun consumeWidgetCourseKey() =
        _state.update { it.copy(widgetCourseKey = null) }

    /** 系统通知点击 → 首页打开学习通通知中心 */
    fun requestOpenNotices() = _state.update {
        val nextReset = it.tabResetVersions + (0 to ((it.tabResetVersions[0] ?: 0) + 1))
        it.copy(
            selectedTab = 0,
            visitedTabs = it.visitedTabs + 0,
            tabResetVersions = nextReset,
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

    fun selectWeek(week: Int) =
        _state.update { it.copy(week = week.coerceIn(1, it.settings.termWeeks), syncMessage = null) }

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
            val hasCookie = !container.academicSession.cookieHeader().isNullOrBlank()
            if (value && s.account.isNotBlank() && hasCookie) {
                SyncScheduler.ensure(getApplication())
            } else {
                SyncScheduler.cancel(getApplication())
            }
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

    // ---------------- 检查更新 ----------------

    /**
     * 检查 GitHub 上是否有更新的 Release。
     *
     * @param manual 手动点「检查更新」：结果要回显（已是最新 / 失败）；
     * 自动检查只在后台默默失败（断网、被墙、GitHub 抽风时弹错误框只会吓人）。
     */
    fun checkUpdate(manual: Boolean = false) {
        if (_state.value.updateChecking) return
        _state.update { it.copy(updateChecking = true, updateHint = if (manual) null else it.updateHint) }
        viewModelScope.launch {
            val current = com.fengkao.timetable.BuildConfig.VERSION_NAME
            val checker = com.fengkao.timetable.data.update.UpdateChecker(currentVersion = current)
            val result = checker.check()
            val settings = container.settings.first()
            runCatching { container.settings.setLastUpdateCheckAt(System.currentTimeMillis()) }
            val found = result.getOrNull()
            _state.update { st ->
                when {
                    found == null -> st.copy(
                        updateChecking = false,
                        updateHint = if (manual) "检查更新失败，请检查网络后重试" else null,
                        updateHintError = manual,
                    )
                    !found.newer -> st.copy(
                        updateChecking = false,
                        updateHint = if (manual) "已是最新版本 ${current}" else null,
                        updateHintError = false,
                        updateAvailable = null,
                    )
                    // 用户点过「不再提示这个版本」：安静跳过，不打扰
                    found.version == settings.skippedUpdateVersion -> st.copy(
                        updateChecking = false,
                        updateHint = if (manual) "发现新版本 ${found.version}（已设为不再提示）" else null,
                        updateHintError = false,
                        updateAvailable = null,
                    )
                    else -> st.copy(updateChecking = false, updateHint = null, updateAvailable = found)
                }
            }
        }
    }

    /** 关掉更新弹窗（「以后再说」），不记住任何东西，下次仍会提示 */
    fun dismissUpdatePrompt() = _state.update { it.copy(updateAvailable = null) }

    /** 用户选择「这个版本不再提示」 */
    fun skipUpdateVersion(version: String) {
        _state.update { it.copy(updateAvailable = null) }
        viewModelScope.launch { runCatching { container.settings.skipUpdateVersion(version) } }
    }

    /** 冷启动自动检查：距上次检查超过 12 小时才查，避免每次杀进程回来都打 GitHub */
    fun autoCheckUpdate() {
        viewModelScope.launch {
            val s = container.settings.first()
            val now = System.currentTimeMillis()
            if (now - s.lastUpdateCheckAt < 12 * 60 * 60 * 1000L) return@launch
            checkUpdate(manual = false)
        }
    }
}
