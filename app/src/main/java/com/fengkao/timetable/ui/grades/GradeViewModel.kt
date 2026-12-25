package com.fengkao.timetable.ui.grades

import com.fengkao.timetable.launchAcademic

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.TermCalculator
import com.fengkao.timetable.data.TermSpec
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.grades.GradeSnapshot
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class GradeUiState(
    val snapshots: Map<TermSpec, GradeSnapshot> = emptyMap(),
    val selectedTerm: TermSpec = TermCalculator.autoTerm(),
    val loggedIn: Boolean = false,
    val refreshingTerm: TermSpec? = null,
    val message: String? = null,
    val error: Boolean = false,
    val offline: Boolean = false,
) {
    val busy: Boolean get() = refreshingTerm == selectedTerm

    val snapshot: GradeSnapshot?
        get() = snapshots[selectedTerm]
}

class GradeViewModel(app: Application) : AndroidViewModel(app) {
    private val container get() = (getApplication() as TimetableApp).container
    private val store get() = container.grades
    private val repository get() = container.gradeRepository
    private val settings get() = container.settings
    private val academicSession get() = container.academicSession

    private val _state = MutableStateFlow(
        GradeUiState(loggedIn = repository.hasSession())
    )
    val state: StateFlow<GradeUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun reload() {
        load()
    }

    fun selectTerm(term: TermSpec) {
        if (term == _state.value.selectedTerm) return
        _state.update { it.copy(selectedTerm = term, message = null, error = false, offline = term in it.snapshots) }
        viewModelScope.launchAcademic { refreshIfSignedIn(term) }
    }

    fun refresh(term: TermSpec = _state.value.selectedTerm) {
        if (_state.value.refreshingTerm != null || _state.value.selectedTerm != term) return
        _state.update { it.copy(refreshingTerm = term, message = null, error = false) }
        viewModelScope.launchAcademic {
            try {
                val s = settings.first()
                val password = withContext(Dispatchers.IO) {
                    runCatching { Crypto.decrypt(s.passwordEnc) }.getOrNull().orEmpty()
                }
                val canRelogin = s.account.isNotBlank() && password.isNotBlank()
                if (!repository.hasSession() && academicSession.cookieHeader().isNullOrBlank() && canRelogin) {
                    repository.ensureSession(s.account, password)
                }
                var result = repository.fetchGrades(term)
                // 落盘 Cookie 可能已过期（正方返回 901），有保存的账号密码时自动静默重登并重试一次
                if (result is GradeRepository.Outcome.Failure &&
                    (result.message.contains("登录") || result.message.contains("失效")) &&
                    canRelogin
                ) {
                    if (repository.ensureSession(s.account, password) is GradeRepository.ApiResult.Ok) {
                        result = repository.fetchGrades(term)
                    }
                }
                when (result) {
                    is GradeRepository.Outcome.Success -> {
                        val snapshot = result.snapshot
                        if (snapshot != null) {
                            val resolved = withContext(Dispatchers.IO) { store.saveAndResolve(snapshot) }
                            val retained = snapshot.records.isEmpty() && resolved.records.isNotEmpty()
                            _state.update {
                                val updated = it.copy(snapshots = it.snapshots + (term to resolved), loggedIn = true)
                                if (it.selectedTerm == term) updated.copy(
                                    offline = retained,
                                    message = if (retained) "教务本次未返回成绩，已保留本学期的本地记录" else null,
                                ) else updated
                            }
                        } else {
                            reportFailure(term, "没有读取到成绩")
                        }
                    }
                    is GradeRepository.Outcome.Failure -> {
                        val sessionMissing = result.message.contains("登录") || result.message.contains("失效")
                        if (sessionMissing) _state.update { it.copy(loggedIn = false) }
                        reportFailure(term, result.message)
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                reportFailure(term, e.message ?: "刷新成绩失败，请重试")
            } finally {
                _state.update { it.copy(refreshingTerm = null) }
            }
            val selected = _state.value.selectedTerm
            if (selected != term) refreshIfSignedIn(selected)
        }
    }

    private fun reportFailure(term: TermSpec, message: String) {
        _state.update {
            if (it.selectedTerm != term) it else {
                val hasCache = term in it.snapshots
                it.copy(
                    offline = hasCache,
                    message = if (hasCache) "刷新失败，已显示本地缓存" else message,
                    error = true,
                )
            }
        }
    }

    private fun load() {
        val initialTerm = _state.value.selectedTerm
        viewModelScope.launchAcademic {
            val cached = withContext(Dispatchers.IO) {
                store.terms().associateWith { term -> store.load(term) }
                    .mapNotNull { (term, snapshot) -> snapshot?.let { term to it } }
                    .toMap()
            }
            val selected = cached.keys.filter { term -> cached[term]?.records?.isNotEmpty() == true }
                .maxByOrNull(TermSpec::rank)
                ?: cached.keys.maxByOrNull(TermSpec::rank)
                ?: TermCalculator.autoTerm()
            _state.update {
                val displayedTerm = if (it.selectedTerm == initialTerm) selected else it.selectedTerm
                it.copy(
                    snapshots = cached,
                    selectedTerm = displayedTerm,
                    offline = displayedTerm in cached,
                    loggedIn = repository.hasSession() || !academicSession.cookieHeader().isNullOrBlank(),
                )
            }
            refreshIfSignedIn(_state.value.selectedTerm)
        }
    }

    private suspend fun refreshIfSignedIn(term: TermSpec) {
        val preferences = settings.first()
        val canRelogin = preferences.account.isNotBlank() && preferences.passwordEnc.isNotBlank()
        val current = _state.value
        if (current.selectedTerm == term && (current.loggedIn || canRelogin)) {
            refresh(term)
        }
    }
}
