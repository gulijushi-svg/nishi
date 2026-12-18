package com.fengkao.timetable.ui.pickup

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.data.pickup.PlatformRegistry
import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.IdentityCode
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.platform.sf.SfAdapter
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

val ID_CODE_PLATFORMS: List<Platform> = listOf(Platform.SF, Platform.TAOBAO, Platform.PDD)

data class IdCodeUiState(
    val codes: Map<Platform, IdentityCode> = emptyMap(),
    val loggedIn: Map<Platform, Boolean> = emptyMap(),
    val errors: Map<Platform, String> = emptyMap(),
    val selected: Platform = Platform.SF,
    val loading: Boolean = false,
    val needCainiaoActivate: Boolean = false,
)

class IdCodeViewModel(
    private val registry: PlatformRegistry,
    private val session: SessionRepository,
    context: Context,
) : ViewModel() {
    private val prefs = context.getSharedPreferences("idcode_prefs", Context.MODE_PRIVATE)
    private var lastRefreshAt = 0L
    private val refreshingOne = mutableSetOf<Platform>()

    private val _state = MutableStateFlow(IdCodeUiState())
    val state: StateFlow<IdCodeUiState> = _state.asStateFlow()

    private val _countdown = MutableStateFlow<Long?>(null)
    val countdown: StateFlow<Long?> = _countdown.asStateFlow()

    init {
        viewModelScope.launch {
            while (true) {
                delay(1000)
                tick()
            }
        }
    }

    fun select(platform: Platform) {
        if (platform !in ID_CODE_PLATFORMS) return
        _state.value = _state.value.copy(selected = platform)
        tick()
    }

    fun dismissCainiaoActivate() {
        _state.value = _state.value.copy(needCainiaoActivate = false)
    }

    fun refreshAll(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastRefreshAt < 30_000) return
        lastRefreshAt = now
        val silent = !force && _state.value.codes.isNotEmpty()
        val prev = _state.value.codes
        viewModelScope.launch {
            if (!silent) _state.value = _state.value.copy(loading = true)
            val fetched = mutableMapOf<Platform, IdentityCode>()
            val loggedIn = mutableMapOf<Platform, Boolean>()
            val errors = mutableMapOf<Platform, String>()
            var activate = false
            for (platform in ID_CODE_PLATFORMS) {
                val cred = session.credentials.value[platform]
                if (cred == null) {
                    loggedIn[platform] = false
                    continue
                }
                loggedIn[platform] = true
                val adapter = registry.adapters[platform] ?: continue
                try {
                    val code = adapter.fetchIdentityCode(cred)
                    fetched[platform] = code
                    session.markAlive(platform)
                    if (platform == Platform.SF) rememberSfSegment(cred, code.content)
                } catch (e: PlatformError.NeedRelogin) {
                    loggedIn[platform] = false
                    session.markNeedRelogin(platform)
                    errors[platform] = "${platform.label}登录已失效，请重新登录"
                } catch (e: PlatformError.NeedActivate) {
                    errors[platform] = e.detail
                    if (platform == Platform.TAOBAO && !prefs.getBoolean(KEY_CAINIAO_HIDDEN, false)) activate = true
                } catch (e: Exception) {
                    errors[platform] = e.message ?: "获取失败"
                }
            }
            val merged = buildMap {
                for (platform in ID_CODE_PLATFORMS) {
                    val fresh = fetched[platform]
                    if (fresh != null) put(platform, fresh)
                    else if (loggedIn[platform] != false) prev[platform]?.let { put(platform, it) }
                }
            }
            _state.value = _state.value.copy(
                codes = merged,
                loggedIn = loggedIn,
                errors = errors,
                loading = false,
                needCainiaoActivate = activate || _state.value.needCainiaoActivate && !force,
            )
            tick()
        }
    }

    private fun rememberSfSegment(cred: com.fengkao.timetable.data.pickup.model.Credential, content: String) {
        val seg = content.substringAfter(SfAdapter.ACS, "")
        if (seg.length != 10 || cred.extra["staticSeg"] == seg) return
        session.upsert(cred.copy(extra = cred.extra + ("staticSeg" to seg)))
    }

    private fun tick() {
        val selected = _state.value.codes[_state.value.selected]
        val remain = selected?.expireAt?.let { (it - System.currentTimeMillis()) / 1000 }
        _countdown.value = remain?.coerceAtLeast(0)
        if (remain != null && remain <= 0) refreshOne(_state.value.selected)
    }

    private fun refreshOne(platform: Platform) {
        if (platform in refreshingOne) return
        refreshingOne += platform
        viewModelScope.launch {
            try {
                val cred = session.credentials.value[platform] ?: return@launch
                val code = registry.adapters.getValue(platform).fetchIdentityCode(cred)
                if (platform == Platform.SF) rememberSfSegment(cred, code.content)
                _state.value = _state.value.copy(
                    codes = _state.value.codes + (platform to code),
                    loggedIn = _state.value.loggedIn + (platform to true),
                )
                tick()
            } catch (_: Exception) {
                // 倒计时到期重试失败时保留上一张码，等用户手动刷新。
            } finally {
                refreshingOne -= platform
            }
        }
    }

    private companion object {
        const val KEY_CAINIAO_HIDDEN = "cainiao_never_show"
    }
}
