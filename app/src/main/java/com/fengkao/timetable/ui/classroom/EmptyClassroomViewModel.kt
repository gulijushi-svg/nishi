package com.fengkao.timetable.ui.classroom

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.classroom.BuildingClassroomGroup
import com.fengkao.timetable.data.classroom.EmptyClassroomItem
import com.fengkao.timetable.data.classroom.EmptyClassroomMeta
import com.fengkao.timetable.data.classroom.EmptyClassroomParser
import com.fengkao.timetable.data.classroom.EmptyClassroomQuery
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.model.PeriodTime
import com.fengkao.timetable.data.model.defaultPeriodTimes
import com.fengkao.timetable.launchAcademic
import java.time.LocalDate
import java.time.LocalTime
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class EmptyClassroomUiState(
    val week: Int = 1,
    val currentAcademicWeek: Int = 1,
    val totalWeeks: Int = 18,
    val dayOfWeek: Int = 1,
    val todayDayOfWeek: Int = 1,
    val selectedPeriods: Set<Int> = setOf(1, 2),
    val periodTimes: List<PeriodTime> = defaultPeriodTimes(),
    val campusId: String = "",
    val regularOnly: Boolean = true,
    val searchQuery: String = "",
    val allItems: List<EmptyClassroomItem> = emptyList(),
    val meta: EmptyClassroomMeta? = null,
    val selectedBuildingKey: Pair<String, String>? = null,
    val selectedBuildingFallback: BuildingClassroomGroup? = null,
    val loading: Boolean = false,
    val loadedOnce: Boolean = false,
    val needsLogin: Boolean = false,
    val errorMessage: String? = null,
) {
    val buildings: List<BuildingClassroomGroup>
        get() = EmptyClassroomParser.groupByBuilding(
            items = allItems,
            campusId = campusId,
            regularOnly = regularOnly,
            searchQuery = searchQuery,
        )

    val totalMatchingRooms: Int
        get() = buildings.sumOf { it.freeCount }

    val totalRegularRoomsInScope: Int
        get() = allItems.count { item ->
            (campusId.isBlank() || item.campusId == campusId) && item.isRegularClassroom
        }

    val totalAllRoomsInScope: Int
        get() = allItems.count { item ->
            campusId.isBlank() || item.campusId == campusId
        }

    val selectedBuilding: BuildingClassroomGroup?
        get() {
            val key = selectedBuildingKey ?: return null
            val live = buildings.firstOrNull {
                it.campusId == key.first && it.buildingCode == key.second
            }
            if (live != null) return live
            val fallback = selectedBuildingFallback ?: return null
            return if (fallback.campusId == key.first && fallback.buildingCode == key.second) {
                fallback.copy(rooms = emptyList())
            } else {
                null
            }
        }
}

class EmptyClassroomViewModel(app: Application) : AndroidViewModel(app) {
    private val container get() = (getApplication() as TimetableApp).container
    private val repository get() = container.gradeRepository
    private val settings get() = container.settings

    private val _state = MutableStateFlow(initialState())
    val state: StateFlow<EmptyClassroomUiState> = _state.asStateFlow()

    private var queryJob: Job? = null
    private val requestSeq = AtomicLong(0L)
    private var settingsInitialized = false
    private var userChangedWeek = false
    private var userChangedDay = false
    private var userChangedPeriods = false

    fun enter() {
        val current = _state.value
        if (current.loadedOnce && !current.needsLogin && current.errorMessage == null) return
        if (current.loading && queryJob?.isActive == true) return
        scheduleQuery(debounceMs = 0L, forceMeta = current.meta == null)
    }

    fun refresh() {
        scheduleQuery(debounceMs = 0L, forceMeta = _state.value.meta == null)
    }

    fun selectWeek(week: Int) {
        val clamped = TermCalculator.clampWeek(week, _state.value.totalWeeks)
        if (_state.value.week == clamped && userChangedWeek) return
        userChangedWeek = true
        _state.update { it.copy(week = clamped) }
        scheduleQuery(debounceMs = 0L, forceMeta = false)
    }

