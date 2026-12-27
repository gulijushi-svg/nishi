package com.fengkao.timetable.ui

import com.fengkao.timetable.data.model.CourseNote
import com.fengkao.timetable.academicTasks

import com.fengkao.timetable.launchAcademic

import com.fengkao.timetable.data.model.resolveCourseKeys

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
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
import com.fengkao.timetable.data.local.AvatarCropMath
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.local.ThemePaletteId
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
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDate

internal const val LOGOUT_EFFECTS = "将删除本机的教务与学习通登录信息、课表、成绩、课程异动、笔记和配图、自建课程、个人课表设置、电费学号与关注房间，并停止相关提醒。喝水、洗衣、快递和 PU 账户保留。"

data class MainUiState(
    val bootstrapped: Boolean = false,
    val signingOut: Boolean = false,
    val signedOut: Boolean = false,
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
    /** PU 口袋分享链接里的活动编号。活动页打开后清空。 */
    val pendingPocketActivityId: Long? = null,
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
) {
    internal fun selectTab(index: Int): MainUiState {
        val tab = index.coerceIn(0, 3)
        return if (tab == selectedTab) resetTab(tab)
        else copy(selectedTab = tab, visitedTabs = visitedTabs + tab)
    }

    internal fun resetTab(tab: Int): MainUiState =
        copy(tabResetVersions = tabResetVersions + (tab to ((tabResetVersions[tab] ?: 0) + 1)))

    /** 跳过失败的导入时，一并消费这次尝试的错误和日志，避免下个登录表单再次显示。 */
    internal fun afterSkippingFirstFetch(): MainUiState {
        if (!firstFetchFailed || firstFetchActive || loginBusy || syncing) return this
        return copy(
            firstFetchFailed = false,
            loginError = null,
            fetchLogs = emptyList(),
            // 学习通导入失败时，同一个错误也会在同步消息中出现。
            syncMessage = syncMessage?.takeUnless { it == loginError },
        )
    }

    /** 分享链接把首页切到 PU 口袋，并记下要打开的活动。 */
    internal fun openPocketActivity(id: Long): MainUiState = copy(
        selectedTab = 0,
        visitedTabs = visitedTabs + 0,
        pendingPocketActivityId = id,
    )
}

/**
 * 首页保活期间，Tab 切换不应让已经保留的页面再整体重组一次。
 * 不看教学周的页面（首页）传 observeWeek = false，避免切周时把整页再走一遍。
 */
@Composable
fun MainViewModel.collectMainPageState(observeWeek: Boolean = true): MainUiState {
    val flow = remember(this, observeWeek) {
        state.map {
            val stripped = it.copy(selectedTab = 0, visitedTabs = emptySet(), tabResetVersions = emptyMap())
            if (observeWeek) stripped else stripped.copy(week = 1)
        }.distinctUntilChanged()
    }
    val initial = remember(this, observeWeek) {
        val stripped = state.value.copy(selectedTab = 0, visitedTabs = emptySet(), tabResetVersions = emptyMap())
        if (observeWeek) stripped else stripped.copy(week = 1)
    }
    return flow.collectAsStateWithLifecycle(initialValue = initial).value
}

