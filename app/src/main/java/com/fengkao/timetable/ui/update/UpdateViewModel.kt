package com.fengkao.timetable.ui.update

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.BuildConfig
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.update.UpdateChecker
import com.fengkao.timetable.data.update.UpdateInfo
import java.io.IOException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000L

internal data class UpdateUiState(
    val checking: Boolean = false,
    val available: UpdateInfo? = null,
    val hint: String? = null,
    val hintError: Boolean = false,
)

internal fun updateResult(found: UpdateInfo?, skippedVersion: String, manual: Boolean): UpdateUiState {
    if (found != null && found.newer && found.version != skippedVersion) {
        return UpdateUiState(available = found)
    }
    if (!manual) return UpdateUiState()
    return when {
        found == null -> UpdateUiState(hint = "检查更新失败，请检查网络后重试", hintError = true)
        !found.newer -> UpdateUiState(hint = "已是最新版本 ${BuildConfig.VERSION_NAME}")
        else -> UpdateUiState(hint = "发现新版本 ${found.version}（已设为不再提示）")
    }
}

internal class UpdateViewModel(application: Application) : AndroidViewModel(application) {
    private val settings = (application as TimetableApp).container.settings
    private val checker = UpdateChecker(currentVersion = BuildConfig.VERSION_NAME)
    private val _state = MutableStateFlow(UpdateUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch {
            val lastCheck = try {
                settings.first().lastUpdateCheckAt
            } catch (_: IOException) {
                return@launch
            }
            if (System.currentTimeMillis() - lastCheck >= CHECK_INTERVAL_MS) {
                check(manual = false)
            }
        }
    }

    fun check(manual: Boolean = true) {
        if (_state.value.checking) return
        _state.value = UpdateUiState(checking = true)
        viewModelScope.launch {
            val found = checker.check().getOrNull()
            val skipped = try {
                settings.first().skippedUpdateVersion
            } catch (_: IOException) {
                _state.value = updateResult(null, "", manual)
                return@launch
            }
            _state.value = updateResult(found, skipped, manual)
            try {
                settings.setLastUpdateCheckAt(System.currentTimeMillis())
            } catch (_: IOException) {
                return@launch
            }
        }
    }

    fun dismiss() = _state.update { it.copy(available = null) }

    fun skip(version: String) {
        dismiss()
        viewModelScope.launch {
            try {
                settings.skipUpdateVersion(version)
            } catch (_: IOException) {
                _state.update { it.copy(hint = "跳过版本设置保存失败", hintError = true) }
            }
        }
    }
}