    fun selectDayOfWeek(day: Int) {
        val clamped = day.coerceIn(1, 7)
        if (_state.value.dayOfWeek == clamped && userChangedDay) return
        userChangedDay = true
        _state.update { it.copy(dayOfWeek = clamped) }
        scheduleQuery(debounceMs = 0L, forceMeta = false)
    }

    fun togglePeriod(period: Int) {
        if (period !in 1..16) return
        val current = _state.value.selectedPeriods
        val next = if (period in current) {
            if (current.size <= 1) return else current - period
        } else {
            current + period
        }
        userChangedPeriods = true
        _state.update { it.copy(selectedPeriods = next) }
        scheduleQuery(debounceMs = 140L, forceMeta = false)
    }

    fun selectPeriodPreset(periods: Set<Int>) {
        val valid = periods.filter { it in 1..16 }.toSet()
        if (valid.isEmpty()) return
        if (_state.value.selectedPeriods == valid && userChangedPeriods) return
        userChangedPeriods = true
        _state.update { it.copy(selectedPeriods = valid) }
        scheduleQuery(debounceMs = 0L, forceMeta = false)
    }

    fun selectCampus(campusId: String) {
        val normalized = when (campusId.trim()) {
            "1", "2" -> campusId.trim()
            else -> ""
        }
        _state.update { state ->
            val keepBuilding = state.selectedBuildingKey != null &&
                (normalized.isBlank() || state.selectedBuildingKey.first == normalized)
            state.copy(
                campusId = normalized,
                selectedBuildingKey = if (keepBuilding) state.selectedBuildingKey else null,
                selectedBuildingFallback = if (keepBuilding) state.selectedBuildingFallback else null,
            )
        }
    }

    fun setRegularOnly(enabled: Boolean) {
        _state.update { it.copy(regularOnly = enabled) }
    }

    fun setSearchQuery(query: String) {
        _state.update { it.copy(searchQuery = query) }
    }

    fun openBuilding(group: BuildingClassroomGroup) {
        val key = group.campusId to group.buildingCode
        _state.update {
            it.copy(
                selectedBuildingKey = key,
                selectedBuildingFallback = group,
            )
        }
    }

    fun closeBuilding() {
        _state.update {
            it.copy(
                selectedBuildingKey = null,
                selectedBuildingFallback = null,
            )
        }
    }

    private fun scheduleQuery(debounceMs: Long, forceMeta: Boolean) {
        queryJob?.cancel()
        val generation = requestSeq.incrementAndGet()
        queryJob = viewModelScope.launchAcademic {
            if (debounceMs > 0L) delay(debounceMs)
            executeQuery(generation, forceMeta)
        }
    }