private const val NOTES_READ_ERROR = "笔记无法读取，已保留原文件"

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val container get() = (getApplication() as TimetableApp).container

    private val _state = MutableStateFlow(MainUiState())
    val state: StateFlow<MainUiState> = _state.asStateFlow()

    /** 串行化笔记「改文件 → 重排闹钟 → 更新内存状态」，避免并发写操作把旧结果写回内存。 */
    private val notesMutex = Mutex()

    private val today: LocalDate get() = TermCalculator.today()
    private var manualTermSelection = false

    init {
        bootstrap()
        observeStoredSettings()
        viewModelScope.launchAcademic {
            container.backgroundSyncError.collect { error ->
                _state.update { it.copy(backgroundSyncError = error) }
            }
        }
        viewModelScope.launchAcademic {
            WorkManager.getInstance(app).getWorkInfosForUniqueWorkFlow(SyncScheduler.WORK_NAME).collect { work ->
                _state.update { it.copy(backgroundSyncing = work.any { item -> item.state == WorkInfo.State.RUNNING } && it.settings.autoSync && it.loggedIn) }
            }
        }
    }

    /** 观察原有设置与后台同步结果，不创建新的同步任务。 */
    private fun observeStoredSettings() = viewModelScope.launchAcademic {
        state.filter { it.bootstrapped }.first()
        container.settings.flow.collect { settings ->
            com.fengkao.timetable.ui.theme.ThemePreference.mode =
                com.fengkao.timetable.ui.theme.ThemeMode.of(settings.themeMode)
            com.fengkao.timetable.ui.theme.ThemePreference.palette = ThemePaletteId.of(settings.themePalette)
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

    fun loadCourseChanges() = viewModelScope.launchAcademic {
        val changes = withContext(Dispatchers.IO) { container.changes.load() }
        _state.update { it.copy(courseChanges = changes, courseChangesLoaded = true) }
    }

    fun loadCourseNotes() = viewModelScope.launchAcademic {
        notesMutex.withLock {
            val notes = withContext(Dispatchers.IO) { runCatching { container.notes.all() }.getOrNull() }
            if (notes == null) {
                _state.update { state ->
                    // 不覆盖课表同步等其他业务写入的消息，只在自己的笔记错误文案上幂等更新。
                    val msg = state.syncMessage
                    state.copy(
                        courseNotesLoaded = true,
                        syncMessage = if (msg.isNullOrBlank() || msg == NOTES_READ_ERROR) NOTES_READ_ERROR else msg,
                    )
                }
                return@withLock
            }
            _state.update { state ->
                state.copy(
                    courseNotes = notes,
                    courseNotesLoaded = true,
                    syncMessage = state.syncMessage.takeUnless { it == NOTES_READ_ERROR },
                )
            }
        }
    }

    suspend fun saveCourseNote(note: CourseNote): Boolean = academicTasks.run {
        updateNotes { container.notes.upsert(note) }
    }

    fun deleteCourseNote(id: String) = viewModelScope.launchAcademic {
        updateNotes { container.notes.delete(id) }
    }

    fun setCourseNoteDone(id: String, done: Boolean) = viewModelScope.launchAcademic {
        updateNotes { container.notes.setDone(id, done) }
    }

    private suspend fun updateNotes(change: () -> List<CourseNote>): Boolean {
        return try {
            notesMutex.withLock {
                // 等待锁时仍可被取消；一旦进入临界区，磁盘写入、闹钟重排与内存更新作为一个不可中断单元完成。
                val notes = withContext(NonCancellable + Dispatchers.IO) {
                    val result = change()
                    com.fengkao.timetable.notify.NoteReminders.reschedule(getApplication())
                    result
                }
                _state.update { it.copy(courseNotes = notes, courseNotesLoaded = true) }
            }
            true
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            _state.update { it.copy(syncMessage = "更新笔记失败，请检查存储空间后重试") }
            false
        }
    }

    /** 把相册选中的图片复制进私有目录，返回落盘后的绝对路径。 */
    suspend fun importNoteImage(bytes: ByteArray): String? =
        academicTasks.run { withContext(Dispatchers.IO) { container.notes.addImageBytes(bytes) } }

    private fun bootstrap() = viewModelScope.launchAcademic {
        container.settings.migrateTermWeeksDefault18()
        container.settings.migratePeriodTimesDefault13()
        var s = container.settings.first()
        com.fengkao.timetable.ui.theme.ThemePreference.mode = com.fengkao.timetable.ui.theme.ThemeMode.of(s.themeMode)
        com.fengkao.timetable.ui.theme.ThemePreference.palette = ThemePaletteId.of(s.themePalette)
        val cached = withContext(Dispatchers.IO) { container.cache.load() }
        val hidden = s.hiddenCourses.resolveCourseKeys(cached?.courses.orEmpty() + s.customCourses.map { it.toCourseBlock() })
        if (hidden != s.hiddenCourses) {
            container.settings.setHiddenCourses(hidden)
            s = s.copy(hiddenCourses = hidden)
        }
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
        if (s.account.isNotBlank() && s.autoSync && s.passwordEnc.isNotBlank()) {
            // 自动同步只交给 30 分钟周期的后台任务，不在每次进入前台时同步。
            SyncScheduler.ensure(getApplication())
        } else {
            SyncScheduler.cancel(getApplication())
        }
        loadCourseNotes()
        refreshWidgets()
    }

    /** 课表/设置变化后同步桌面 Widget 显示 */
    private fun refreshWidgets() = WidgetUpdater.requestUpdateAll(getApplication())

    fun setWelcomeStep(step: Int) = viewModelScope.launchAcademic {
        try {
            container.settings.setWelcomeStep(step)
            _state.update { it.copy(welcomeError = null) }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (_: Exception) { _state.update { it.copy(welcomeError = "引导进度保存失败，请重试") } }
    }

    fun finishWelcome() {
        if (_state.value.welcomeSaving) return
        _state.update { it.copy(welcomeSaving = true, welcomeError = null) }
        viewModelScope.launchAcademic {
            try {
                container.settings.completeWelcome()
                val settings = container.settings.first()
                _state.update { it.copy(settings = settings, selectedTab = 0) }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (_: Exception) { _state.update { it.copy(welcomeError = "设置完成状态保存失败，请重试") } }
            finally { _state.update { it.copy(welcomeSaving = false) } }
        }
    }

    fun reopenWelcome() = viewModelScope.launchAcademic {
        container.settings.restartWelcome()
        val settings = container.settings.first()
        _state.update { it.copy(settings = settings, welcomeError = null) }
    }

    fun termStartOf(s: AppSettings, term: TermSpec): LocalDate =
        s.termStartFor(term)

    // ------------------------------------------------------------ 登录/登出

    fun login(account: String, password: String, baseUrl: String, remember: Boolean) {
        if (_state.value.loginBusy || _state.value.firstFetchActive || _state.value.syncing) return
        val owner = _state.value.settings.account.trim()
        if (owner.isNotBlank() && owner != account.trim()) {
            _state.update { it.copy(loginError = "请先退出当前用户，再登录其他学号") }
            return
        }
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
        viewModelScope.launchAcademic {
            logTo("连接教务系统，登录账号…")
            when (val outcome = container.gradeRepository.loginAndFetch(account.trim(), password, includeSchedule = true)) {
                is GradeRepository.Outcome.Success -> {
                    val schedule = outcome.schedule
                    if (schedule == null) {
                        logTo("获取失败：没有读取到课表")
                        _state.update { it.copy(loginBusy = false, firstFetchActive = false, firstFetchFailed = true) }
                        return@launchAcademic
                    }
                    withContext(Dispatchers.IO) {
                        container.cache.save(schedule)
                        outcome.snapshot?.let { container.grades.save(it) }
                    }
                    container.settings.saveCredentials(account.trim(), password.takeIf { remember }, baseUrl, remember)
                    container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                    val s = container.settings.first()
                    com.fengkao.timetable.data.electricity.ElectricityAlertScheduler.ensure(getApplication())
                    val term = TermSpec(schedule.xnm, schedule.term)
                    _state.update {
                        it.copy(
                            loggedIn = true,
                            loginBusy = false,
                            settings = s,
                            term = term,
                            week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
                            schedule = schedule,
                            firstFetchActive = false,
                            firstFetchFailed = false,
                            fetchLogs = emptyList(),
                            syncMessage = when {
                                // 选择了记住密码但加密保存失败：明确提示，避免用户以为自动同步已生效。
                                remember && s.passwordEnc.isBlank() -> "课表已导入，但密码未能安全保存，自动同步不可用"
                                outcome.snapshot == null -> "课表已导入，成绩暂未公布"
                                else -> "课表和成绩已导入"
                            },
                        )
                    }
                    if (s.autoSync && s.passwordEnc.isNotBlank()) {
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

    /** 首次获取失败后重试：使用本地保存的教务凭据重新直连导入。 */
    fun retryFirstFetch() {
        if (_state.value.firstFetchActive) return
        refresh()
    }

    /** 首次获取失败后跳过（使用本地缓存/空数据进入应用） */
    fun skipFirstFetch() = _state.update { it.afterSkippingFirstFetch() }

    /** 网页登录导入完成后，从已经写入的缓存重新装载状态。 */
    fun reloadAfterWebImport() = viewModelScope.launchAcademic {
        val settings = container.settings.first()
        val schedule = withContext(Dispatchers.IO) { container.cache.load() }
        val term = schedule?.let { TermSpec(it.xnm, it.term) } ?: TermCalculator.autoTerm(today)
        _state.update {
            it.copy(
                loggedIn = settings.account.isNotBlank(),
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
        SyncScheduler.cancel(getApplication())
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
        viewModelScope.launchAcademic {
            try {
                val timetable = container.xuexitong.fetchTimetable()
                val term = xuexitongTerm(timetable)
                val now = System.currentTimeMillis()
                val cached = xuexitongSchedule(timetable, term, now)
                if (cached.courses.isEmpty()) throw java.io.IOException("学习通当前学期没有可导入的课程")
                withContext(Dispatchers.IO) { container.cache.save(cached) }
                if (timetable.firstWeekDate > 0) {
                    val firstDay = runCatching {
                        java.time.Instant.ofEpochMilli(timetable.firstWeekDate)
                            .atZone(TermCalculator.campusZone)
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
                        week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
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
                source = "xuexitong",
            )
        }
        return CachedSchedule(
            source = "xuexitong",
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
        if (_state.value.signingOut) return
        _state.update { it.copy(signingOut = true) }
        viewModelScope.launch {
            try {
                container.purgeAcademicAccount()
                manualTermSelection = false
                refreshWidgets()
                _state.value = MainUiState(signedOut = true)
            } catch (cancelled: kotlinx.coroutines.CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                _state.update { it.copy(signingOut = false, syncMessage = "退出未完成，请重试") }
            }
        }
    }

    // ------------------------------------------------------------ 同步

    // Only the availability flag reaches Compose. Never keep plaintext in UI or saved state.
    internal suspend fun canSyncAcademically(s: AppSettings): Boolean = withContext(Dispatchers.IO) {
        usableAcademicPassword(s.account, s.passwordEnc, Crypto::decrypt) != null
    }

    /** Revalidate at execution, even if the profile previously displayed a usable credential. */
    internal suspend fun tryAcademicRefresh(): Boolean {
        val s = container.settings.first()
        val password = withContext(Dispatchers.IO) {
            usableAcademicPassword(s.account, s.passwordEnc, Crypto::decrypt)
        } ?: return false
        val current = container.settings.first()
        if (current.account != s.account || current.passwordEnc != s.passwordEnc) return false
        login(current.account, password, current.baseUrl, current.rememberPassword)
        return true
    }

    /** Non-interactive refreshes must never silently replace a timetable from another source. */
    fun refresh() {
        viewModelScope.launchAcademic {
            if (!tryAcademicRefresh()) {
                val message = "教务凭据不可用，请重新登录教务或到「同步与数据」确认从学习通导入"
                _state.update { it.copy(syncMessage = message, loginError = if (it.firstFetchFailed) message else it.loginError) }
            }
        }
    }

    fun selectTerm(term: TermSpec) {
        if (term == _state.value.term) return
        manualTermSelection = true
        viewModelScope.launchAcademic {
            val s = _state.value.settings
            val cached = withContext(Dispatchers.IO) { container.cache.load(term) }
            if (cached == null) {
                // Do not blank a working timetable while an uncached term is loading.
                sync(term)
                return@launchAcademic
            }
            _state.update {
                it.copy(
                    term = term,
                    week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks),
                    schedule = cached,
                    syncMessage = null,
                )
            }
            sync(term)
        }
    }

    /** 切换学期仅尝试教务直连；学习通覆盖式导入必须由用户确认。 */
    fun sync(term: TermSpec? = null) {
        val target = term ?: _state.value.term
        if (target == null) {
            refresh()
            return
        }
        syncAcademic(target)
    }

    /** 非破坏式教务同步：保留当前页面与课表，不进入首次登录全屏态，并真正请求目标学期。 */
    private fun syncAcademic(term: TermSpec) {
        if (_state.value.syncing || _state.value.loginBusy || _state.value.firstFetchActive) return
        viewModelScope.launchAcademic {
            val s = container.settings.first()
            val password = withContext(Dispatchers.IO) {
                usableAcademicPassword(s.account, s.passwordEnc, Crypto::decrypt)
            }
            if (password == null) {
                _state.update {
                    it.copy(syncMessage = "教务凭据不可用，请重新登录教务或到「同步与数据」确认从学习通导入")
                }
                return@launchAcademic
            }
            val current = container.settings.first()
            if (current.account != s.account || current.passwordEnc != s.passwordEnc) return@launchAcademic
            _state.update { it.copy(syncing = true, syncMessage = null) }
            try {
                when (
                    val outcome = container.gradeRepository.loginAndFetch(
                        current.account, password, includeSchedule = true, term = term,
                    )
                ) {
                    is GradeRepository.Outcome.Success -> {
                        val schedule = outcome.schedule
                        if (schedule == null || schedule.courses.isEmpty()) {
                            _state.update { it.copy(syncMessage = "未读取到 ${term.label} 的课表") }
                            return@launchAcademic
                        }
                        if (schedule.student.studentId.isNotBlank() && schedule.student.studentId != current.account) {
                            _state.update { it.copy(syncMessage = "返回的课表和当前账号不匹配，已保留原课表") }
                            return@launchAcademic
                        }
                        withContext(Dispatchers.IO) {
                            container.cache.save(schedule)
                            outcome.snapshot?.let { container.grades.save(it) }
                        }
                        container.settings.setLastSync(schedule.xnm, schedule.term, System.currentTimeMillis())
                        val latest = container.settings.first()
                        val resolvedTerm = TermSpec(schedule.xnm, schedule.term)
                        _state.update {
                            it.copy(
                                loggedIn = true,
                                settings = latest,
                                term = resolvedTerm,
                                week = TermCalculator.weekOf(termStartOf(latest, resolvedTerm), today)
                                    .coerceIn(1, latest.termWeeks),
                                schedule = schedule,
                                firstFetchFailed = false,
                                syncMessage = "已同步 ${resolvedTerm.label} 课表",
                            )
                        }
                        refreshWidgets()
                    }
                    is GradeRepository.Outcome.Failure -> {
                        _state.update { it.copy(syncMessage = outcome.message) }
                    }
                }
            } finally {
                _state.update { it.copy(syncing = false) }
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
        _state.update { it.copy(week = TermCalculator.clampWeek(week, it.settings.termWeeks), syncMessage = null) }

    fun changeWeek(delta: Int) = selectWeek(_state.value.week + delta)

    fun jumpToday() {
        val s = _state.value.settings
        val term = _state.value.term ?: return
        _state.update {
            it.copy(week = TermCalculator.weekOf(termStartOf(s, term), today).coerceIn(1, s.termWeeks))
        }
    }

    fun setAutoSync(value: Boolean) {
        viewModelScope.launchAcademic {
            container.settings.setAutoSync(value)
            val s = container.settings.first()
            if (value && s.account.isNotBlank() && s.passwordEnc.isNotBlank()) {
                SyncScheduler.ensure(getApplication())
            } else {
                SyncScheduler.cancel(getApplication())
            }
            reloadSettings()
        }
    }

    fun setPredictiveBack(value: Boolean) = viewModelScope.launchAcademic {
        container.settings.setPredictiveBack(value)
    }

    fun setThemeMode(mode: com.fengkao.timetable.ui.theme.ThemeMode) {
        // 先落内存偏好，界面立即切换；随后写入设置供冷启动读取。
        com.fengkao.timetable.ui.theme.ThemePreference.mode = mode
        viewModelScope.launchAcademic { container.settings.setThemeMode(mode.stored) }
    }

    // ------------------------------------------------------------ 个人化

    fun setThemePalette(palette: ThemePaletteId) {
        com.fengkao.timetable.ui.theme.ThemePreference.palette = palette
        viewModelScope.launchAcademic { container.settings.setThemePalette(palette.stored) }
    }

    fun setWallpaperEnabled(enabled: Boolean) {
        viewModelScope.launchAcademic { container.settings.setWallpaperEnabled(enabled) }
    }

    fun setWallpaperScrim(scrim: Int) {
        viewModelScope.launchAcademic { container.settings.setWallpaperScrim(scrim) }
    }

    fun setWallpaperBlur(blur: Int) {
        viewModelScope.launchAcademic { container.settings.setWallpaperBlur(blur) }
    }

    fun setScheduleCardAlpha(alpha: Int) {
        viewModelScope.launchAcademic { container.settings.setScheduleCardAlpha(alpha) }
    }

    suspend fun saveWallpaperFromUri(uri: Uri): Boolean = academicTasks.run {
        val revision = withContext(Dispatchers.IO) {
            container.mediaPhotos.saveWallpaperFromUri(uri)
        } ?: return@run false
        container.settings.setWallpaperRevision(revision)
        container.settings.setWallpaperEnabled(true)
        true
    }

    fun clearWallpaper() = viewModelScope.launchAcademic {
        withContext(Dispatchers.IO) { container.mediaPhotos.clearWallpaper() }
        container.settings.setWallpaperEnabled(false)
        container.settings.setWallpaperRevision(0L)
    }

    suspend fun decodeAvatarPreview(uri: Uri): Bitmap? = withContext(Dispatchers.IO) {
        container.mediaPhotos.decodeSourceBitmap(uri, maxEdge = 1600)
    }

    suspend fun saveCroppedAvatar(bitmap: Bitmap, crop: AvatarCropMath.CropRect): Boolean = academicTasks.run {
        val revision = withContext(Dispatchers.IO) {
            try {
                container.mediaPhotos.saveAvatarCropped(bitmap, crop)
            } catch (cancelled: kotlinx.coroutines.CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
        } ?: return@run false
        container.settings.setAvatarRevision(revision)
        true
    }

    fun clearAvatar() = viewModelScope.launchAcademic {
        withContext(Dispatchers.IO) { container.mediaPhotos.clearAvatar() }
        container.settings.setAvatarRevision(0L)
    }

    fun avatarFile(): File? = container.mediaPhotos.existingAvatarFile()

    fun wallpaperFile(): File? = container.mediaPhotos.existingWallpaperFile()

    fun setBaseUrl(value: String) {
        viewModelScope.launchAcademic {
            container.settings.setBaseUrl(value.trim())
            reloadSettings()
        }
    }

    fun setTermStartEpochDay(value: Long) {
        viewModelScope.launchAcademic {
            val term = _state.value.term ?: TermCalculator.autoTerm()
            container.settings.setTermStartEpochDay(value, term)
            reloadSettings()
            jumpToday()
        }
    }

    fun setPeriodTimes(list: List<PeriodTime>) {
        viewModelScope.launchAcademic {
            container.settings.setPeriodTimes(list)
            reloadSettings()
        }
    }

    /** 学期周数（4..30），调整后回到“当前周” */
    fun setTermWeeks(weeks: Int) {
        viewModelScope.launchAcademic {
            container.settings.setTermWeeks(weeks)
            reloadSettings()
            jumpToday()
        }
    }

    /** 是否在课表中显示周六周日 */
    fun setShowWeekend(value: Boolean) {
        viewModelScope.launchAcademic {
            container.settings.setShowWeekend(value)
            reloadSettings()
        }
    }

    /** 隐藏/恢复一门课（仅本地显示，不影响同步） */
    fun toggleCourseHidden(key: String) {
        viewModelScope.launchAcademic {
            val s = container.settings.first()
            val next = if (key in s.hiddenCourses) s.hiddenCourses - key else s.hiddenCourses + key
            container.settings.setHiddenCourses(next)
            reloadSettings()
        }
    }

    /** 统计页：设置课程标签（类型/学分/硬核） */
    fun setCourseMeta(fullName: String, meta: com.fengkao.timetable.data.model.CourseMeta) = viewModelScope.launchAcademic {
        container.settings.setCourseMeta(fullName, meta)
        reloadSettings()
    }

    /** 统计页：设置总学费（元） */
    fun setTuitionFee(fee: Int) = viewModelScope.launchAcademic {
        container.settings.setTuitionFee(fee)
        reloadSettings()
    }

    /** 添加用户手动课程（本地存储，与教务课表合并显示） */
    fun addCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = viewModelScope.launchAcademic {
        container.settings.addCustomCourse(c)
        reloadSettings()
    }

    /** 删除用户手动课程 */
    fun removeCustomCourse(c: com.fengkao.timetable.data.model.CustomCourse) = viewModelScope.launchAcademic {
        container.settings.removeCustomCourse(c)
        reloadSettings()
    }

    /** 恢复全部被隐藏的课程 */
    fun restoreAllCourses() {
        viewModelScope.launchAcademic {
            container.settings.setHiddenCourses(emptySet())
            reloadSettings()
        }
    }

    /** 统计页「空闲时间块分析」：添加每周重复的事务占用 */
    fun addBusyBlock(title: String, dayOfWeek: Int, startMin: Int, endMin: Int) {
        if (title.isBlank() || endMin <= startMin) return
        viewModelScope.launchAcademic {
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
        viewModelScope.launchAcademic {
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
        viewModelScope.launchAcademic {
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
        viewModelScope.launchAcademic { runCatching { container.settings.skipUpdateVersion(version) } }
    }

    /** 冷启动自动检查：距上次检查超过 12 小时才查，避免每次杀进程回来都打 GitHub */
    fun autoCheckUpdate() {
        viewModelScope.launchAcademic {
            val s = container.settings.first()
            val now = System.currentTimeMillis()
            if (now - s.lastUpdateCheckAt < 12 * 60 * 60 * 1000L) return@launchAcademic
            checkUpdate(manual = false)
        }
    }
}
