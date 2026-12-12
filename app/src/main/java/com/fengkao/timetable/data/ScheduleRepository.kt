package com.fengkao.timetable.data

import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.grades.GradeSnapshot
import com.fengkao.timetable.data.grades.GradeStore
import com.fengkao.timetable.data.local.AppSettings
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.local.DEFAULT_BASE_URL
import com.fengkao.timetable.data.local.ScheduleCache
import com.fengkao.timetable.data.local.SettingsStore
import com.fengkao.timetable.data.model.CachedSchedule
import com.fengkao.timetable.data.schedule.academicTerm
import com.fengkao.timetable.data.schedule.toSchedule
import com.fengkao.timetable.data.xuexitong.XuexitongRepository
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal fun AppSettings.syncTerm(requested: TermSpec?, calendar: TermSpec): TermSpec {
    if (requested != null) return requested
    val last = if (lastXnm > 0 && lastTerm in 1..3) TermSpec(lastXnm, lastTerm) else null
    return TermCalculator.automaticTarget(calendar, last)
}

class ScheduleRepository(
    private val settings: SettingsStore,
    private val cache: ScheduleCache,
    private val academic: GradeRepository,
    private val grades: GradeStore,
    private val xuexitong: XuexitongRepository,
    private val demo: Boolean,
    private val onCommitted: () -> Unit,
) {
    private val syncLock = Mutex()

    data class Imported(val schedule: CachedSchedule, val grades: GradeSnapshot?) {
        val hasGrades: Boolean get() = !grades?.records.isNullOrEmpty()
    }

    suspend fun cached(term: TermSpec? = null): CachedSchedule? = withContext(Dispatchers.IO) {
        if (term == null) cache.load() else cache.load(term)
    }

    suspend fun signIn(account: String, password: String, baseUrl: String, remember: Boolean): Imported =
        syncLock.withLock {
            val result = fetchAcademic(account, password, TermCalculator.autoTerm(), reuse = false)
            commit(result.schedule, result.grades) {
                settings.saveCredentials(account, password.takeIf { remember }, baseUrl, remember)
            }
            result
        }

    suspend fun refresh(requested: TermSpec?): CachedSchedule = syncLock.withLock {
        val preferences = settings.first()
        val password = savedPassword(preferences)
        if (password == null) {
            if (requested != null && requested != TermCalculator.autoTerm()) {
                throw IOException("请用教务账号或网页导入所选学期")
            }
            return@withLock importTimetable(requested)
        }
        refreshAcademic(preferences, password, requested)
    }

    suspend fun syncInBackground() = syncLock.withLock {
        val preferences = settings.first()
        if (!preferences.autoSync || preferences.account.isBlank()) return@withLock
        val password = savedPassword(preferences) ?: throw CredentialsUnavailable()
        refreshAcademic(preferences, password, requested = null)
        Unit
    }

    class CredentialsUnavailable : IOException("自动同步无法读取已保存的教务密码，请在“我的 → 教务系统账户”重新登录并勾选记住密码")

    private fun savedPassword(preferences: AppSettings): String? {
        if (preferences.account.isBlank() || preferences.passwordEnc.isBlank()) return null
        return runCatching { Crypto.decrypt(preferences.passwordEnc) }.getOrNull()?.takeIf { it.isNotBlank() }
    }

    private suspend fun refreshAcademic(
        preferences: AppSettings,
        password: String,
        requested: TermSpec?,
    ): CachedSchedule {
        val target = preferences.syncTerm(requested, TermCalculator.autoTerm())
        val result = fetchAcademic(preferences.account, password, target, reuse = true)
        return commit(result.schedule, result.grades)
    }

    private suspend fun fetchAcademic(
        account: String, password: String, term: TermSpec, reuse: Boolean,
    ): Imported {
        val result = academic.loginAndFetch(account, password, includeSchedule = true, reuseSession = reuse, term = term)
        currentCoroutineContext().ensureActive()
        return when (result) {
            is GradeRepository.Outcome.Failure -> throw IOException(result.message)
            is GradeRepository.Outcome.Success -> Imported(
                result.schedule ?: throw IOException("没有读取到课表"),
                result.snapshot,
            )
        }
    }

    suspend fun importWeb(schedule: CachedSchedule): String = syncLock.withLock {
        val account = schedule.student.studentId.trim().ifBlank { settings.first().account.trim() }
        commit(schedule) {
            settings.saveCredentials(account, null, DEFAULT_BASE_URL, false)
            settings.setAutoSync(false)
        }
        account
    }

    suspend fun importXuexitong(): CachedSchedule = syncLock.withLock { importTimetable(null) }

    private suspend fun importTimetable(requested: TermSpec?): CachedSchedule {
        if (demo) throw IOException("演示模式不连接真实学习通服务")
        val timetable = xuexitong.fetchTimetable()
        val term = timetable.academicTerm(TermCalculator.autoTerm())
        if (requested != null && term != requested) throw IOException("学习通未返回所选学期的课表")
        val schedule = timetable.toSchedule(xuexitong.phone(), term, System.currentTimeMillis())
        if (schedule.courses.isEmpty()) throw IOException("学习通当前学期没有可导入的课程")
        return commit(schedule) {
            if (timetable.firstWeekDate > 0) {
                val start = Instant.ofEpochMilli(timetable.firstWeekDate)
                    .atZone(ZoneId.systemDefault()).toLocalDate()
                settings.setTermStartEpochDay(start.toEpochDay(), term)
            }
            if (timetable.sectionTimes.isNotEmpty()) settings.setPeriodTimes(timetable.sectionTimes)
        }
    }

    private suspend fun commit(
        schedule: CachedSchedule,
        snapshot: GradeSnapshot? = null,
        updateSettings: suspend () -> Unit = {},
    ): CachedSchedule = withContext(Dispatchers.IO) {
        currentCoroutineContext().ensureActive()
        withContext(NonCancellable) {
            cache.save(schedule)
            snapshot?.let { grades.save(it) }
            updateSettings()
            settings.setLastSync(schedule.xnm, schedule.term, schedule.fetchedAt)
            onCommitted()
        }
        schedule
    }

    suspend fun clear() = syncLock.withLock {
        withContext(Dispatchers.IO) {
            settings.logout()
            academic.clearSession()
            cache.clear()
            grades.clear()
        }
    }
}