    private suspend fun executeQuery(generation: Long, forceMeta: Boolean) {
        val currentSettings = runCatching { settings.first() }.getOrElse { AppSettings() }
        val today = TermCalculator.today()
        val term = resolveTerm(currentSettings, today)
        applySettingsDefaultsIfNeeded(currentSettings, term, today)

        if (requestSeq.get() != generation) return
        _state.update { it.copy(loading = true, errorMessage = null, needsLogin = false) }

        val password = runCatching { Crypto.decrypt(currentSettings.passwordEnc) }.getOrNull().orEmpty()
        if (!repository.hasSession()) {
            when (val restored = repository.ensureSession(currentSettings.account, password)) {
                is GradeRepository.ApiResult.Err -> {
                    if (requestSeq.get() != generation) return
                    handleFailure(restored.message)
                    return
                }
                is GradeRepository.ApiResult.Ok -> Unit
            }
        }

        if (forceMeta || _state.value.meta == null) {
            val metaResult = runCatching { repository.fetchEmptyClassroomMeta(term) }.getOrElse {
                if (it is CancellationException) throw it
                GradeRepository.ApiResult.Err("读取空教室信息失败")
            }
            if (requestSeq.get() != generation) return
            when (metaResult) {
                is GradeRepository.ApiResult.Ok -> applyMeta(metaResult.value)
                is GradeRepository.ApiResult.Err -> {
                    if (isLoginRequiredMessage(metaResult.message)) {
                        val retried = tryRestoreAndRetryMeta(currentSettings.account, password, term)
                        if (requestSeq.get() != generation) return
                        when (retried) {
                            is GradeRepository.ApiResult.Ok -> applyMeta(retried.value)
                            is GradeRepository.ApiResult.Err -> {
                                handleFailure(retried.message)
                                return
                            }
                        }
                    }
                }
            }
        }

        if (requestSeq.get() != generation) return
        val snapshot = _state.value
        val query = EmptyClassroomQuery(
            xnm = term.xnm,
            term = term.term,
            week = snapshot.week,
            dayOfWeek = snapshot.dayOfWeek,
            periods = snapshot.selectedPeriods,
            campusId = "",
            buildingCode = "",
        )
        var result = runCatching { repository.fetchEmptyClassrooms(query) }.getOrElse {
            if (it is CancellationException) throw it
            GradeRepository.ApiResult.Err("读取空教室失败，请稍后重试")
        }
        if (requestSeq.get() != generation) return

        if (result is GradeRepository.ApiResult.Err && isLoginRequiredMessage(result.message)) {
            val restored = repository.ensureSession(currentSettings.account, password)
            if (requestSeq.get() != generation) return
            if (restored is GradeRepository.ApiResult.Ok) {
                result = runCatching { repository.fetchEmptyClassrooms(query) }.getOrElse {
                    if (it is CancellationException) throw it
                    GradeRepository.ApiResult.Err("读取空教室失败，请稍后重试")
                }
                if (requestSeq.get() != generation) return
            } else if (restored is GradeRepository.ApiResult.Err) {
                handleFailure(restored.message)
                return
            }
        }

        when (result) {
            is GradeRepository.ApiResult.Ok -> {
                _state.update {
                    it.copy(
                        allItems = result.value,
                        loading = false,
                        loadedOnce = true,
                        needsLogin = false,
                        errorMessage = null,
                    )
                }
            }
            is GradeRepository.ApiResult.Err -> handleFailure(result.message)
        }
    }

    private suspend fun tryRestoreAndRetryMeta(
        account: String,
        password: String,
        term: TermSpec,
    ): GradeRepository.ApiResult<EmptyClassroomMeta> {
        return when (val restored = repository.ensureSession(account, password)) {
            is GradeRepository.ApiResult.Err -> restored
            is GradeRepository.ApiResult.Ok -> runCatching {
                repository.fetchEmptyClassroomMeta(term)
            }.getOrElse {
                if (it is CancellationException) throw it
                GradeRepository.ApiResult.Err("读取空教室信息失败")
            }
        }
    }

    private fun applySettingsDefaultsIfNeeded(
        currentSettings: AppSettings,
        term: TermSpec,
        today: LocalDate,
    ) {
        val periodTimes = currentSettings.periodTimes()
        val totalWeeks = currentSettings.termWeeks.coerceIn(4, 30)
        val termStart = currentSettings.termStartFor(term)
        val localWeek = TermCalculator.clampWeek(TermCalculator.weekOf(termStart, today), totalWeeks)
        val nowTime = LocalTime.now(TermCalculator.campusZone)

        if (!settingsInitialized) {
            settingsInitialized = true
            _state.update { state ->
                state.copy(
                    week = if (userChangedWeek) TermCalculator.clampWeek(state.week, totalWeeks) else localWeek,
                    currentAcademicWeek = localWeek,
                    totalWeeks = totalWeeks,
                    dayOfWeek = if (userChangedDay) state.dayOfWeek else today.dayOfWeek.value,
                    todayDayOfWeek = today.dayOfWeek.value,
                    selectedPeriods = if (userChangedPeriods) {
                        state.selectedPeriods
                    } else {
                        defaultSelectedPeriods(periodTimes, nowTime)
                    },
                    periodTimes = periodTimes,
                )
            }
        } else {
            _state.update { it.copy(periodTimes = periodTimes) }
        }
    }

    private fun applyMeta(meta: EmptyClassroomMeta) {
        _state.update { state ->
            val resolvedTotalWeeks = meta.totalWeeks?.coerceIn(4, 30) ?: state.totalWeeks
            val resolvedCurrentWeek = meta.currentWeek?.coerceIn(1, resolvedTotalWeeks)
                ?: TermCalculator.clampWeek(state.currentAcademicWeek, resolvedTotalWeeks)
            val resolvedWeek = if (!userChangedWeek && meta.currentWeek != null) {
                resolvedCurrentWeek
            } else {
                TermCalculator.clampWeek(state.week, resolvedTotalWeeks)
            }
            state.copy(
                meta = meta,
                totalWeeks = resolvedTotalWeeks,
                currentAcademicWeek = resolvedCurrentWeek,
                week = resolvedWeek,
            )
        }
    }

    private fun handleFailure(message: String) {
        val loginNeeded = isLoginRequiredMessage(message)
        _state.update {
            it.copy(
                loading = false,
                needsLogin = loginNeeded,
                errorMessage = if (loginNeeded) {
                    message.ifBlank { "请先登录郑州师范学院教务账号" }
                } else {
                    message.ifBlank { "查询空教室失败，请稍后重试" }
                },
            )
        }
    }

    private fun resolveTerm(currentSettings: AppSettings, today: LocalDate): TermSpec {
        val calendarTerm = TermCalculator.autoTerm(today)
        val cachedTerm = if (currentSettings.lastXnm > 0 && currentSettings.lastTerm > 0) {
            TermSpec(currentSettings.lastXnm, currentSettings.lastTerm)
        } else {
            null
        }
        return TermCalculator.automaticTarget(calendarTerm, cachedTerm)
    }

    private fun initialState(): EmptyClassroomUiState {
        val today = TermCalculator.today()
        val now = LocalTime.now(TermCalculator.campusZone)
        val term = TermCalculator.autoTerm(today)
        val start = TermCalculator.defaultTermStart(term.xnm, term.term)
        val week = TermCalculator.clampWeek(TermCalculator.weekOf(start, today), 18)
        val defaultPeriods = defaultPeriodTimes()
        return EmptyClassroomUiState(
            week = week,
            currentAcademicWeek = week,
            totalWeeks = 18,
            dayOfWeek = today.dayOfWeek.value,
            todayDayOfWeek = today.dayOfWeek.value,
            selectedPeriods = defaultSelectedPeriods(defaultPeriods, now),
            periodTimes = defaultPeriods,
        )
    }
}

internal fun defaultSelectedPeriods(
    periodTimes: List<PeriodTime>,
    now: LocalTime = LocalTime.now(TermCalculator.campusZone),
): Set<Int> {
    val byPeriod = periodTimes.associateBy { it.period }
    val maxPeriod = periodTimes.maxOfOrNull { it.period } ?: 13
    val blocks = listOf(
        setOf(1, 2),
        setOf(3, 4),
        setOf(5, 6),
        setOf(7, 8),
        setOf(9, 10),
        if (maxPeriod >= 13) setOf(11, 12, 13) else setOf(11, 12),
    )
    for (block in blocks) {
        val endPeriod = byPeriod[block.max()] ?: continue
        val endTime = runCatching {
            LocalTime.of(endPeriod.endHour, endPeriod.endMinute)
        }.getOrNull() ?: continue
        if (!now.isAfter(endTime)) return block
    }
    return setOf(1, 2)
}

internal fun isLoginRequiredMessage(message: String): Boolean {
    if (message.isBlank()) return false
    return listOf(
        "请先",
        "教务系统账户",
        "会话已失效",
        "登录状态已失效",
        "重新登录",
        "用户名或密码",
        "验证码",
        "账号受限",
        "核对学号",
        "未取得有效",
        "Cookie",
    ).any { message.contains(it, ignoreCase = true) }
}
